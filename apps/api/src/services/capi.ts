import { and, eq, lt, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt } from "../lib/crypto";
import { capiLogger } from "./capi-log";
import {
  buildLeadEvent,
  MetaError,
  MISSING_BUSINESS_ID,
  metaErrorMessage,
  needsBusinessId,
  sendEvents,
  testModeMessage,
} from "./meta";
import { invalidMessagingEventMessage, isMessagingEvent } from "./messaging-events";
import { publish, publishManagers } from "./realtime";
import { resolvePixel, resolveTrigger } from "./resolve";

export type SendResult =
  | { ok: true; eventId: string; fbtraceId?: string }
  | { ok: false; code: "not_found" | "no_pixel" | "test_mode" | "missing_business_id" | "invalid_event" | "already_sent" | "meta_error"; message: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Kirim lead ke Meta CAPI (jalur otomatis & manual memakai fungsi yang sama).
 * Urutan: reservasi baris capi_events pending (unik per lead+event)
 * -> kirim dengan retry -> sukses: tandai CAPI Sent, gagal: status failed.
 */
export async function sendLeadToMeta(
  leadId: string,
  opts: { trigger: "auto" | "manual"; sentBy?: string; userId?: string },
): Promise<SendResult> {
  const [row] = await db
    .select({ lead: schema.leads, account: schema.waAccounts })
    .from(schema.leads)
    .innerJoin(schema.waAccounts, eq(schema.leads.waAccountId, schema.waAccounts.id))
    .where(eq(schema.leads.id, leadId));
  if (
    !row ||
    (opts.userId &&
      row.account.userId !== opts.userId &&
      row.account.assignedUserId !== opts.userId)
  ) {
    return { ok: false, code: "not_found", message: "Lead tidak ditemukan" };
  }
  const { lead, account } = row;
  const userId = account.userId;

  const pixel = await resolvePixel(account.userId, account.id, account.assignedUserId);
  if (!pixel) return { ok: false, code: "no_pixel", message: "Belum ada Pixel untuk nomor ini. Tambahkan di menu Pixel." };

  // mode test: lead asli tidak dikirim sampai test event code dikosongkan
  if (pixel.testEventCode) return { ok: false, code: "test_mode", message: testModeMessage(pixel.testEventCode) };
  if (needsBusinessId(lead, pixel)) return { ok: false, code: "missing_business_id", message: MISSING_BUSINESS_ID };

  const trigger = await resolveTrigger(account.userId, account.id, account.assignedUserId);
  const eventName = trigger?.eventName ?? (lead.ctwaClid ? "LeadSubmitted" : "Lead");
  if (lead.ctwaClid && !isMessagingEvent(eventName)) {
    return { ok: false, code: "invalid_event", message: invalidMessagingEventMessage(eventName) };
  }

  // reservasi atomik
  let capiEventId: string;
  try {
    capiEventId = await db.transaction(async (tx) => {
      const [ev] = await tx
        .insert(schema.capiEvents)
        .values({
          leadId,
          pixelId: pixel.id,
          eventName,
          eventId: `${leadId}:${eventName}`,
          trigger: opts.trigger,
          sentBy: opts.sentBy ?? null,
        })
        .returning({ id: schema.capiEvents.id });
      return ev.id;
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, code: "already_sent", message: `Lead ini sudah dikirim sebagai ${eventName}.` };
    throw e;
  }

  const event = buildLeadEvent(lead, {
    eventName,
    value: trigger?.value,
    currency: trigger?.currency,
    wabaId: pixel.wabaId,
    pageId: pixel.pageId,
  });
  const token = decrypt(pixel.accessTokenEnc);

  let lastErr: MetaError | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const log = capiLogger({
        userId: pixel.userId,
        source: opts.trigger === "auto" ? "send_auto" : "send_manual",
        pixelId: pixel.id,
        leadId,
        attempt,
      });
      const res = await sendEvents(pixel.pixelId, token, [event], pixel.testEventCode, log);
      await db.transaction(async (tx) => {
        await tx
          .update(schema.capiEvents)
          .set({ status: "success", request: { data: [event] }, response: res, fbtraceId: res.fbtrace_id ?? null })
          .where(eq(schema.capiEvents.id, capiEventId));
        await tx.update(schema.leads).set({ capiSentAt: new Date() }).where(eq(schema.leads.id, leadId));
      });
      const ev = { type: "leads" as const, leadIds: [leadId] };
      const sent = new Set<string>([userId]);
      publish(userId, ev);
      if (account.assignedUserId && account.assignedUserId !== userId) {
        publish(account.assignedUserId, ev);
        sent.add(account.assignedUserId);
      }
      publishManagers(ev, sent);
      return { ok: true, eventId: capiEventId, fbtraceId: res.fbtrace_id };
    } catch (e) {
      lastErr = e instanceof MetaError ? e : new MetaError((e as Error).message, 0, null);
      if (!lastErr.retryable || attempt === 3) break;
      await sleep(attempt * 1500);
    }
  }

  await db
    .update(schema.capiEvents)
    .set({
      status: "failed",
      request: { data: [event] },
      response: (lastErr?.body as object) ?? { message: lastErr?.message },
      fbtraceId: lastErr?.fbtraceId ?? null,
    })
    .where(eq(schema.capiEvents.id, capiEventId));
  const ev = { type: "leads" as const, leadIds: [leadId] };
  const sent = new Set<string>([userId]);
  publish(userId, ev);
  if (account.assignedUserId && account.assignedUserId !== userId) {
    publish(account.assignedUserId, ev);
    sent.add(account.assignedUserId);
  }
  publishManagers(ev, sent);
  return { ok: false, code: "meta_error", message: `Meta menolak event: ${metaErrorMessage(lastErr?.body, lastErr?.message) ?? "unknown"}` };
}

function isUniqueViolation(e: unknown) {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/** Event "pending" yang yatim (proses mati di tengah kirim) -> failed */
export async function recoverStuckEvents() {
  const stuck = await db
    .update(schema.capiEvents)
    .set({ status: "failed", response: { message: "Interrupted, silakan kirim ulang" } })
    .where(and(eq(schema.capiEvents.status, "pending"), lt(schema.capiEvents.createdAt, sql`now() - interval '5 minutes'`)))
    .returning({ leadId: schema.capiEvents.leadId });
  if (stuck.length) console.warn(`recovered ${stuck.length} stuck capi events`);
}

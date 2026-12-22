import { and, count, desc, eq, gte, ilike, isNotNull, lt, lte, or, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AuthUser } from "../auth";
import { db, schema } from "../db";
import { type AppEnv, isManagerOrAbove, requireUser } from "../lib/context";
import { v } from "../lib/validator";
import { clearAdMetaCacheForPixel, resolveAdMetadata } from "../services/ad-meta";
import { sendLeadToMeta } from "../services/capi";
import { evaluate } from "../services/evaluator";
import { invalidMessagingEventMessage, isMessagingEvent } from "../services/messaging-events";
import { MISSING_BUSINESS_ID, needsBusinessId, testModeMessage } from "../services/meta";
import { resolvePixel, resolveTrigger } from "../services/resolve";

const L = schema.leads;
const A = schema.waAccounts;
const M = schema.messages;

const PAGE = 30;

const listQuery = z.object({
  accountId: z.uuid().optional(),
  tag: z.enum(["all", "ad", "potential", "capi_sent"]).default("all"),
  q: z.string().trim().max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  dateField: z.enum(["first_message", "last_message"]).default("first_message"),
  // cursor = "<ISO sort_col>|<lead id>"
  cursor: z.string().optional(),
});

async function ownedLead(user: AuthUser, id: string) {
  const whereConditions: (SQL | undefined)[] = [eq(L.id, id)];
  if (!isManagerOrAbove(user)) {
    whereConditions.push(or(eq(A.userId, user.id), eq(A.assignedUserId, user.id)));
  }
  const [row] = await db
    .select({
      lead: L,
      account: {
        id: A.id,
        userId: A.userId,
        assignedUserId: A.assignedUserId,
        label: A.label,
        phone: A.phone,
        pushName: A.pushName,
      },
    })
    .from(L)
    .innerJoin(A, eq(L.waAccountId, A.id))
    .where(and(...whereConditions));
  if (!row) throw new HTTPException(404, { message: "Lead tidak ditemukan" });
  return row;
}

export const leadRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get("/", v("query", listQuery), async (c) => {
    const user = c.get("user")!;
    const { accountId, tag, q, from, to, dateField, cursor } = c.req.valid("query");

    const fromDate = from ? new Date(from) : null;
    const toDate = to ? new Date(to) : null;
    if (fromDate && toDate && fromDate > toDate) {
      throw new HTTPException(400, { message: "Tanggal awal tidak boleh lebih besar dari tanggal akhir" });
    }
    const dateCol = dateField === "first_message" ? L.firstMessageAt : L.lastMessageAt;

    const where: (SQL | undefined)[] = [];
    if (!isManagerOrAbove(user)) {
      where.push(or(eq(A.userId, user.id), eq(A.assignedUserId, user.id)));
    }
    if (accountId) where.push(eq(L.waAccountId, accountId));
    if (tag === "ad") where.push(or(isNotNull(L.ctwaClid), isNotNull(L.adSourceId)));
    if (tag === "potential") where.push(eq(L.isPotential, true));
    if (tag === "capi_sent") where.push(isNotNull(L.capiSentAt));
    if (fromDate) where.push(gte(dateCol, fromDate));
    if (toDate) where.push(lte(dateCol, toDate));
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
      where.push(or(ilike(L.name, like), ilike(L.phone, like), ilike(L.lastMessagePreview, like)));
    }

    let total: number | undefined;
    if (!cursor) {
      const [agg] = await db
        .select({ n: count() })
        .from(L)
        .innerJoin(A, eq(L.waAccountId, A.id))
        .where(and(...where));
      total = agg?.n ?? 0;
    }

    const orderByFirst = dateField === "first_message" && (!!fromDate || !!toDate);
    const sortCol = orderByFirst ? L.firstMessageAt : L.lastMessageAt;

    if (cursor) {
      const [ts, id] = cursor.split("|");
      const d = new Date(ts);
      if (!Number.isNaN(d.getTime()) && id) {
        where.push(or(lt(sortCol, d), and(eq(sortCol, d), lt(L.id, id))));
      }
    }

    const rows = await db
      .select({
        id: L.id,
        waAccountId: L.waAccountId,
        name: L.name,
        phone: L.phone,
        contactJid: L.contactJid,
        firstMessageAt: L.firstMessageAt,
        lastMessageAt: L.lastMessageAt,
        lastMessagePreview: L.lastMessagePreview,
        isPotential: L.isPotential,
        capiSentAt: L.capiSentAt,
        ctwaClid: L.ctwaClid,
        adSourceId: L.adSourceId,
        accountLabel: A.label,
        accountPhone: A.phone,
      })
      .from(L)
      .innerJoin(A, eq(L.waAccountId, A.id))
      .where(and(...where))
      .orderBy(desc(sortCol), desc(L.id))
      .limit(PAGE + 1);

    const hasMore = rows.length > PAGE;
    const items = rows.slice(0, PAGE).map(({ ctwaClid, adSourceId, ...r }) => ({
      ...r,
      fromAd: !!(ctwaClid || adSourceId),
    }));
    const last = items.at(-1);
    return c.json({
      items,
      nextCursor:
        hasMore && last ? `${(orderByFirst ? last.firstMessageAt : last.lastMessageAt).toISOString()}|${last.id}` : null,
      total,
    });
  })

  .get(
    "/:id",
    v("param", z.object({ id: z.uuid() })),
    v("query", z.object({ refreshAd: z.enum(["0", "1"]).optional() })),
    async (c) => {
      const user = c.get("user")!;
      const { lead, account } = await ownedLead(user, c.req.valid("param").id);
      const { refreshAd } = c.req.valid("query");
      const events = await db
      .select({
        id: schema.capiEvents.id,
        eventName: schema.capiEvents.eventName,
        trigger: schema.capiEvents.trigger,
        status: schema.capiEvents.status,
        fbtraceId: schema.capiEvents.fbtraceId,
        response: schema.capiEvents.response,
        createdAt: schema.capiEvents.createdAt,
      })
      .from(schema.capiEvents)
      .where(eq(schema.capiEvents.leadId, lead.id))
      .orderBy(desc(schema.capiEvents.createdAt))
      .limit(20);

    // status Lead Metrix & kesiapan kirim (untuk panel kanan)
    const [pixel, trigger] = await Promise.all([
      resolvePixel(account.userId, account.id, account.assignedUserId),
      resolveTrigger(account.userId, account.id, account.assignedUserId),
    ]);
    let metrics = null;
    if (trigger) {
      const msgs = trigger.keywords.length
        ? await db
            .select({ fromMe: M.fromMe, text: M.text })
            .from(M)
            .where(eq(M.leadId, lead.id))
            .orderBy(desc(M.id))
            .limit(300)
        : [];
      const r = evaluate(trigger, { inCount: lead.msgInCount, outCount: lead.msgOutCount }, msgs);
      metrics = {
        triggerName: trigger.name,
        mode: trigger.mode,
        eventName: trigger.eventName,
        minMessages: trigger.minMessages,
        countMode: trigger.countMode,
        messageCount: r.messageCount,
        matchedKeywords: r.matchedKeywords,
        keywordCount: trigger.keywords.length,
      };
    }
    const eventName = trigger?.eventName ?? (lead.ctwaClid ? "LeadSubmitted" : "Lead");
    // alasan tombol kirim nonaktif (urutan sama dengan cek di sendLeadToMeta)
    const block: { canSend: boolean; blockedCode: string | null; blockedReason: string | null } = !pixel
      ? { canSend: false, blockedCode: "no_pixel", blockedReason: "Belum ada Pixel untuk nomor ini." }
      : pixel.testEventCode
        ? { canSend: false, blockedCode: "test_mode", blockedReason: testModeMessage(pixel.testEventCode) }
        : needsBusinessId(lead, pixel)
          ? { canSend: false, blockedCode: "missing_business_id", blockedReason: MISSING_BUSINESS_ID }
          : lead.ctwaClid && !isMessagingEvent(eventName)
            ? { canSend: false, blockedCode: "invalid_event", blockedReason: invalidMessagingEventMessage(eventName) }
            : { canSend: true, blockedCode: null, blockedReason: null };

    const metaOwnerId = pixel?.userId ?? account.assignedUserId ?? account.userId;
    const adMeta = lead.adSourceId
      ? await resolveAdMetadata(lead.adSourceId, metaOwnerId, pixel, { forceRefresh: refreshAd === "1" })
      : null;

    return c.json({
      lead,
      account,
      events,
      metrics,
      adMeta,
      capi: {
        pixelName: pixel?.name ?? null,
        eventName,
        testEventCode: pixel?.testEventCode ?? null,
        ...block,
      },
    });
  })

  // Simpan Nama Ads & Nama Campaign manual per Ad ID (berlaku untuk semua lead dengan Ad ID yang sama)
  .patch(
    "/:id/ad-meta",
    v("param", z.object({ id: z.uuid() })),
    v(
      "json",
      z.object({
        adName: z.string().trim().max(200).nullable().optional(),
        campaignName: z.string().trim().max(200).nullable().optional(),
      }),
    ),
    async (c) => {
      const user = c.get("user")!;
      const { id } = c.req.valid("param");
      const b = c.req.valid("json");
      const { lead, account } = await ownedLead(user, id);
      const adId = lead.adSourceId?.trim();
      if (!adId || adId.length > 100) {
        throw new HTTPException(400, { message: "Lead ini tidak memiliki Ad ID" });
      }
      const pixel = await resolvePixel(account.userId, account.id, account.assignedUserId);
      const metaOwnerId = pixel?.userId ?? account.assignedUserId ?? account.userId;
      const adName = b.adName ? b.adName : null;
      const campaignName = b.campaignName ? b.campaignName : null;

      if (!adName && !campaignName) {
        await db
          .delete(schema.adMetadata)
          .where(and(eq(schema.adMetadata.userId, metaOwnerId), eq(schema.adMetadata.adId, adId)));
        if (pixel) clearAdMetaCacheForPixel(pixel.id);
        return c.json({ ok: true as const, adMeta: null });
      }

      await db
        .insert(schema.adMetadata)
        .values({
          userId: metaOwnerId,
          adId,
          adName,
          campaignId: null,
          campaignName,
          source: "manual",
          fetchedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [schema.adMetadata.userId, schema.adMetadata.adId],
          set: { adName, campaignName, source: "manual", fetchedAt: new Date() },
        });
      if (pixel) clearAdMetaCacheForPixel(pixel.id);
      return c.json({
        ok: true as const,
        adMeta: { adName, campaignId: null, campaignName, status: "ok" as const, source: "manual" as const },
      });
    },
  )

  // Kirim manual ke Meta (user review lead Potential)
  .post("/:id/send", v("param", z.object({ id: z.uuid() })), async (c) => {
    const user = c.get("user")!;
    const { id } = c.req.valid("param");
    await ownedLead(user, id);
    const r = await sendLeadToMeta(id, { trigger: "manual", sentBy: user.id });
    if (!r.ok) {
      const status =
        r.code === "not_found"
          ? 404
          : r.code === "meta_error"
            ? 502
            : r.code === "already_sent"
              ? 409
              : 422;
      throw new HTTPException(status, { message: r.message });
    }
    return c.json({ ok: true as const, eventId: r.eventId });
  })

  // 50 pesan per halaman, urut lama -> baru; before = id pesan tertua yang sudah dimuat
  .get(
    "/:id/messages",
    v("param", z.object({ id: z.uuid() })),
    v("query", z.object({ before: z.coerce.number().int().positive().optional() })),
    async (c) => {
      const user = c.get("user")!;
      const { lead } = await ownedLead(user, c.req.valid("param").id);
      const { before } = c.req.valid("query");
      const rows = await db
        .select({ id: M.id, fromMe: M.fromMe, type: M.type, text: M.text, sentAt: M.sentAt })
        .from(M)
        .where(and(eq(M.leadId, lead.id), before ? lt(M.id, before) : undefined))
        .orderBy(desc(M.id))
        .limit(51);
      const hasMore = rows.length > 50;
      const items = rows.slice(0, 50).reverse();
      return c.json({ items, hasMore });
    },
  );

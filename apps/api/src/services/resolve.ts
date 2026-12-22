import { and, desc, eq, or, sql } from "drizzle-orm";
import { db, schema } from "../db";
import type { TriggerRule } from "./evaluator";

const P = schema.pixels;
const PW = schema.pixelWaAccounts;
const T = schema.triggers;
const TW = schema.triggerWaAccounts;

async function resolveSpecificPixelForUser(userId: string, waAccountId: string) {
  const [row] = await db
    .select({ pixel: P })
    .from(P)
    .innerJoin(PW, and(eq(PW.pixelId, P.id), eq(PW.waAccountId, waAccountId)))
    .where(eq(P.userId, userId))
    .orderBy(desc(P.createdAt))
    .limit(1);
  return row?.pixel ?? null;
}

async function resolveAnySpecificPixel(waAccountId: string) {
  const [row] = await db
    .select({ pixel: P })
    .from(P)
    .innerJoin(PW, and(eq(PW.pixelId, P.id), eq(PW.waAccountId, waAccountId)))
    .orderBy(desc(P.createdAt))
    .limit(1);
  return row?.pixel ?? null;
}

async function resolvePixelForUser(userId: string, waAccountId: string) {
  const specific = sql<boolean>`${PW.waAccountId} IS NOT NULL`;
  const [row] = await db
    .select({ pixel: P })
    .from(P)
    .leftJoin(PW, and(eq(PW.pixelId, P.id), eq(PW.waAccountId, waAccountId)))
    .where(and(eq(P.userId, userId), or(eq(P.applyAll, true), eq(PW.waAccountId, waAccountId))))
    .orderBy(desc(specific), desc(P.createdAt))
    .limit(1);
  return row?.pixel ?? null;
}

/**
 * Pixel yang berlaku untuk nomor:
 * 1) Jika nomor ditugaskan ke CS dan CS punya pixel sendiri, pakai milik CS.
 * 2) Pixel spesifik yang terikat ke nomor milik owner (Admin/Owner).
 * 3) Pixel spesifik lain yang terikat ke nomor (mis. dibuat oleh Manager).
 * 4) Fallback ke pixel "semua nomor" milik owner.
 */
export async function resolvePixel(ownerUserId: string, waAccountId: string, assignedUserId?: string | null) {
  if (assignedUserId && assignedUserId !== ownerUserId) {
    const csPixel = await resolvePixelForUser(assignedUserId, waAccountId);
    if (csPixel) return csPixel;
  }
  const ownerSpecific = await resolveSpecificPixelForUser(ownerUserId, waAccountId);
  if (ownerSpecific) return ownerSpecific;
  const anySpecific = await resolveAnySpecificPixel(waAccountId);
  if (anySpecific) return anySpecific;
  return resolvePixelForUser(ownerUserId, waAccountId);
}

export type ResolvedTrigger = TriggerRule & {
  mode: "auto" | "manual";
  eventName: string;
  value: number | null;
  currency: string | null;
  name: string;
};

async function hydrateTrigger(t: typeof T.$inferSelect): Promise<ResolvedTrigger> {
  const keywords = await db
    .select({
      keyword: schema.triggerKeywords.keyword,
      senderScope: schema.triggerKeywords.senderScope,
      match: schema.triggerKeywords.match,
    })
    .from(schema.triggerKeywords)
    .where(eq(schema.triggerKeywords.triggerId, t.id));
  return {
    id: t.id,
    name: t.name,
    minMessages: t.minMessages,
    countMode: t.countMode,
    keywords,
    mode: t.mode,
    eventName: t.eventName,
    value: t.value,
    currency: t.currency,
  };
}

async function resolveSpecificTriggerForUser(userId: string, waAccountId: string) {
  const [row] = await db
    .select({ t: T })
    .from(T)
    .innerJoin(TW, and(eq(TW.triggerId, T.id), eq(TW.waAccountId, waAccountId)))
    .where(and(eq(T.userId, userId), eq(T.enabled, true)))
    .orderBy(desc(T.createdAt))
    .limit(1);
  return row ? hydrateTrigger(row.t) : null;
}

async function resolveAnySpecificTrigger(waAccountId: string) {
  const [row] = await db
    .select({ t: T })
    .from(T)
    .innerJoin(TW, and(eq(TW.triggerId, T.id), eq(TW.waAccountId, waAccountId)))
    .where(eq(T.enabled, true))
    .orderBy(desc(T.createdAt))
    .limit(1);
  return row ? hydrateTrigger(row.t) : null;
}

async function resolveTriggerForUser(userId: string, waAccountId: string): Promise<ResolvedTrigger | null> {
  const specific = sql<boolean>`${TW.waAccountId} IS NOT NULL`;
  const [row] = await db
    .select({ t: T })
    .from(T)
    .leftJoin(TW, and(eq(TW.triggerId, T.id), eq(TW.waAccountId, waAccountId)))
    .where(
      and(eq(T.userId, userId), eq(T.enabled, true), or(eq(T.applyAll, true), eq(TW.waAccountId, waAccountId))),
    )
    .orderBy(desc(specific), desc(T.createdAt))
    .limit(1);
  return row ? hydrateTrigger(row.t) : null;
}

/**
 * Trigger aktif untuk nomor:
 * 1) Jika nomor ditugaskan ke CS dan CS punya trigger aktif, pakai milik CS.
 * 2) Trigger spesifik aktif milik owner.
 * 3) Trigger spesifik aktif lain yang terikat ke nomor (mis. dibuat oleh Manager).
 * 4) Fallback ke trigger "semua nomor" milik owner.
 */
export async function resolveTrigger(
  ownerUserId: string,
  waAccountId: string,
  assignedUserId?: string | null,
): Promise<ResolvedTrigger | null> {
  if (assignedUserId && assignedUserId !== ownerUserId) {
    const csTrigger = await resolveTriggerForUser(assignedUserId, waAccountId);
    if (csTrigger) return csTrigger;
  }
  const ownerSpecific = await resolveSpecificTriggerForUser(ownerUserId, waAccountId);
  if (ownerSpecific) return ownerSpecific;
  const anySpecific = await resolveAnySpecificTrigger(waAccountId);
  if (anySpecific) return anySpecific;
  return resolveTriggerForUser(ownerUserId, waAccountId);
}

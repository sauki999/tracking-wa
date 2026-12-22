import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { env } from "../env";
import { decrypt } from "../lib/crypto";

export type AdMetaResult = {
  adName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  status: "ok" | "needs_ads_token" | "error";
  source?: "manual" | "meta";
  errorMessage?: string | null;
};

type NegCacheEntry = {
  until: number;
  status: "needs_ads_token" | "error";
  errorMessage: string | null;
};

const POS_TTL_MS = 24 * 3600_000;
const NEG_TTL_MS = 10 * 60_000;
const MAX_NEG_CACHE = 500;
const negCache = new Map<string, NegCacheEntry>();

function setNegCache(key: string, entry: NegCacheEntry) {
  if (negCache.has(key)) negCache.delete(key);
  if (negCache.size >= MAX_NEG_CACHE) {
    const oldestKey = negCache.keys().next().value;
    if (oldestKey !== undefined) negCache.delete(oldestKey);
  }
  negCache.set(key, entry);
}

/** Hapus cache gagal untuk pixel tertentu (mis. setelah token Meta Ads diperbarui) */
export function clearAdMetaCacheForPixel(pixelId: string) {
  const prefix = `${pixelId}:`;
  for (const key of negCache.keys()) {
    if (key.startsWith(prefix)) negCache.delete(key);
  }
}

type PixelTokenInfo = {
  id: string;
  userId: string;
  accessTokenEnc: string;
  adsAccessTokenEnc: string | null;
};

type GraphAdResponse = {
  name?: string;
  campaign?: { id?: string; name?: string };
  error?: { message?: string; code?: number };
};

function isPermissionError(status: number, err?: { message?: string; code?: number }) {
  if (status === 401 || status === 403) return true;
  if (err?.code && [10, 100, 190, 200, 294].includes(err.code)) return true;
  return /permission|ads_read|Unsupported get request/i.test(err?.message ?? "");
}

/**
 * Ambil Nama Ads & Nama Campaign:
 * 1) Cek tabel `ad_metadata` milik ownerUserId (entri manual tidak kedaluwarsa, entri Meta di-cache 24 jam).
 * 2) Jika tidak ada atau forceRefresh, coba Meta Graph API (hanya untuk adId angka valid).
 * Tidak pernah melempar error supaya halaman detail Lead tetap bisa dibuka.
 */
export async function resolveAdMetadata(
  adId: string | null,
  ownerUserId: string,
  pixel: PixelTokenInfo | null,
  opts?: { forceRefresh?: boolean },
): Promise<AdMetaResult | null> {
  const cleanId = adId?.trim() ?? "";
  if (!cleanId || cleanId.length > 100) return null;

  const force = !!opts?.forceRefresh;
  const [cached] = await db
    .select()
    .from(schema.adMetadata)
    .where(and(eq(schema.adMetadata.userId, ownerUserId), eq(schema.adMetadata.adId, cleanId)));

  if (cached) {
    const isManual = cached.source === "manual";
    const freshMeta = !force && Date.now() - cached.fetchedAt.getTime() < POS_TTL_MS;
    if (isManual || freshMeta) {
      return {
        adName: cached.adName,
        campaignId: cached.campaignId,
        campaignName: cached.campaignName,
        status: "ok",
        source: isManual ? "manual" : "meta",
      };
    }
  }

  if (!pixel) {
    return { adName: null, campaignId: null, campaignName: null, status: "needs_ads_token" };
  }
  if (!/^\d{5,30}$/.test(cleanId)) {
    return null;
  }

  const negKey = `${pixel.id}:${cleanId}`;
  if (!force) {
    const neg = negCache.get(negKey);
    if (neg && neg.until > Date.now()) {
      return {
        adName: null,
        campaignId: null,
        campaignName: null,
        status: neg.status,
        errorMessage: neg.errorMessage,
      };
    }
    if (neg) negCache.delete(negKey);
  }

  try {
    const token = pixel.adsAccessTokenEnc
      ? decrypt(pixel.adsAccessTokenEnc)
      : decrypt(pixel.accessTokenEnc);

    const url = new URL(
      `https://graph.facebook.com/${env.META_GRAPH_VERSION}/${encodeURIComponent(cleanId)}`,
    );
    url.searchParams.set("fields", "name,campaign{id,name}");
    url.searchParams.set("access_token", token);

    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(6_000),
    });
    const json = (await res.json().catch(() => ({}))) as GraphAdResponse;

    if (!res.ok || json.error) {
      const status = isPermissionError(res.status, json.error) ? "needs_ads_token" : "error";
      const errorMessage = json.error?.message ?? `HTTP ${res.status}`;
      setNegCache(negKey, { until: Date.now() + NEG_TTL_MS, status, errorMessage });
      return { adName: null, campaignId: null, campaignName: null, status, errorMessage };
    }

    const adName = typeof json.name === "string" && json.name.trim() ? json.name.trim() : null;
    const campaignId =
      typeof json.campaign?.id === "string" && json.campaign.id.trim() ? json.campaign.id.trim() : null;
    const campaignName =
      typeof json.campaign?.name === "string" && json.campaign.name.trim()
        ? json.campaign.name.trim()
        : null;

    if (adName || campaignName) {
      await db
        .insert(schema.adMetadata)
        .values({
          userId: ownerUserId,
          adId: cleanId,
          adName,
          campaignId,
          campaignName,
          source: "meta",
          fetchedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [schema.adMetadata.userId, schema.adMetadata.adId],
          set: { adName, campaignId, campaignName, source: "meta", fetchedAt: new Date() },
        });
      negCache.delete(negKey);
      return { adName, campaignId, campaignName, status: "ok", source: "meta" };
    }

    setNegCache(negKey, {
      until: Date.now() + NEG_TTL_MS,
      status: "needs_ads_token",
      errorMessage: "Respons Meta tidak berisi nama iklan atau campaign",
    });
    return {
      adName: null,
      campaignId: null,
      campaignName: null,
      status: "needs_ads_token",
      errorMessage: "Respons Meta tidak berisi nama iklan atau campaign",
    };
  } catch (e) {
    const errorMessage = (e as Error).message;
    setNegCache(negKey, { until: Date.now() + NEG_TTL_MS, status: "error", errorMessage });
    return { adName: null, campaignId: null, campaignName: null, status: "error", errorMessage };
  }
}

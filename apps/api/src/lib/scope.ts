import { and, eq, inArray, ne, or } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { HTTPException } from "hono/http-exception";
import { db, schema } from "../db";

/**
 * Validasi cakupan "semua nomor / nomor tertentu" (dipakai Pixel & Trigger):
 *  - maksimal satu konfigurasi "semua nomor" per user
 *  - nomor tertentu harus dapat diakses user (atau admin) & belum dipakai konfigurasi lain milik user tsb
 */
export async function validateScope(opts: {
  userId: string;
  isAdmin?: boolean;
  selfId?: string;
  applyAll: boolean;
  waAccountIds: string[];
  table: PgTable & { id: PgColumn; userId: PgColumn; applyAll: PgColumn };
  link: PgTable & { waAccountId: PgColumn };
  linkOwner: PgColumn;
  label: string;
}) {
  const { userId, isAdmin, selfId, applyAll, waAccountIds, table, link, linkOwner, label } = opts;
  if (applyAll) {
    const others = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.userId, userId), eq(table.applyAll, true), selfId ? ne(table.id, selfId) : undefined));
    if (others.length) throw new HTTPException(409, { message: `Sudah ada ${label} untuk semua nomor. Ubah yang lama atau pilih nomor tertentu.` });
    return;
  }
  if (!waAccountIds.length) throw new HTTPException(400, { message: "Pilih minimal satu nomor" });
  const uniqueIds = [...new Set(waAccountIds)];
  const owned = await db
    .select({ id: schema.waAccounts.id })
    .from(schema.waAccounts)
    .where(
      isAdmin
        ? inArray(schema.waAccounts.id, uniqueIds)
        : and(
            or(eq(schema.waAccounts.userId, userId), eq(schema.waAccounts.assignedUserId, userId)),
            inArray(schema.waAccounts.id, uniqueIds),
          ),
    );
  if (owned.length !== uniqueIds.length) throw new HTTPException(400, { message: "Nomor tidak valid" });
  const taken = await db
    .select({ id: link.waAccountId })
    .from(link)
    .innerJoin(table, eq(table.id, linkOwner))
    .where(
      and(
        eq(table.userId, userId),
        inArray(link.waAccountId, uniqueIds),
        selfId ? ne(linkOwner, selfId) : undefined,
      ),
    );
  if (taken.length) throw new HTTPException(409, { message: `Sebagian nomor sudah memakai ${label} lain` });
}

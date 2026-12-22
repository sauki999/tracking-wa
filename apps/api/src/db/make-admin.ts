/** Ubah role user lewat CLI: `bun src/db/make-admin.ts <email> [owner|admin|user]` */
import { eq } from "drizzle-orm";
import { db, schema, sql } from "./index";

const email = process.argv[2];
const role = (process.argv[3] ?? "owner") as "owner" | "admin" | "user";
if (!email || !["owner", "admin", "user"].includes(role)) {
  throw new Error("usage: bun src/db/make-admin.ts <email> [owner|admin|user]");
}
const rows = await db
  .update(schema.user)
  .set({ role, ...(role === "owner" ? { isPrimaryOwner: true } : {}) })
  .where(eq(schema.user.email, email.toLowerCase()))
  .returning({ id: schema.user.id });
console.log(
  rows.length
    ? `${email} sekarang ${role}`
    : `user ${email} tidak ditemukan (buat akun dulu dari Panel Manajemen)`,
);
await sql.end();

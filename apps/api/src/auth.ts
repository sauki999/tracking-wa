import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { count } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  basePath: "/api/auth",
  trustedOrigins: [env.APP_URL],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  // akun hanya dibuat admin lewat panel (insert langsung), pendaftaran publik ditutup
  emailAndPassword: { enabled: true, minPasswordLength: 8, disableSignUp: true },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: { "/sign-in/email": { window: 60, max: 5 } },
  },
  advanced: {
    ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
    database: { generateId: () => crypto.randomUUID() },
  },
  user: {
    additionalFields: {
      role: { type: "string", input: false, defaultValue: "user" },
      isPrimaryOwner: { type: "boolean", input: false, defaultValue: false },
      suspended: { type: "boolean", input: false, defaultValue: false },
    },
  },
  session: {
    additionalFields: {
      impersonatedUserId: { type: "string", required: false, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // user pertama yang mendaftar otomatis jadi owner utama
        before: async (user) => {
          const [{ n }] = await db.select({ n: count() }).from(schema.user);
          return {
            data: {
              ...user,
              role: n === 0 ? "owner" : "user",
              isPrimaryOwner: n === 0,
            },
          };
        },
      },
    },
  },
});

export type AuthUser = typeof auth.$Infer.Session.user;
export type AuthSession = typeof auth.$Infer.Session.session;

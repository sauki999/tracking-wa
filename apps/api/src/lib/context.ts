import { eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { auth, type AuthSession, type AuthUser } from "../auth";
import { db, schema } from "../db";

export const isOwner = (u: { role?: string | null } | null | undefined) => u?.role === "owner";
export const isManagerOrAbove = (u: { role?: string | null } | null | undefined) =>
  u?.role === "owner" || u?.role === "admin";

export type AppEnv = {
  Variables: {
    user: AuthUser | null;
    realUser: AuthUser | null;
    session: AuthSession | null;
  };
};

export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const s = await auth.api.getSession({ headers: c.req.raw.headers });
  const realUser = s?.user ?? null;
  const session = s?.session ?? null;
  let effectiveUser = realUser;

  if (
    realUser &&
    session &&
    realUser.role === "owner" &&
    !realUser.suspended &&
    session.impersonatedUserId
  ) {
    const [target] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.id, session.impersonatedUserId));
    if (target && !target.suspended && target.role !== "owner") {
      effectiveUser = target as unknown as AuthUser;
    } else {
      await db
        .update(schema.session)
        .set({ impersonatedUserId: null })
        .where(eq(schema.session.id, session.id));
    }
  }

  c.set("realUser", realUser);
  c.set("user", effectiveUser);
  c.set("session", session);
  await next();
});

export const requireUser = createMiddleware<AppEnv & { Variables: { user: AuthUser } }>(
  async (c, next) => {
    const user = c.get("user");
    const realUser = c.get("realUser");
    if (!user || !realUser) throw new HTTPException(401, { message: "Unauthorized" });
    if (realUser.suspended || user.suspended) throw new HTTPException(403, { message: "Akun dinonaktifkan" });
    await next();
  },
);

export const requireManager = createMiddleware<AppEnv & { Variables: { user: AuthUser } }>(
  async (c, next) => {
    const user = c.get("user");
    if (!user || !isManagerOrAbove(user)) throw new HTTPException(403, { message: "Forbidden" });
    await next();
  },
);

export const requireAdmin = requireManager;

export const requireOwner = createMiddleware<AppEnv & { Variables: { user: AuthUser; realUser: AuthUser } }>(
  async (c, next) => {
    const realUser = c.get("realUser");
    if (!realUser || realUser.suspended || !isOwner(realUser)) {
      throw new HTTPException(403, { message: "Forbidden" });
    }
    await next();
  },
);

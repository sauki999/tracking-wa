import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { db, schema } from "../db";
import type { AppEnv } from "../lib/context";
import { isOwner, requireUser } from "../lib/context";

export const meRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", async (c) => {
    const user = c.get("user")!;
    const realUser = c.get("realUser") ?? user;
    const isImpersonating = realUser.id !== user.id;
    return c.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isPrimaryOwner: !!user.isPrimaryOwner,
      },
      impersonating: isImpersonating
        ? {
            realUser: {
              id: realUser.id,
              name: realUser.name,
              email: realUser.email,
              role: realUser.role,
            },
          }
        : null,
    });
  })
  .post("/stop-impersonate", async (c) => {
    const realUser = c.get("realUser");
    const session = c.get("session");
    if (!realUser || !session || !isOwner(realUser)) {
      throw new HTTPException(403, { message: "Forbidden" });
    }
    await db
      .update(schema.session)
      .set({ impersonatedUserId: null })
      .where(eq(schema.session.id, session.id));
    console.info(
      JSON.stringify({
        audit: "impersonate_stop",
        actorId: realUser.id,
        at: new Date().toISOString(),
      }),
    );
    return c.json({ ok: true });
  });

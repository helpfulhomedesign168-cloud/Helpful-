import { Hono } from "hono";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "../db/client";
import { users } from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { hasCapability } from "../permissions";

export const staffRoute = new Hono<AppEnv>();

staffRoute.get("/", requireAuth, async (c) => {
  const user = c.get("user");
  const requested = (c.req.query("roles") ?? "cs,cs_supervisor")
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
  const allowed = ["cs", "cs_supervisor", "sales", "supervisor", "head", "admin"] as const;
  const roles = requested.filter((role): role is (typeof allowed)[number] =>
    (allowed as readonly string[]).includes(role),
  );
  const canSeeAdmin = user.role === "admin" || hasCapability(user.role, "workorder.assign");
  const visibleRoles = canSeeAdmin ? roles : roles.filter((role) => role !== "admin");
  if (!visibleRoles.length) return c.json([]);
  const rows = await getDb()
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(and(eq(users.active, true), inArray(users.role, visibleRoles)))
    .orderBy(asc(users.name));
  return c.json(rows);
});

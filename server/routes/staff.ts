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
  const allowed = ["cs", "group_buy_cs", "cs_supervisor", "sales", "supervisor", "head", "admin"] as const;
  const roles = requested.filter((role): role is (typeof allowed)[number] =>
    (allowed as readonly string[]).includes(role),
  );
  const canAssign = hasCapability(user.role, "workorder.assign");
  const canCreateInvoice = hasCapability(user.role, "invoice.create");
  const visibleRoles = roles.filter((role) => {
    if (role === "admin") return canAssign;
    if (role === "cs" || role === "group_buy_cs" || role === "cs_supervisor") return canAssign;
    return canCreateInvoice;
  });
  if (!visibleRoles.length) return c.json([]);
  const rows = await getDb()
    .select({ id: users.id, name: users.name, role: users.role, team: users.team })
    .from(users)
    .where(and(eq(users.active, true), inArray(users.role, visibleRoles)))
    .orderBy(asc(users.name));
  return c.json(rows);
});

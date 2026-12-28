import type { FastifyInstance } from "fastify";
import { authenticate } from "../core/auth.js";
import { prisma } from "../core/db.js";
import { fail } from "../core/http.js";
import { checkTheme, DEFAULT_THEME, themeSchema, type Theme } from "../domain/theme.js";
import { z } from "zod";

const TENANT_ID = "default";

export async function themeRoutes(app: FastifyInstance) {
  /** Public: the sign-in screen needs the colours before anyone is signed in. */
  app.get("/api/theme", async () => {
    const tenant = await prisma.tenant.findUnique({ where: { id: TENANT_ID }, select: { name: true, theme: true } });
    return { name: tenant?.name ?? "CampusConnect", theme: (tenant?.theme as Theme | undefined) ?? DEFAULT_THEME };
  });

  /** Office only. Rejected with the failing pairs and their ratios when a text colour is below WCAG AA. */
  app.put("/api/theme", { onRequest: authenticate }, async (req) => {
    if (req.user.role !== "OFFICE") fail(403, "Only the university office changes the theme");
    const body = z
      .object({ name: z.string().trim().min(1).max(80), theme: themeSchema })
      .strict()
      .parse(req.body);
    const result = checkTheme(body.theme as Theme);
    if (!result.ok) {
      throw Object.assign(new Error("The theme does not meet WCAG AA contrast."), { statusCode: 422, details: { failures: result.failures } });
    }
    await prisma.tenant.upsert({
      where: { id: TENANT_ID },
      update: { name: body.name, theme: body.theme },
      create: { id: TENANT_ID, name: body.name, theme: body.theme },
    });
    return { ok: true };
  });
}

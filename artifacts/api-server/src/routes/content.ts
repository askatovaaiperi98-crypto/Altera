import { and, asc, eq, isNull, lte, or } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { ListPublishedContentQueryParams, ListPublishedContentResponse } from "@workspace/api-zod";
import { db, managedContentTable } from "@workspace/db";

const router: IRouter = Router();

router.get("/content", async (req, res): Promise<void> => {
  const parsed = ListPublishedContentQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const items = await db
    .select()
    .from(managedContentTable)
    .where(
      and(
        eq(managedContentTable.published, true),
        or(
          isNull(managedContentTable.scheduledDate),
          lte(managedContentTable.scheduledDate, today),
        ),
        parsed.data.kind
          ? eq(managedContentTable.kind, parsed.data.kind)
          : undefined,
      ),
    )
    .orderBy(asc(managedContentTable.sortOrder), asc(managedContentTable.createdAt));

  res.json(
    ListPublishedContentResponse.parse(
      items.map((item) => ({
        ...item,
        updatedAt: item.updatedAt.toISOString(),
      })),
    ),
  );
});

export default router;

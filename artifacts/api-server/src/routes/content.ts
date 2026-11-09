import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetAtlasAvailabilityResponse,
  GetPublishedContentItemParams,
  GetPublishedContentItemResponse,
  ListPublishedContentQueryParams,
  ListPublishedContentResponse,
} from "@workspace/api-zod";
import { db, managedContentTable } from "@workspace/db";

const router: IRouter = Router();
const atlasKinds = ["atlas_item", "atlas_era", "atlas_boundary"] as const;
const maxHistoricalYear = 10000;

function publishedWhere() {
  const today = new Date().toISOString().slice(0, 10);
  return and(
    eq(managedContentTable.published, true),
    or(
      isNull(managedContentTable.scheduledDate),
      lte(managedContentTable.scheduledDate, today),
    ),
  );
}

function contentResult(item: typeof managedContentTable.$inferSelect) {
  return {
    ...item,
    updatedAt: item.updatedAt.toISOString(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validYear(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= -100000 && Number(value) <= 10000;
}

router.get("/content/atlas/availability", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: managedContentTable.id,
      kind: managedContentTable.kind,
      title: managedContentTable.title,
      description: managedContentTable.description,
      data: managedContentTable.data,
    })
    .from(managedContentTable)
    .where(and(publishedWhere(), inArray(managedContentTable.kind, [...atlasKinds])));

  const years = new Set<number>();
  const eras: Array<{
    id: string;
    title: string;
    startYear: number;
    endYear: number;
    description: string;
  }> = [];

  for (const item of rows) {
    const data = item.data;
    if (!isRecord(data)) continue;
    if (validYear(data.startYear)) years.add(data.startYear);
    if (validYear(data.endYear)) years.add(data.endYear);
    if (
      item.kind === "atlas_era" &&
      validYear(data.startYear) &&
      validYear(data.endYear) &&
      data.endYear >= data.startYear
    ) {
      eras.push({
        id: item.id,
        title: item.title,
        startYear: data.startYear,
        endYear: data.endYear,
        description: item.description,
      });
    }
  }

  res.json(
    GetAtlasAvailabilityResponse.parse({
      years: [...years].sort((a, b) => a - b),
      eras,
    }),
  );
});

router.get("/content/:id", async (req, res): Promise<void> => {
  const params = GetPublishedContentItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [item] = await db
    .select()
    .from(managedContentTable)
    .where(and(eq(managedContentTable.id, params.data.id), publishedWhere()))
    .limit(1);

  if (!item) {
    res.status(404).json({ error: "Published content item not found" });
    return;
  }
  res.json(GetPublishedContentItemResponse.parse(contentResult(item)));
});

router.get("/content", async (req, res): Promise<void> => {
  const parsed = ListPublishedContentQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const fromYear = parsed.data.atlasFromYear;
  const toYear = parsed.data.atlasToYear;
  const hasFromYear = fromYear !== undefined;
  const hasToYear = toYear !== undefined;
  if (hasFromYear !== hasToYear) {
    res.status(400).json({ error: "Both Atlas period bounds are required." });
    return;
  }
  if (
    hasFromYear &&
    hasToYear &&
    (fromYear! > toYear! ||
      (parsed.data.kind !== undefined && !atlasKinds.includes(parsed.data.kind as (typeof atlasKinds)[number])))
  ) {
    res.status(400).json({ error: "Invalid Atlas period filter." });
    return;
  }

  const startYear = sql<number>`CASE
    WHEN (${managedContentTable.data}->>'startYear') ~ '^-?[0-9]{1,6}$'
    THEN (${managedContentTable.data}->>'startYear')::integer
    ELSE NULL
  END`;
  const endYear = sql<number>`CASE
    WHEN (${managedContentTable.data}->>'endYear') ~ '^-?[0-9]{1,6}$'
    THEN (${managedContentTable.data}->>'endYear')::integer
    WHEN ${managedContentTable.kind} = 'atlas_boundary'
      AND (${managedContentTable.data}->>'endYear') IS NULL
    THEN ${maxHistoricalYear}
    ELSE ${startYear}
  END`;

  const periodFilter =
    hasFromYear && hasToYear
      ? and(
          parsed.data.kind
            ? eq(managedContentTable.kind, parsed.data.kind)
            : inArray(managedContentTable.kind, [...atlasKinds]),
          lte(startYear, toYear!),
          gte(endYear, fromYear!),
        )
      : parsed.data.kind
        ? eq(managedContentTable.kind, parsed.data.kind)
        : undefined;

  const items = await db
    .select()
    .from(managedContentTable)
    .where(and(publishedWhere(), periodFilter))
    .orderBy(asc(managedContentTable.sortOrder), asc(managedContentTable.createdAt));

  res.json(ListPublishedContentResponse.parse(items.map(contentResult)));
});

export default router;

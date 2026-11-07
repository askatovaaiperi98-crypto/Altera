import { Router, type IRouter } from "express";
import { SearchPlacesQueryParams, SearchPlacesResponse } from "@workspace/api-zod";

const router: IRouter = Router();
const cacheTtlMs = 24 * 60 * 60 * 1000;
const maxCacheEntries = 300;
const cache = new Map<
  string,
  { expiresAt: number; results: Array<{ name: string; latitude: number; longitude: number; category?: string }> }
>();

let nextRequestAt = 0;
let requestQueue: Promise<unknown> = Promise.resolve();

type NominatimResult = {
  display_name?: unknown;
  lat?: unknown;
  lon?: unknown;
  type?: unknown;
  category?: unknown;
  class?: unknown;
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function queryNominatim(query: string) {
  const cacheKey = query.toLocaleLowerCase("en-US");
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.results;

  const run = async () => {
    const waitMs = Math.max(0, nextRequestAt - Date.now());
    if (waitMs) await delay(waitMs);
    nextRequestAt = Date.now() + 1100;

    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "6");
    url.searchParams.set("q", query);
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "ListAtlas/1.0 (Folio Museum place search)",
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw new Error(`Place search provider returned ${response.status}`);

    const payload = (await response.json()) as NominatimResult[];
    const results = payload
      .filter(
        (item) =>
          typeof item.display_name === "string" &&
          typeof item.lat === "string" &&
          typeof item.lon === "string",
      )
      .map((item) => ({
        name: item.display_name as string,
        latitude: Number(item.lat),
        longitude: Number(item.lon),
        category:
          typeof item.type === "string"
            ? item.type
            : typeof item.class === "string"
              ? item.class
              : undefined,
      }))
      .filter(
        (item) =>
          Number.isFinite(item.latitude) &&
          item.latitude >= -90 &&
          item.latitude <= 90 &&
          Number.isFinite(item.longitude) &&
          item.longitude >= -180 &&
          item.longitude <= 180,
      );

    cache.set(cacheKey, { expiresAt: Date.now() + cacheTtlMs, results });
    while (cache.size > maxCacheEntries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    return results;
  };

  const pending = requestQueue.then(run, run);
  requestQueue = pending.then(
    () => undefined,
    () => undefined,
  );
  return pending;
}

router.get("/places/search", async (req, res): Promise<void> => {
  const parsed = SearchPlacesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const query = parsed.data.q.trim();
  if (query.length < 2) {
    res.status(400).json({ error: "Enter at least two characters." });
    return;
  }

  try {
    const results = await queryNominatim(query);
    res.json(SearchPlacesResponse.parse(results));
  } catch (error) {
    req.log.warn({ err: error }, "Place search provider unavailable");
    res.status(502).json({ error: "Place search is temporarily unavailable." });
  }
});

export default router;

import { Readable } from 'stream';
import {
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from '@workspace/api-zod';
import { Router, type IRouter, type Request, type Response } from 'express';

import { ObjectPermission } from '../lib/objectAcl';
import {
  ObjectNotFoundError,
  ObjectStorageService,
} from '../lib/objectStorage';
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { db, booksTable, managedContentTable } from '@workspace/db';
import {
  currentUserFromResponse,
  requirePermission,
  requireCurrentUser,
} from '../middlewares/auth';

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

/**
 * POST /storage/uploads/request-url
 *
 * Request a presigned URL for file upload.
 * The client sends JSON metadata (name, size, contentType) — NOT the file.
 * Then uploads the file directly to the returned presigned URL.
 * Requires the content-write permission so public readers cannot mint upload URLs.
 */
router.post(
  '/storage/uploads/request-url',
  requirePermission('content:write'),
  async (req: Request, res: Response) => {
    const parsed = RequestUploadUrlBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Missing or invalid required fields' });
      return;
    }

    try {
      const { name, size, contentType } = parsed.data;

      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      const objectPath =
        objectStorageService.normalizeObjectEntityPath(uploadURL);

      res.json(
        RequestUploadUrlResponse.parse({
          uploadURL,
          objectPath,
          metadata: { name, size, contentType },
        }),
      );
    } catch (error) {
      req.log.error({ err: error }, 'Error generating upload URL');
      res.status(500).json({ error: 'Failed to generate upload URL' });
    }
  },
);

/**
 * GET /storage/public-objects/*
 *
 * Serve public assets from PUBLIC_OBJECT_SEARCH_PATHS.
 * These are unconditionally public — no authentication or ACL checks.
 * IMPORTANT: Always provide this endpoint when object storage is set up.
 */
router.get(
  '/storage/public-objects/*filePath',
  async (req: Request, res: Response) => {
    try {
      const raw = req.params.filePath;
      const filePath = Array.isArray(raw) ? raw.join('/') : raw;
      const file = await objectStorageService.searchPublicObject(filePath);
      if (!file) {
        res.status(404).json({ error: 'File not found' });
        return;
      }

      const response = await objectStorageService.downloadObject(file);

      res.status(response.status);
      response.headers.forEach((value, key) => res.setHeader(key, value));

      if (response.body) {
        const nodeStream = Readable.fromWeb(
          response.body as ReadableStream<Uint8Array>,
        );
        nodeStream.pipe(res);
      } else {
        res.end();
      }
    } catch (error) {
      req.log.error({ err: error }, 'Error serving public object');
      res.status(500).json({ error: 'Failed to serve public object' });
    }
  },
);

/**
 * GET /storage/objects/*
 *
 * Serve object entities from PRIVATE_OBJECT_DIR.
 * These are served from a separate path from /public-objects and can optionally
 * be protected with authentication or ACL checks based on the use case.
 */
router.get(
  '/storage/objects/*path',
  async (req: Request, res: Response, next) => {
    const raw = req.params.path;
    const wildcardPath = Array.isArray(raw) ? raw.join('/') : raw;
    const objectPath = `/objects/${wildcardPath}`;
    const today = new Date().toISOString().slice(0, 10);
    try {
      const [publishedBoundary] = await db
        .select({ id: managedContentTable.id })
        .from(managedContentTable)
        .where(
          and(
            eq(managedContentTable.kind, 'atlas_boundary'),
            eq(managedContentTable.published, true),
            sql`${managedContentTable.data}->>'geojsonPath' = ${objectPath}`,
            or(
              isNull(managedContentTable.scheduledDate),
              lte(managedContentTable.scheduledDate, today),
            ),
          ),
        )
        .limit(1);
      if (publishedBoundary) {
        res.locals.publicAtlasObject = true;
        next();
        return;
      }
      requireCurrentUser(req, res, next);
    } catch (error) {
      req.log.error({ err: error }, 'Unable to check public Atlas object');
      res.status(500).json({ error: 'Unable to read object' });
    }
  },
  async (req: Request, res: Response) => {
  try {
    const raw = req.params.path;
    const wildcardPath = Array.isArray(raw) ? raw.join('/') : raw;
    const objectPath = `/objects/${wildcardPath}`;
    const isPublicAtlasObject = res.locals.publicAtlasObject === true;
    const user = isPublicAtlasObject ? null : currentUserFromResponse(res);
    let mayRead = isPublicAtlasObject;
    if (!mayRead) {
      const [ownedBook] = await db
        .select({ id: booksTable.id })
        .from(booksTable)
        .where(
          and(
            eq(booksTable.userId, user!.id),
            eq(booksTable.coverPath, objectPath),
          ),
        )
        .limit(1);
      mayRead = Boolean(ownedBook);
    }
    if (!mayRead) {
      const linkedContent = await db
        .select({
          published: managedContentTable.published,
          scheduledDate: managedContentTable.scheduledDate,
        })
        .from(managedContentTable)
        .where(
          or(
            eq(managedContentTable.imagePath, objectPath),
            sql`${managedContentTable.data}->>'geojsonPath' = ${objectPath}`,
          ),
        );
      const today = new Date().toISOString().slice(0, 10);
      mayRead =
        linkedContent.some(
          (content) =>
            content.published &&
            (!content.scheduledDate || content.scheduledDate <= today),
        ) ||
        Boolean(user && ["editor", "administrator"].includes(user.roleId));
    }
    if (!mayRead) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const objectFile =
      await objectStorageService.getObjectEntityFile(objectPath);

    const response = await objectStorageService.downloadObject(objectFile);

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    if (response.body) {
      const nodeStream = Readable.fromWeb(
        response.body as ReadableStream<Uint8Array>,
      );
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      req.log.warn({ err: error }, 'Object not found');
      res.status(404).json({ error: 'Object not found' });
      return;
    }
    req.log.error({ err: error }, 'Error serving object');
    res.status(500).json({ error: 'Failed to serve object' });
  }
  },
);

export default router;

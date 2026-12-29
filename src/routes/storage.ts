/**
 * Storage routes (local-disk variant) — standalone deployment overlay.
 *
 * Drop-in replacement for routes/storage.ts in the standalone build.
 */
import { Readable } from "stream";
import express, { Router, type IRouter, type Request, type Response } from "express";
import { requireSuperAdmin } from "../lib/permissions";
import {
  ObjectNotFoundError,
  ObjectStorageService,
  saveUploadObject,
  verifyUploadToken,
} from "../lib/objectStorage.local";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

router.post(
  "/storage/uploads/request-url",
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { name, size, content_type } = (req.body ?? {}) as {
      name?: unknown;
      size?: unknown;
      content_type?: unknown;
    };
    if (typeof name !== "string" || typeof size !== "number" || typeof content_type !== "string") {
      res.status(400).json({ error: "Missing or invalid required fields" });
      return;
    }
    try {
      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);
      res.json({ upload_url: uploadURL, object_path: objectPath });
    } catch (error) {
      req.log?.error?.({ err: error }, "Error generating upload URL");
      res.status(500).json({ error: "Failed to generate upload URL" });
    }
  },
);

router.put(
  "/storage/upload/:id",
  express.raw({ type: () => true, limit: "6mb" }),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const objectId = String((req.params as Record<string, string>).id);
      const exp = String((req.query.exp as string) ?? "");
      const sig = String((req.query.sig as string) ?? "");
      if (!verifyUploadToken(objectId, exp, sig)) {
        res.status(403).json({ error: "Invalid or expired upload token" });
        return;
      }
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: "Empty upload" });
        return;
      }
      const contentType = String(req.headers["content-type"] || "");
      await saveUploadObject(objectId, body, contentType);
      res.status(200).json({ ok: true });
    } catch (error) {
      req.log?.error?.({ err: error }, "Error saving uploaded object");
      res.status(500).json({ error: "Upload failed" });
    }
  },
);

/**
 * Express 4 (the version used by this app) does not support Express 5's named
 * wildcard syntax ("*path"). Use a regular-expression route and params[0] so
 * nested object paths are matched consistently on Express 4 and 5.
 */
router.get(/^\/storage\/objects\/(.+)$/, async (req: Request, res: Response): Promise<void> => {
  const objectId = String((req.params as Record<string, string>)[0] || "");
  if (!objectId.startsWith("uploads/") || objectId.includes("..")) {
    res.status(404).json({ error: "File not found" });
    return;
  }
  try {
    const objectFile = await objectStorageService.getObjectEntityFile(`/objects/${objectId}`);
    const response = await objectStorageService.downloadObject(objectFile, 3600);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "File not found" });
      return;
    }
    req.log?.error?.({ err: error }, "Error serving object");
    res.status(500).json({ error: "Failed to serve object" });
  }
});

export default router;

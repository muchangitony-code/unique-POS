/**
 * Local-disk object storage — standalone deployment overlay.
 */
import { randomUUID, createHmac, timingSafeEqual } from "crypto";
import { Readable } from "stream";
import * as fs from "fs";
import * as fsp from "fs/promises";
import * as path from "path";

const STORAGE_ROOT = process.env.LOCAL_STORAGE_DIR
  ? path.resolve(process.env.LOCAL_STORAGE_DIR)
  : path.resolve(process.cwd(), "storage");

function uploadsDir(): string { return path.join(STORAGE_ROOT, "uploads"); }
const UPLOAD_TTL_MS = 15 * 60 * 1000;
function uploadSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is required for upload signing");
  return s;
}
function signUpload(objectId: string, exp: string): string {
  return createHmac("sha256", uploadSecret()).update(`${objectId}.${exp}`).digest("hex");
}

export function verifyUploadToken(objectId: string, exp: string, sig: string): boolean {
  const expNum = Number(exp);
  if (!objectId || !exp || !sig || !Number.isFinite(expNum) || Date.now() > expNum) return false;
  const expected = signUpload(objectId, exp);
  const a = Buffer.from(sig), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
};
const ALLOWED_IMAGE_TYPES = new Set(Object.values(CONTENT_TYPES));

async function readStoredContentType(absPath: string): Promise<string | null> {
  try {
    const raw = await fsp.readFile(`${absPath}.meta.json`, "utf8");
    const parsed = JSON.parse(raw) as { contentType?: unknown };
    return typeof parsed.contentType === "string" && ALLOWED_IMAGE_TYPES.has(parsed.contentType)
      ? parsed.contentType
      : null;
  } catch {
    return null;
  }
}

async function detectImageContentType(absPath: string): Promise<string | null> {
  const handle = await fsp.open(absPath, "r");
  try {
    const header = Buffer.alloc(512);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    const data = header.subarray(0, bytesRead);
    if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
    if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
    if (data.length >= 6 && ["GIF87a", "GIF89a"].includes(data.subarray(0, 6).toString("ascii"))) return "image/gif";
    if (data.length >= 12 && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
    const text = data.toString("utf8").replace(/^\\uFEFF/, "").trimStart();
    if (/<svg(?:\\s|>)/i.test(text) || (/^<\\?xml[^>]*>\\s*/i.test(text) && /<svg(?:\\s|>)/i.test(text))) return "image/svg+xml";
    return null;
  } finally {
    await handle.close();
  }
}

export class ObjectNotFoundError extends Error {
  constructor() { super("Object not found"); this.name = "ObjectNotFoundError"; Object.setPrototypeOf(this, ObjectNotFoundError.prototype); }
}

export class LocalFile {
  constructor(public readonly absPath: string, public readonly contentType: string = "application/octet-stream") {}
  async download(): Promise<[Buffer]> { return [await fsp.readFile(this.absPath)]; }
  createReadStream(): Readable { return fs.createReadStream(this.absPath); }
}

export class ObjectStorageService {
  constructor() {}

  async getObjectEntityUploadURL(): Promise<string> {
    const objectId = randomUUID();
    const exp = String(Date.now() + UPLOAD_TTL_MS);
    return `/api/storage/upload/${objectId}?exp=${exp}&sig=${signUpload(objectId, exp)}`;
  }

  normalizeObjectEntityPath(rawPath: string): string {
    const m = rawPath.match(/\/storage\/upload\/([A-Za-z0-9._-]+)(?:[?#]|$)/);
    return m ? `/objects/uploads/${m[1]}` : rawPath;
  }

  /** Validate a persisted object reference before allowing branding to use it. */
  async objectExists(objectPath: string): Promise<boolean> {
    try { await this.getObjectEntityFile(objectPath); return true; } catch { return false; }
  }

  async getObjectEntityFile(objectPath: string): Promise<LocalFile> {
    if (!objectPath.startsWith("/objects/")) throw new ObjectNotFoundError();
    const rel = objectPath.slice("/objects/".length);
    if (!rel || rel.includes("..")) throw new ObjectNotFoundError();
    const abs = path.join(STORAGE_ROOT, rel);
    if (!fs.existsSync(abs)) throw new ObjectNotFoundError();
    const storedType = await readStoredContentType(abs);
    const inferredType = CONTENT_TYPES[path.extname(abs).toLowerCase()];
    const detectedType = storedType || inferredType ? null : await detectImageContentType(abs);
    return new LocalFile(abs, storedType ?? inferredType ?? detectedType ?? "application/octet-stream");
  }

  async downloadObject(file: LocalFile, cacheTtlSec = 3600): Promise<Response> {
    const stat = await fsp.stat(file.absPath);
    const webStream = Readable.toWeb(file.createReadStream()) as ReadableStream;
    return new Response(webStream, { headers: {
      "Content-Type": file.contentType,
      "Cache-Control": `public, max-age=${cacheTtlSec}`,
      "Content-Length": String(stat.size),
    }});
  }
}

export async function saveUploadObject(
  objectId: string,
  data: Buffer,
  contentType = "application/octet-stream",
): Promise<string> {
  const safe = objectId.replace(/[^A-Za-z0-9._-]/g, "");
  if (!safe) throw new Error("Invalid object id");
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) throw new Error("Unsupported image content type");
  await fsp.mkdir(uploadsDir(), { recursive: true });
  const abs = path.join(uploadsDir(), safe);
  await fsp.writeFile(abs, data);
  // Upload ids are extensionless UUIDs. Persist the MIME type alongside the
  // bytes so GET /objects/... serves image/png, image/jpeg, etc. rather than
  // application/octet-stream (which prevents reliable <img> rendering).
  await fsp.writeFile(`${abs}.meta.json`, JSON.stringify({ contentType }), "utf8");
  return `/objects/uploads/${safe}`;
}

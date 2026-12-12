// Where the service keeps what it makes: tiles, the core file, the manifest, kept places. One interface, two kinds:
// a folder on disk (one machine, tests) and an S3 bucket (MinIO locally, S3/R2/GCS in the cloud), which every copy of
// the service shares and a CDN can serve straight to the app.
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  CreateBucketCommand, DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand, ListObjectsV2Command, NoSuchKey,
  PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';

/** `encoding`: the Content-Encoding of a packed file (shared/compression.ts), sent along when it is served. */
export type PutOptions = { contentType: string; encoding?: string; cacheControl: string };

export interface ObjectStore {
  readonly kind: string;
  /** The stored bytes (packed files come back packed), or undefined. */
  get(key: string): Promise<Buffer | undefined>;
  put(key: string, body: Buffer, opts: PutOptions): Promise<void>;
  /** The next path segment under a prefix ending in '/': for tiles/<model>/ that is the run keys. */
  children(prefix: string): Promise<string[]>;
  deletePrefix(prefix: string): Promise<number>;
}

export class FsStore implements ObjectStore {
  readonly kind = 'disk';
  constructor(private dir: string) {}
  private path = (key: string) => resolve(this.dir, key);

  async get(key: string) {
    try {
      return await readFile(this.path(key));
    } catch {
      return undefined;
    }
  }

  async put(key: string, body: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(`${p}.tmp`, body);
    await rename(`${p}.tmp`, p); // whole files only: a reader never sees half a tile
  }

  async children(prefix: string) {
    try {
      return (await readdir(this.path(prefix), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      return [];
    }
  }

  async deletePrefix(prefix: string) {
    await rm(this.path(prefix), { recursive: true, force: true });
    return 1;
  }
}

export type S3Config = { endpoint?: string; region: string; bucket: string; accessKeyId?: string; secretAccessKey?: string; forcePathStyle: boolean };

export class S3Store implements ObjectStore {
  readonly kind: string;
  private s3: S3Client;
  constructor(private cfg: S3Config) {
    this.kind = `s3://${cfg.bucket}${cfg.endpoint ? ` at ${cfg.endpoint}` : ''}`;
    this.s3 = new S3Client({
      region: cfg.region, endpoint: cfg.endpoint, forcePathStyle: cfg.forcePathStyle,
      credentials: cfg.accessKeyId && cfg.secretAccessKey ? { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey } : undefined,
    });
  }

  /** Create the bucket if it is missing (a fresh local store; in the cloud it exists already). */
  async ensureBucket() {
    // The storage may still be starting (containers start together): try for a minute before giving up.
    for (let attempt = 1; ; attempt++) {
      try {
        try {
          await this.s3.send(new HeadBucketCommand({ Bucket: this.cfg.bucket }));
        } catch (e) {
          if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 404) throw e;
          await this.s3.send(new CreateBucketCommand({ Bucket: this.cfg.bucket }));
          console.log(`  + bucket ${this.cfg.bucket}`);
        }
        return;
      } catch (e) {
        if (attempt >= 12) throw e;
        console.log(`  … waiting for the store (${(e as Error).message})`);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  async get(key: string) {
    try {
      const r = await this.s3.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    } catch (e) {
      if (e instanceof NoSuchKey || (e as { name?: string }).name === 'NoSuchKey') return undefined;
      throw e;
    }
  }

  async put(key: string, body: Buffer, opts: PutOptions) {
    await this.s3.send(new PutObjectCommand({
      Bucket: this.cfg.bucket, Key: key, Body: body, ContentType: opts.contentType,
      ContentEncoding: opts.encoding, CacheControl: opts.cacheControl,
    }));
  }

  async children(prefix: string) {
    const out: string[] = [];
    let token: string | undefined;
    do {
      const r = await this.s3.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: prefix, Delimiter: '/', ContinuationToken: token }));
      for (const p of r.CommonPrefixes ?? []) if (p.Prefix) out.push(p.Prefix.slice(prefix.length).replace(/\/$/, ''));
      token = r.NextContinuationToken;
    } while (token);
    return out;
  }

  async deletePrefix(prefix: string) {
    let n = 0, token: string | undefined;
    do {
      const r = await this.s3.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: prefix, ContinuationToken: token }));
      const keys = (r.Contents ?? []).map((o) => ({ Key: o.Key! }));
      for (let i = 0; i < keys.length; i += 1000) {
        await this.s3.send(new DeleteObjectsCommand({ Bucket: this.cfg.bucket, Delete: { Objects: keys.slice(i, i + 1000), Quiet: true } }));
      }
      n += keys.length;
      token = r.NextContinuationToken;
    } while (token);
    return n;
  }
}

/** JSON in the store: small shared state (the manifest, kept places). */
export async function getJsonObject<T>(store: ObjectStore, key: string): Promise<T | undefined> {
  const b = await store.get(key);
  return b ? (JSON.parse(b.toString('utf8')) as T) : undefined;
}

export async function putJsonObject(store: ObjectStore, key: string, value: unknown, cacheControl = 'no-cache') {
  await store.put(key, Buffer.from(JSON.stringify(value)), { contentType: 'application/json', cacheControl });
}


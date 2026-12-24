// Where the builder keeps what it makes: tiles, the core file, the manifest, the stations. One interface, two kinds:
// a folder on disk (tests) and an S3 bucket (SeaweedFS locally, S3 or R2 in the cloud), which the Worker serves.
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { unpackSync } from '@whitelark/core';
import { asBuffer, compression } from './compression';
import { log } from './log';

/** `encoding`: the Content-Encoding of a packed file (shared/compression.ts), sent along when it is served. */
export type PutOptions = { contentType: string; encoding?: string; cacheControl: string };

export interface ObjectStore {
  readonly kind: string;
  /** The stored bytes (packed files come back packed), or undefined. */
  get(key: string): Promise<Buffer | undefined>;
  /** Bytes [offset, offset + length) of an object (fewer at its end), or undefined when there is no such object. */
  getRange(key: string, offset: number, length: number): Promise<Buffer | undefined>;
  put(key: string, body: Buffer, opts: PutOptions): Promise<void>;
  /** A local file as an object, streamed (an archive may be hundreds of MB). */
  putFile(key: string, path: string, opts: PutOptions): Promise<void>;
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

  async getRange(key: string, offset: number, length: number) {
    let f;
    try {
      f = await open(this.path(key), 'r');
    } catch {
      return undefined;
    }
    try {
      const b = Buffer.alloc(length);
      const { bytesRead } = await f.read(b, 0, length, offset);
      return b.subarray(0, bytesRead);
    } finally {
      await f.close();
    }
  }

  async put(key: string, body: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(`${p}.tmp`, body);
    await rename(`${p}.tmp`, p); // whole files only: a reader never sees half a tile
  }

  async putFile(key: string, path: string) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await copyFile(path, `${p}.tmp`);
    await rename(`${p}.tmp`, p);
  }

  async children(prefix: string) {
    try {
      return (await readdir(this.path(prefix), { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {
      return [];
    }
  }

  async deletePrefix(prefix: string) {
    await rm(this.path(prefix), { recursive: true, force: true });
    return 1;
  }
}

export type S3Config = {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
};

export class S3Store implements ObjectStore {
  readonly kind: string;
  private s3: S3Client;
  constructor(private cfg: S3Config) {
    this.kind = `s3://${cfg.bucket}${cfg.endpoint ? ` at ${cfg.endpoint}` : ''}`;
    this.s3 = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: cfg.forcePathStyle,
      // Checksums only where S3 demands them: R2 and others don't take the SDK's default ones on a streamed upload.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials:
        cfg.accessKeyId && cfg.secretAccessKey
          ? { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey }
          : undefined,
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
          const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
          if (status === 403) return; // a key for the objects only (R2) may not ask about the bucket; a wrong key fails at the first read
          if (status !== 404) throw e;
          await this.s3.send(new CreateBucketCommand({ Bucket: this.cfg.bucket }));
          log.info('bucket made', { store: this.cfg.bucket });
        }
        return;
      } catch (e) {
        if (attempt >= 12) throw e;
        log.warn('waiting for the store', { err: e });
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

  async getRange(key: string, offset: number, length: number) {
    try {
      const r = await this.s3.send(
        new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key, Range: `bytes=${offset}-${offset + length - 1}` }),
      );
      return Buffer.from(await r.Body!.transformToByteArray());
    } catch (e) {
      if (e instanceof NoSuchKey || (e as { name?: string }).name === 'NoSuchKey') return undefined;
      // Past the end of the object: nothing there.
      if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 416) return Buffer.alloc(0);
      throw e;
    }
  }

  async put(key: string, body: Buffer, opts: PutOptions) {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.cfg.bucket,
        Key: key,
        Body: body,
        ContentType: opts.contentType,
        ContentEncoding: opts.encoding,
        CacheControl: opts.cacheControl,
      }),
    );
  }

  async putFile(key: string, path: string, opts: PutOptions) {
    const { size } = await stat(path);
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.cfg.bucket,
        Key: key,
        Body: createReadStream(path),
        ContentLength: size,
        ContentType: opts.contentType,
        ContentEncoding: opts.encoding,
        CacheControl: opts.cacheControl,
      }),
    );
  }

  async children(prefix: string) {
    const out: string[] = [];
    let token: string | undefined;
    do {
      const r = await this.s3.send(
        new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: prefix, Delimiter: '/', ContinuationToken: token }),
      );
      for (const p of r.CommonPrefixes ?? []) if (p.Prefix) out.push(p.Prefix.slice(prefix.length).replace(/\/$/, ''));
      token = r.NextContinuationToken;
    } while (token);
    return out;
  }

  async deletePrefix(prefix: string) {
    let n = 0,
      token: string | undefined;
    do {
      const r = await this.s3.send(
        new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: prefix, ContinuationToken: token }),
      );
      const keys = (r.Contents ?? []).map((o) => ({ Key: o.Key! }));
      for (let i = 0; i < keys.length; i += 1000) {
        await this.s3.send(
          new DeleteObjectsCommand({
            Bucket: this.cfg.bucket,
            Delete: { Objects: keys.slice(i, i + 1000), Quiet: true },
          }),
        );
      }
      n += keys.length;
      token = r.NextContinuationToken;
    } while (token);
    return n;
  }
}

/** JSON in the store: small shared state (the manifest, the station list), packed or not. */
export async function getJsonObject<T>(store: ObjectStore, key: string): Promise<T | undefined> {
  const b = await store.get(key);
  return b ? (JSON.parse(new TextDecoder().decode(unpackSync(compression, b))) as T) : undefined;
}

export async function putJsonObject(
  store: ObjectStore,
  key: string,
  value: unknown,
  cacheControl = 'no-cache',
  packed = false,
) {
  const json = Buffer.from(JSON.stringify(value));
  await store.put(key, packed ? asBuffer(compression.compressSync(json)) : json, {
    contentType: 'application/json',
    encoding: packed ? compression.encoding : undefined,
    cacheControl,
  });
}

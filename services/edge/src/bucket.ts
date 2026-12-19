// The bucket the Worker reads, over the S3 API (any S3-compatible store: SeaweedFS locally, R2 on Cloudflare), and a
// PMTiles archive in it read by byte range. Shared by the conditions (conditions.ts) and the tile sets (tilesets.ts).
import { AwsClient } from 'aws4fetch';
import { PmEtagMismatch, type PmSource } from '@whitelark/core';

/** The part of a bucket used here (the tests pass a folder). */
export interface Bucket {
  get(
    key: string,
    options?: { range?: { offset: number; length: number }; onlyIf?: { etagMatches: string } },
  ): Promise<BucketObject | null>;
}
/** `arrayBuffer` is missing when `onlyIf` didn't hold. */
type BucketObject = { etag: string; arrayBuffer?: () => Promise<ArrayBuffer> };

/** Where the bucket is and how to sign in: the same names the conditions service uses (infra/docker-compose.yml). */
export type S3Env = {
  S3_ENDPOINT: string;
  S3_REGION?: string;
  S3_BUCKET: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
};

/** A bucket over the S3 API, by path (`<endpoint>/<bucket>/<key>`), which every S3-compatible store answers. */
export class S3Bucket implements Bucket {
  private client: AwsClient;
  private base: string;
  constructor(env: S3Env) {
    for (const k of ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const)
      if (!env[k]) throw new Error(`${k} is not set`);
    this.client = new AwsClient({
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      service: 's3',
      region: env.S3_REGION || 'auto',
    });
    this.base = `${env.S3_ENDPOINT.replace(/\/$/, '')}/${env.S3_BUCKET}`;
  }
  async get(key: string, options?: Parameters<Bucket['get']>[1]): Promise<BucketObject | null> {
    const headers: Record<string, string> = {};
    if (options?.range)
      headers.Range = `bytes=${options.range.offset}-${options.range.offset + options.range.length - 1}`;
    if (options?.onlyIf) headers['If-Match'] = `"${options.onlyIf.etagMatches}"`;
    const res = await this.client.fetch(`${this.base}/${key.split('/').map(encodeURIComponent).join('/')}`, {
      headers,
    });
    if (res.status === 404) return null;
    const etag = (res.headers.get('ETag') ?? '').replace(/"/g, '');
    if (res.status === 412) return { etag };
    if (!res.ok) throw new Error(`${res.status} from the bucket for ${key}`);
    return { etag, arrayBuffer: () => res.arrayBuffer() };
  }
}

/** An archive in the bucket as a byte-range source. The etag guards against an archive replaced between two reads. */
export class BucketSource implements PmSource {
  constructor(
    private bucket: Bucket,
    private key: string,
  ) {}
  getKey() {
    return this.key;
  }
  async getBytes(offset: number, length: number, _signal?: AbortSignal, etag?: string) {
    const o = await this.bucket.get(this.key, {
      range: { offset, length },
      onlyIf: etag ? { etagMatches: etag } : undefined,
    });
    if (!o) throw new ArchiveMissing(this.key);
    if (!o.arrayBuffer) throw new PmEtagMismatch();
    return { data: await o.arrayBuffer(), etag: o.etag };
  }
}
export class ArchiveMissing extends Error {}

/** An answer to a GET: `type` defaults to JSON, `status` to 200; `gzip` marks bytes stored packed. */
export type Answer = {
  body: ArrayBuffer | Uint8Array<ArrayBuffer>;
  gzip: boolean;
  cache: string;
  type?: string;
  status?: number;
};

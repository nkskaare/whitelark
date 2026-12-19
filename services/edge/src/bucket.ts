// The part of an R2 bucket the Worker uses, and a PMTiles archive in it read by byte range. Shared by the conditions
// (conditions.ts) and the tile sets (tilesets.ts).
import { PmEtagMismatch, type PmSource } from '@whitelark/core';

/** The part of an R2 bucket used here (the tests pass a folder). */
export interface Bucket {
  get(key: string, options?: { range?: { offset: number; length: number }; onlyIf?: { etagMatches: string } }): Promise<BucketObject | null>;
}
/** `arrayBuffer` is missing when `onlyIf` didn't hold. */
type BucketObject = { httpEtag: string; etag: string; arrayBuffer?: () => Promise<ArrayBuffer> };

/** An archive in the bucket as a byte-range source. The etag guards against an archive replaced between two reads. */
export class BucketSource implements PmSource {
  constructor(private bucket: Bucket, private key: string) {}
  getKey() { return this.key; }
  async getBytes(offset: number, length: number, _signal?: AbortSignal, etag?: string) {
    const o = await this.bucket.get(this.key, { range: { offset, length }, onlyIf: etag ? { etagMatches: etag } : undefined });
    if (!o) throw new ArchiveMissing(this.key);
    if (!o.arrayBuffer) throw new PmEtagMismatch();
    return { data: await o.arrayBuffer(), etag: o.etag };
  }
}
export class ArchiveMissing extends Error {}

/** An answer to a GET: `type` defaults to JSON, `status` to 200; `gzip` marks bytes stored packed. */
export type Answer = { body: ArrayBuffer | Uint8Array<ArrayBuffer>; gzip: boolean; cache: string; type?: string; status?: number };

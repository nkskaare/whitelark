// Puts one of our prebuilt tile sets in a bucket (docs/PLAN-tilesets.md), where the Worker serves it from:
//
//   pnpm tilesets:upload <name> [file]            the local bucket (Docker Compose's storage), e.g. bev-oek
//   pnpm tilesets:upload <name> [file] --remote   the remote one, for everyone
//
// The file defaults to pipeline/packs/cache/<name>.pmtiles, where the build scripts write. It replaces the set's file
// (`tilesets/<name>.pmtiles`); tiles already cached go stale within a week. Multipart, so it works for files of many
// GB (`wrangler r2 object put` stops at 300 MB), each part tried up to 10 times; a file of the same size already there
// is not sent again (--force sends it anyway).
//
// The remote bucket and a key that may write to it come from infra/.env (ENV_FILE for another file): REMOTE_S3_ENDPOINT,
// REMOTE_S3_ACCESS_KEY_ID, REMOTE_S3_SECRET_ACCESS_KEY, REMOTE_S3_BUCKET (default whitelark) and REMOTE_S3_REGION
// (default auto). The local bucket needs none (STORAGE_PORT if it isn't on 8333). The keys are never printed.
import { open, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  HeadObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { tilesetKey, tilesets } from '@whitelark/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2),
  force = args.includes('--force'),
  remote = args.includes('--remote');
const [name, file = name && `${ROOT}/pipeline/packs/cache/${name}.pmtiles`] = args.filter((a) => !a.startsWith('--'));
const known = [...tilesets().keys()];
if (!name || !known.includes(name)) {
  console.error(
    `Usage: pnpm tilesets:upload <name> [file] [--remote] [--force]. Tile sets the maps use: ${known.join(', ')}`,
  );
  process.exit(1);
}

const envFile = process.env.ENV_FILE ?? `${ROOT}/infra/.env`;
try {
  process.loadEnvFile(envFile);
} catch {
  // Set in the environment instead.
}
const env = (k: string) => process.env[`REMOTE_S3_${k}`];
const need = ['ENDPOINT', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY']
  .filter((k) => remote && !env(k))
  .map((k) => `REMOTE_S3_${k}`);
if (need.length) {
  console.error(`Missing ${need.join(', ')}: put them in ${envFile} (infra/README.md) or the environment.`);
  process.exit(1);
}
// The local bucket's keys are Docker Compose's own (infra/seaweedfs/s3.json), local only.
const bucket = (remote && env('BUCKET')) || 'whitelark',
  key = tilesetKey(name);
const s3 = new S3Client(
  remote
    ? {
        endpoint: env('ENDPOINT'),
        region: env('REGION') || 'auto',
        credentials: { accessKeyId: env('ACCESS_KEY_ID')!, secretAccessKey: env('SECRET_ACCESS_KEY')! },
      }
    : {
        endpoint: `http://localhost:${process.env.STORAGE_PORT || 8333}`,
        region: 'us-east-1',
        forcePathStyle: true,
        credentials: { accessKeyId: 'whitelark', secretAccessKey: 'whitelark-local-only' },
      },
);

const size = (await stat(file)).size,
  gb = (n: number) => `${(n / 1e9).toFixed(2)} GB`;
const there = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
if (there?.ContentLength === size && !force) {
  console.log(`${bucket}/${key} is already there with the same size (${gb(size)}). --force to send it again.`);
  process.exit(0);
}

console.log(`${file} (${gb(size)}) → ${bucket}/${key}`);
const PART = 16 * 1024 * 1024,
  AT_ONCE = 4,
  TRIES = 10; // 16 MB parts: 278 for 4.6 GB, S3 allows 10 000
const parts = Math.ceil(size / PART),
  started = Date.now(),
  f = await open(file);
const { UploadId } = await s3.send(
  new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: 'application/vnd.pmtiles' }),
);
const etags: string[] = [];
let next = 0,
  sent = 0;
async function sendPart(i: number) {
  const length = Math.min(PART, size - i * PART),
    body = Buffer.alloc(length);
  await f.read(body, 0, length, i * PART);
  for (let t = 1; ; t++) {
    try {
      const r = await s3.send(
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId,
          PartNumber: i + 1,
          Body: body,
          ContentLength: length,
        }),
      );
      etags[i] = r.ETag!;
      break;
    } catch (e) {
      if (t >= TRIES) throw e;
      console.warn(`part ${i + 1}: ${(e as Error).message}; again in ${5 * t} s`);
      await new Promise((go) => setTimeout(go, 5000 * t));
    }
  }
  sent += length;
  const s = (Date.now() - started) / 1000;
  console.log(`${i + 1}/${parts}  ${gb(sent)}  ${(sent / 1e6 / s).toFixed(1)} MB/s`);
}
try {
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < parts) await sendPart(next++);
    }),
  );
  await s3.send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      UploadId,
      MultipartUpload: { Parts: etags.map((ETag, i) => ({ ETag, PartNumber: i + 1 })) },
    }),
  );
} catch (e) {
  await s3.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId })).catch(() => {});
  throw e;
} finally {
  await f.close();
}
console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s. Served at /api/tilesets/${name}/{z}/{x}/{y}.`);
// The Worker's cache keeps a 404 a day, also for tiles asked for before the file was there.
if (!remote)
  console.log(
    'Recreate the local Worker to forget its cache: docker compose -f infra/docker-compose.yml up -d --force-recreate worker',
  );

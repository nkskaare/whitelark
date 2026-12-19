// The bucket over the S3 API, against a stand-in for the store's answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S3Bucket } from '../src/bucket';

const env = {
  S3_ENDPOINT: 'http://storage:8333/',
  S3_BUCKET: 'whitelark',
  S3_ACCESS_KEY_ID: 'k',
  S3_SECRET_ACCESS_KEY: 's',
};

/** The requests made, answered with `answer`. */
function store(answer: (r: Request) => Response) {
  const seen: Request[] = [],
    real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init);
    seen.push(r);
    return answer(r);
  };
  return {
    seen,
    done: () => {
      globalThis.fetch = real;
    },
  };
}

test('a byte range, signed, by path; the etag without quotes', async () => {
  const s = store(() => new Response('abc', { status: 206, headers: { ETag: '"e1"' } }));
  try {
    const o = await new S3Bucket(env).get('tilesets/bev-oek.pmtiles', { range: { offset: 10, length: 3 } });
    assert.equal(s.seen[0].url, 'http://storage:8333/whitelark/tilesets/bev-oek.pmtiles');
    assert.equal(s.seen[0].headers.get('Range'), 'bytes=10-12');
    assert.match(s.seen[0].headers.get('Authorization') ?? '', /^AWS4-HMAC-SHA256 /);
    assert.equal(o?.etag, 'e1');
    assert.equal(new TextDecoder().decode(await o!.arrayBuffer!()), 'abc');
  } finally {
    s.done();
  }
});

test('none there: null; replaced since (412): no bytes; anything else throws', async () => {
  for (const [status, check] of [
    [404, (o: unknown) => assert.equal(o, null)],
    [412, (o: { arrayBuffer?: unknown } | null) => assert.equal(o?.arrayBuffer, undefined)],
  ] as const) {
    const s = store(() => new Response(null, { status }));
    try {
      check((await new S3Bucket(env).get('a', { onlyIf: { etagMatches: 'e1' } })) as never);
      assert.equal(s.seen[0].headers.get('If-Match'), '"e1"');
    } finally {
      s.done();
    }
  }
  const s = store(() => new Response(null, { status: 403 }));
  try {
    await assert.rejects(new S3Bucket(env).get('a'), /403/);
  } finally {
    s.done();
  }
});

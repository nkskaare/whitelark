// The file of "Download my data": read back by the format's own rules, with Node's checksum.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { zip } from '../src/data/zip';

test('files come out of a zip as they went in', async () => {
  const files = [
    { name: 'account.json', data: '{"a":"å"}' },
    { name: 'photos/é.jpg', data: 'x'.repeat(5000) },
    { name: 'empty', data: '' },
  ];
  const made = await zip(files.map((f) => ({ ...f, data: new Blob([f.data]) })));
  const b = Buffer.from(await made.arrayBuffer());
  const end = b.length - 22;
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  assert.equal(b.readUInt16LE(end + 10), files.length);
  let at = b.readUInt32LE(end + 16);
  assert.equal(at + b.readUInt32LE(end + 12), end);
  for (const f of files) {
    assert.equal(b.readUInt32LE(at), 0x02014b50);
    const [crc, size, length, start] = [16, 24, 28, 42].map((o) =>
      o === 28 ? b.readUInt16LE(at + o) : b.readUInt32LE(at + o),
    );
    assert.equal(b.toString('utf8', at + 46, at + 46 + length!), f.name);
    assert.equal(b.readUInt32LE(start!), 0x04034b50);
    assert.equal(b.readUInt32LE(start! + 14), crc);
    const from = start! + 30 + b.readUInt16LE(start! + 26);
    const data = b.subarray(from, from + size!);
    assert.equal(data.toString(), f.data);
    assert.equal(crc32(data), crc);
    at += 46 + length!;
  }
});

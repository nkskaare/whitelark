// A zip file with its files as they are, not packed: pictures don't get smaller. For "Download my data".

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
const crcOf = (b: Uint8Array) => {
  let c = ~0;
  for (const v of b) c = CRC[(c ^ v) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
};

/** The fields of one of the format's headers, each two or four bytes long. */
function header(fields: [bytes: 2 | 4, value: number][]) {
  const b = new DataView(new ArrayBuffer(fields.reduce((n, [bytes]) => n + bytes, 0)));
  let at = 0;
  for (const [bytes, value] of fields) {
    if (bytes === 2) b.setUint16(at, value, true);
    else b.setUint32(at, value, true);
    at += bytes;
  }
  return new Uint8Array(b.buffer);
}

/** Up to 65 000 files and 4 GB together, which the format's first version holds: an account has far less. */
export async function zip(files: { name: string; data: Blob }[], made = new Date()): Promise<Blob> {
  const time = (made.getHours() << 11) | (made.getMinutes() << 5) | (made.getSeconds() >> 1),
    day = ((made.getFullYear() - 1980) << 9) | ((made.getMonth() + 1) << 5) | made.getDate();
  const parts: BlobPart[] = [],
    list: BlobPart[] = [];
  let at = 0,
    listed = 0;
  for (const { name, data } of files) {
    const title = new TextEncoder().encode(name),
      crc = crcOf(new Uint8Array(await data.arrayBuffer()));
    // Version 2.0, names in UTF-8, stored; then the same in the list at the end.
    const about: [2 | 4, number][] = [
      [2, 20],
      [2, 0x800],
      [2, 0],
      [2, time],
      [2, day],
      [4, crc],
      [4, data.size],
      [4, data.size],
      [2, title.length],
      [2, 0],
    ];
    const first = header([[4, 0x04034b50], ...about]);
    parts.push(first, title, data);
    list.push(header([[4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), title);
    listed += 46 + title.length;
    at += first.length + title.length + data.size;
  }
  const end = header([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, files.length],
    [2, files.length],
    [4, listed],
    [4, at],
    [2, 0],
  ]);
  return new Blob([...parts, ...list, end], { type: 'application/zip' });
}

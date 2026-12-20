// Generates .claude-plugin/icon.png (512x512) without dependencies: a rounded square with a road "lane".
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const S = 512;
const bg = [17, 24, 39];
const lane = [250, 204, 21];
const road = [55, 65, 81];
const px = Buffer.alloc(S * (S * 4 + 1));

function inRounded(x, y, r) {
  const cx = Math.min(Math.max(x, r), S - 1 - r);
  const cy = Math.min(Math.max(y, r), S - 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

for (let y = 0; y < S; y++) {
  px[y * (S * 4 + 1)] = 0;
  for (let x = 0; x < S; x++) {
    const i = y * (S * 4 + 1) + 1 + x * 4;
    let c = bg;
    let a = inRounded(x, y, 96) ? 255 : 0;
    // Road narrowing toward the top (perspective).
    const t = y / S;
    const half = 60 + 150 * t;
    if (Math.abs(x - S / 2) < half && y > 80) c = road;
    // Dashed centre line.
    const w = 6 + 14 * t;
    if (Math.abs(x - S / 2) < w && y > 100 && Math.floor((y - 100) / 48) % 2 === 0) c = lane;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
    px[i + 3] = a;
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(px, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(new URL('../.claude-plugin/icon.png', import.meta.url), png);
console.log(`icon.png written, ${png.length} bytes`);

/* A ZIP written straight to the response, one file at a time, so a year of
   receipts never has to fit in memory. The files are stored as they are:
   PDFs are already compressed. */
'use strict';

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

/* `files` yields { name, content: Buffer }. Ends early if the browser goes away. */
async function sendZip(res, filename, files) {
  res.set({ 'Content-Type': 'application/zip', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${filename}"` });
  const index = [], d = new Date(Date.now() + 5.5 * 3600e3);
  const time = d.getUTCHours() << 11 | d.getUTCMinutes() << 5 | d.getUTCSeconds() >> 1, day = d.getUTCFullYear() - 1980 << 9 | d.getUTCMonth() + 1 << 5 | d.getUTCDate();
  let at = 0, gone = false;
  res.on('close', () => { gone = true; });
  const write = async b => {
    at += b.length;
    if (!res.write(b) && !gone) await new Promise(r => { const go = () => { res.off('drain', go); res.off('close', go); r(); }; res.on('drain', go); res.on('close', go); });
  };
  for await (const f of files) {
    if (gone) return;
    const name = Buffer.from(f.name, 'utf8'), same = Buffer.alloc(26);     // the part both headers share
    same.writeUInt16LE(20, 0); same.writeUInt16LE(0x0800, 2); same.writeUInt16LE(0, 4); same.writeUInt16LE(time, 6); same.writeUInt16LE(day, 8);
    same.writeUInt32LE(crc32(f.content), 10); same.writeUInt32LE(f.content.length, 14); same.writeUInt32LE(f.content.length, 18); same.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    index.push(Buffer.concat([Buffer.from('504b01021400', 'hex'), same, tail, name]));
    await write(Buffer.concat([Buffer.from('504b0304', 'hex'), same, name, f.content]));
  }
  if (gone) return;
  const start = at, list = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(index.length, 8); end.writeUInt16LE(index.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(start, 16);
  await write(list); res.end(end);
}
module.exports = { sendZip };

// The face finder, on drawings: no real faces are kept here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import { facesIn } from "../lib/face-net.ts";
import { printOf, SIDE, straighten } from "../lib/face-print.ts";

const file = readFileSync(new URL("../public/faces/yunet.bin", import.meta.url));
const weights = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const eye = (x) => `<ellipse cx="${x}" cy="-6" rx="13" ry="7" fill="#fff"/><circle cx="${x}" cy="-6" r="6" fill="#2a1a12"/><path d="M${x - 16} -20 Q${x} -29 ${x + 16} -20" stroke="#2a1a12" stroke-width="5" fill="none"/>`;
const head = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-95 260 Q-95 90 0 90 Q95 90 95 260Z" fill="#48718a"/><rect x="-22" y="50" width="44" height="50" fill="#b87f5d"/><ellipse rx="56" ry="72" cy="4" fill="#d9a27f"/><path d="M-62 0 Q-66 -84 0 -84 Q66 -84 62 0 Q48 -44 0 -44 Q-48 -44 -62 0Z" fill="#1f1a17"/>${eye(-23)}${eye(23)}<path d="M-3 0 L-9 24 Q0 31 9 24" stroke="#a86f50" stroke-width="4" fill="none"/><path d="M-22 42 Q0 56 22 42 Q0 48 -22 42Z" fill="#a5433c" stroke="#a5433c" stroke-width="4"/></g>`;
const look = async (w, h, inside) => facesIn(weights, await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#e8c98a"/>${inside}</svg>`)).ensureAlpha().raw().toBuffer(), w, h);
const near = (f, x, y, size) => Math.abs(f.x - x) < size * 0.3 && Math.abs(f.y - y) < size * 0.4;

test("finds a face, where it is", async () => {
  const found = await look(480, 640, head(300, 230, 1.3));
  assert.equal(found.length, 1);
  assert.ok(near(found[0], 300, 230, 160), JSON.stringify(found));
});
test("finds each face once, in a picture of an odd size", async () => {
  const found = (await look(631, 417, head(170, 150, 0.9) + head(450, 170, 0.9))).sort((a, b) => a.x - b.x);
  assert.equal(found.length, 2);
  assert.ok(near(found[0], 170, 150, 112) && near(found[1], 450, 170, 112), JSON.stringify(found));
});
test("finds none where there are none", async () => {
  assert.deepEqual(await look(320, 320, `<rect x="90" y="80" width="140" height="170" rx="20" fill="#8a8f94"/><text x="160" y="150" font-size="26" text-anchor="middle">1878</text>`), []);
});
test("the file is whole", () => assert.equal(weights.length, 53104));
test("the eyes, nose and mouth are where they were drawn", async () => {
  const [{ points: [left, right, nose, , mouth] }] = await look(480, 640, head(300, 230, 1.3)), at = (p, x, y) => assert.ok(Math.hypot(p.x - x, p.y - y) < 22, JSON.stringify([p, x, y]));
  at(left, 270, 222); at(right, 330, 222); at(nose, 300, 262); at(mouth, 322, 288);
});
test("straightens a face that leans", () => {
  const to = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]], c = Math.cos(0.4) * 3, s = Math.sin(0.4) * 3;
  const { a, b, e, f } = straighten(to.map(([x, y]) => ({ x: c * x - s * y + 50, y: s * x + c * y - 20 }))), x = c * 60 - s * 70 + 50, y = s * 60 + c * 70 - 20;
  assert.ok(Math.abs(a * x - b * y + e - 60) < 0.01 && Math.abs(b * x + a * y + f - 70) < 0.01);
});
test("the quick way and the plain way agree, and the numbers are as long as each other", () => {
  const m = readFileSync(new URL("../public/faces/sface.bin", import.meta.url)), model = m.buffer.slice(m.byteOffset, m.byteOffset + m.length);
  const rgba = Uint8Array.from({ length: SIDE * SIDE * 4 }, (_, i) => 128 + 90 * Math.sin(i / 97) * Math.cos(i / 4211)), quick = printOf(model, rgba), plain = printOf(model, rgba, null);
  assert.ok(Math.abs(quick.reduce((n, v) => n + v * v, 0) - 1) < 1e-4);
  assert.ok(quick.reduce((n, v, i) => n + v * plain[i], 0) > 0.99999);
});

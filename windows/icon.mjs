// Render the set itself into the small, multi-resolution Windows icon.
import {writeFileSync} from "node:fs";
const sizes = [16, 24, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;

function color(cx, cy) {
  let x = 0, y = 0, n = 0;
  while (x * x + y * y < 256 && n < 96) {
    [x, y] = [x*x - y*y + cx, 2*x*y + cy];
    n++;
  }
  if (n === 96) return [3, 10, 23];
  const q = n + 1 - Math.log2(Math.log(Math.hypot(x, y)));
  const g = 1 - Math.exp(-.115 * (q - 1) ** 2);
  const t = Math.exp(-.14 * (q - 9) ** 2);
  return [9 + g * (30 + t*216), 22 + g * (200 - t*58), 45 + g * (190 - t*148)];
}

function icon(s, index) {
  const data = Buffer.alloc(40 + s * s * 4 + s * Math.ceil(s / 32) * 4);
  data.writeUInt32LE(40, 0);
  data.writeUInt32LE(s, 4);
  data.writeUInt32LE(s*2, 8);
  data.writeUInt16LE(1, 12);
  data.writeUInt16LE(32, 14);
  const entry = 6 + 16 * index;
  header[entry] = header[entry+1] = s % 256;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(data.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += data.length;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = 40 + (y*s + x)*4;
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) {
      const u = (x + (j + .5)/4)/s - .5, v = (y + (k + .5)/4)/s - .5;
      if (Math.max(0, Math.abs(u)-.27)**2 + Math.max(0, Math.abs(v)-.27)**2 > .23**2) continue;
      const c = color(u * 2.92 - .72, v * 2.92);
      r += c[0]; g += c[1]; b += c[2]; a++;
    }
    if (a) {
      data[i] = b/a; data[i+1] = g/a; data[i+2] = r/a;
      data[i+3] = Math.round(255*a/16);
    }
  }
  return data;
}
writeFileSync(".build/mandelbrot.ico", Buffer.concat([header, ...sizes.map(icon)]));

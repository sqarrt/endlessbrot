"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {choose, refine, Zoom, wordAt} = require("../src/orbit");

// Independent direct z <- z^2 + c. There is no skipping, perturbation,
// inverse iteration or low-precision conversion before the final comparison.
function direct(center, depth, iterations, px, py) {
  const {bits} = center;
  const unit = 1n << (bits - depth - 11n);
  const cx = center.x + BigInt(px) * unit, cy = center.y + BigInt(py) * unit;
  let x = 0n, y = 0n;
  for (let i = 0n; i < iterations; i++) {
    const tx = ((x * x - y * y) >> bits) + cx;
    y = ((2n * x * y) >> bits) + cy;
    x = tx;
  }
  const value = v => Number(v >> (bits - 60n)) / 2 ** 60;
  return [value(x), value(y)];
}

function estimate(zoom, px, py) {
  const {ax, ay, bx, by, tx, ty, stream} = zoom;
  const [x, y] = stream.queue[stream.head];
  const u = px / 2048, v = py / 2048;
  const u2 = u * u - v * v, v2 = 2 * u * v;
  const u3 = u2 * u - v2 * v, v3 = u2 * v + v2 * u;
  return [x + ax * u - ay * v + bx * u2 - by * v2 + tx * u3 - ty * v3,
          y + ax * v + ay * u + bx * v2 + by * u2 + tx * v3 + ty * u3];
}

test("seeded routes have distinct destinations and valid reference orbits", () => {
  const seen = new Set();
  // Seed 1213 includes a long block whose last sample needs extra lookahead.
  for (const seed of [...Array(100).keys(), 1213]) {
    const route = choose(seed);
    const z = new Zoom(route);
    const [cx, cy] = z.stream.center;
    seen.add([cx, cy].join());
    const pairs = z.stream.origin;
    for (let i = 1; i < pairs.length; i++) {
      const [x, y] = pairs[i - 1], [a, b] = pairs[i];
      assert.ok(Math.hypot(x*x - y*y + cx - a, 2*x*y + cy - b) < 1e-12);
    }
    assert.deepEqual(choose(seed).center, route.center);
  }
  assert.equal(seen.size, 101);
});

for (const [seed, deepest] of [[1, 352], [101, 1120], [24, 4096]]) {
  test("reference and adjacent pixels match direct iteration up to 2^" + deepest, t => {
    const route = choose(seed), z = new Zoom(route);
    const precise = refine(route, deepest + 96);
    let worst = 0;
    for (const exponent of [0, 9, 15, 20, 32, 50, 64, 97, 128, 222, deepest]) {
      while (z.depth < BigInt(exponent)) z.double();
      const pixel = Math.hypot(z.ax, z.ay) / 2048;
      const points = [[0, 0], [1, 0], [0, 1], [-1307, 402], [4022, -2173]];
      for (const [px, py] of points) {
        const [u, v] = direct(precise, z.depth, z.skipped, px, py);
        const [x, y] = estimate(z, px, py);
        const error = Math.hypot(x - u, y - v) / pixel;
        assert.ok(error < 0.01, '2^' + exponent + ', error ' + error + ' pixels');
        worst = Math.max(error, worst);
      }
    }
    t.diagnostic('Largest error in pixels: ' + worst.toExponential(3));
  });
}

test("moving reference at a million doublings uses a bounded buffer", () => {
  const z = new Zoom(choose(11));
  for (let i = 0; i < 1_000_000; i++) z.double();
  const rows = new Float32Array(4 * (z.stream.tail + 1));
  z.stream.rows(rows);
  assert.equal(z.depth, 1_000_000n);
  assert.ok(z.stream.queue.length < 1100);
  assert.ok(rows.every(Number.isFinite));
  assert.ok(Math.hypot(z.ax, z.ay) >= 2 ** -14);
  assert.ok(Math.hypot(z.ax, z.ay) < 2 ** -11);
  const r = z.stream.route;
  const next = new Set([0n, 64n, 256n, 1024n].map(n => wordAt(r, 1n << n)));
  assert.ok(next.size > 1);
});

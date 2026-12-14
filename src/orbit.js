// A target is a fixed infinite itinerary. Only a short segment of its orbit
// has to be decoded to draw a given frame.
function createOrbit() {
  "use strict";

  function mix(x) {
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return (x ^ (x >>> 16)) >>> 0;
  }

  function generator(seed) {
    let counter = seed >>> 0;
    return () => mix(counter = (counter + 0x9e3779b9) >>> 0) / 4294967296;
  }

  function blockHash(seed, index) {
    // Hash all limbs, including those above 2^32, of the block number.
    let hash = seed ^ 0x3c6ef372;
    do {
      hash = mix(hash ^ Number(index & 0xffffffffn));
      index >>= 32n;
    } while (index);
    return hash;
  }

  function wordAt(route, index) {
    if (route.plan) return route.plan.at(index);
    return route.words[blockHash(route.seed, index) % route.words.length];
  }

  // Select an escaping parameter close to a filament with a sufficiently
  // expanding prefix. It is an initial guess only, not the zoom destination.
  function candidate(random) {
    const cx = random() * 2.28 - 1.8;
    const cy = (0.008 + random() * 1.108) * (random() < 0.5 ? -1 : 1);
    let x = 0, y = 0, dx = 0, dy = 0, guess;
    for (let i = 1; i <= 105; i++) {
      const tx = 2 * (x * dx - y * dy) + 1;
      dy = 2 * (x * dy + y * dx);
      dx = tx;
      const nx = x * x - y * y + cx;
      y = 2 * x * y + cy;
      x = nx;
      const norm = x * x + y * y;
      if (norm > 4) return guess && i >= guess.prefix + 7 ? guess : null;
      if (!guess) {
        if (norm < 0.0009 || i > 57) return null;
        const deriv = dx * dx + dy * dy;
        if (deriv > 4096 ** 2 && norm > 0.29 && norm < 2.65) {
          guess = { cx, cy, prefix: i, rx: x, ry: y, radius: 0.12,
                    tolerance: 0.48 / Math.sqrt(deriv), words: [] };
        }
      }
    }
    return null;
  }

  // Two square roots. Pick the one with positive dot product with (ax, ay).
  // This encodes a continuous inverse branch even across the negative real axis.
  function inverse(x, y, ax, ay) {
    const h = Math.sqrt(x * x + y * y);
    const a = Math.sqrt(0.5 * (h + Math.abs(x)));
    const b = y / (2 * a);
    let u = x >= 0 ? a : b, v = x >= 0 ? b : a;
    if (u * ax + v * ay < 0) { u = -u; v = -v; }
    return [u, v];
  }

  // Construct a contracting return map on the disk around R. Propagate an
  // enclosure for every square root, including uncertainty in the parameter.
  function makeWord(route, random, guide = null) {
    const {cx, cy, rx, ry, radius, tolerance} = route;
    let x = rx, y = ry, r = radius, contraction = 1;
    const points = [];
    for (let i = 0; i < (guide ? guide.steps : 50); i++) {
      const u = x - cx, v = y - cy;
      const d = Math.sqrt(u * u + v * v);
      const inside = d - r - tolerance;
      if (inside < (guide ? .0001 : .0064)) return null;
      const low = Math.sqrt(inside);
      r = (r + tolerance) / (Math.sqrt(d) + low);
      contraction /= 2 * low;
      const direction = guide && guide.pull(i);
      if (direction) {
        [x, y] = inverse(u, v, direction[0], direction[1]);
      } else {
        [x, y] = inverse(u, v, cx, cy);
        // Favour branches near the intricate part of the Julia set.
        if (random() < 0.36) { x = -x; y = -y; }
      }
      points.push([x, y]);
      if (i >= (guide ? guide.minimum : 16) && contraction < 0.00012 &&
          Math.hypot(x - rx, y - ry) + r < radius * 0.9) {
        return {points: points.reverse(), bits: -Math.log2(contraction)};
      }
    }
    return null;
  }

  function wordsFrom(route, index, bits) {
    const result = [];
    while (bits > 0) {
      const word = wordAt(route, index++);
      result.push(word);
      bits -= word.bits;
    }
    return result;
  }

  // Work backwards, so that the effect of the unknown tail shrinks rather
  // than the rounding error growing as in forward iteration of z^2 + c.
  function backward(route, cx, cy, index, output) {
    // When emitting a whole block, even its last point needs a full guard
    // interval of future branches. For Newton, only the first point is used.
    const words = wordsFrom(route, index, 80 + (output ? wordAt(route, index).bits : 0));
    let x = route.rx, y = route.ry, dx = 0, dy = 0;
    for (let k = words.length - 1; k >= 0; k--) {
      const path = words[k].points;
      for (let j = path.length - 1; j >= 0; j--) {
        [x, y] = inverse(x - cx, y - cy, path[j][0], path[j][1]);
        if (output) {
          if (k === 0) output[j] = [x, y];
        } else {
          const factor = 0.5 / (x * x + y * y);
          const ndx = ((dx - 1) * x + dy * y) * factor;
          dy = (dy * x - (dx - 1) * y) * factor;
          dx = ndx;
        }
      }
    }
    return [x, y, dx, dy];
  }

  // Match the critical orbit of the sought parameter to its prescribed tail.
  function solve(route) {
    let cx = route.cx, cy = route.cy;
    for (let pass = 0; pass < 12; pass++) {
      let x = 0, y = 0, dx = 0, dy = 0;
      for (let n = 0; n < route.prefix; n++) {
        const tx = 2 * (x * dx - y * dy) + 1;
        dy = 2 * (x * dy + y * dx);
        dx = tx;
        const nx = x * x - y * y + cx;
        y = 2 * x * y + cy;
        x = nx;
      }
      const [wx, wy, ux, uy] = backward(route, cx, cy, 0n);
      dx -= ux; dy -= uy;
      x -= wx; y -= wy;
      const d = dx * dx + dy * dy;
      cx -= (x * dx + y * dy) / d;
      cy -= (y * dx - x * dy) / d;
      if (!(Math.hypot(cx - route.cx, cy - route.cy) < route.tolerance)) return null;
      if (x * x + y * y < (route.landmark ? 1e-18 + d * 1e-29 : 1e-18) &&
          d > (route.landmark ? 16 : 1e5)) return [cx, cy];
    }
    return null;
  }

  function choose(seed) {
    const random = generator(seed);
    for (let i = 0; i < 200000; i++) {
      const route = candidate(random);
      if (!route) continue;
      route.seed = seed >>> 0;
      for (let j = 0; j < 1400 && route.words.length < 24; j++) {
        const word = makeWord(route, random);
        if (word) route.words.push(word);
        if (j === 160 && route.words.length === 0) break;
      }
      if (route.words.length < 10) continue;
      const center = solve(route);
      if (center) return {...route, center};
    }
    throw new Error("Не удалось выбрать границу");
  }

  // Fixed-point arithmetic for the critical prefix, or for reconstructing
  // either coordinate to any requested precision without a decimal string.
  function fixed(bits) {
    const shift = BigInt(bits);
    const one = 1n << shift;
    const guard = shift - 60n;
    const from = n => BigInt(Math.round(n * 2 ** 60)) << guard;
    const to = n => Number(n >> guard) / 2 ** 60;
    const mul = (a, b) => (a * b) >> shift;
    const div = (a, b) => (a << shift) / b;
    function sqrt(n) {
      // Square roots here are bounded away from 0 by makeWord().
      let a = from(Math.sqrt(to(n)));
      for (let i = 48; i < bits + 3; i *= 2) a = (a + div(n, a)) >> 1n;
      return a;
    }
    return {shift, one, from, to, mul, div, sqrt};
  }

  function preciseTail(route, fp, cx, cy) {
    const {one, mul, div, sqrt, to} = fp;
    const words = wordsFrom(route, 0n, Number(fp.shift) + 12);
    let x = fp.from(route.rx), y = fp.from(route.ry), dx = 0n, dy = 0n;
    for (let k = words.length - 1; k >= 0; k--) {
      const path = words[k].points;
      for (let j = path.length - 1; j >= 0; j--) {
        const u = x - cx, v = y - cy;
        const norm = sqrt(mul(u, u) + mul(v, v));
        const a = sqrt((norm + (u < 0n ? -u : u)) >> 1n);
        const b = div(v, 2n * a);
        x = u >= 0n ? a : b;
        y = u >= 0n ? b : a;
        if (to(x) * path[j][0] + to(y) * path[j][1] < 0) { x = -x; y = -y; }
        const tx = div(mul(dx - one, x) + mul(dy, y), 2n * norm);
        dy = div(mul(dy, x) - mul(dx - one, y), 2n * norm);
        dx = tx;
      }
    }
    return [x, y, dx, dy];
  }

  function forward(fp, cx, cy, length, output) {
    const {one, mul, to} = fp;
    let x = 0n, y = 0n, dx = 0n, dy = 0n;
    for (let i = 0; i < length; i++) {
      if (output) output.push([to(x), to(y)]);
      const tx = 2n * (mul(x, dx) - mul(y, dy)) + one;
      dy = 2n * (mul(x, dy) + mul(y, dx));
      dx = tx;
      const nx = mul(x, x) - mul(y, y) + cx;
      y = 2n * mul(x, y) + cy;
      x = nx;
    }
    return [x, y, dx, dy];
  }

  // Each Newton pass roughly doubles the correct bits of the parameter.
  // Extra guard bits cover growth of the prefix and fixed-point roundoff.
  function refine(route, bits = 112) {
    const want = Math.max(96, bits + 64);
    let fp = fixed(96);
    let cx = fp.from(route.center[0]), cy = fp.from(route.center[1]);
    let remaining = 6;
    for (let prec = 96; ; prec = Math.min(want, 2 * prec - 48)) {
      const extra = BigInt(prec) - fp.shift;
      cx <<= extra; cy <<= extra;
      fp = fixed(prec);
      const {mul, div} = fp;
      const [x, y, dx, dy] = forward(fp, cx, cy, route.prefix);
      const [wx, wy, ux, uy] = preciseTail(route, fp, cx, cy);
      const a = dx - ux, b = dy - uy;
      const den = mul(a, a) + mul(b, b);
      const sx = div(mul(x - wx, a) + mul(y - wy, b), den);
      const sy = div(mul(y - wy, a) - mul(x - wx, b), den);
      cx -= sx; cy -= sy;
      if (prec >= want && (sx < 0n ? -sx : sx) + (sy < 0n ? -sy : sy) < (1n << 48n)) break;
      if (prec >= want && --remaining === 0) throw new Error("Цель не сошлась");
    }
    const prefix = [];
    forward(fp, cx, cy, route.prefix, prefix);
    return {x: cx, y: cy, bits: fp.shift, prefix, center: [fp.to(cx), fp.to(cy)]};
  }

  // Keep the start of the orbit (for rebasing) and a moving window. There is
  // no array indexed by the total number of iterations or zoom exponent.
  class Stream {
    constructor(route, tail) {
      this.route = route;
      const solution = refine(route);
      this.center = solution.center;
      this.queue = solution.prefix;
      this.head = 0;
      this.block = 0n;
      this.tail = tail;
      this.fill();
      this.origin = this.queue.slice(0, tail + 1);
    }

    fill() {
      if (this.forward) return;
      if (this.landing) {
        const end = this.landing.point;
        const length = this.head + this.tail + 1;
        while (this.queue.length < length) this.queue.push(end);
        return;
      }
      const [x, y] = this.center;
      while (this.queue.length <= this.tail + this.head) {
        const segment = [];
        backward(this.route, x, y, this.block++, segment);
        this.queue.push(...segment);
      }
    }

    // A shared chart has no recorded critical orbit. Rebuild the auxiliary
    // row from zero. Beyond radius 32 every still-visible sample (|z|<=16)
    // rebases before reading another entry, so no unbounded values are needed.
    rebuildOrigin() {
      const [cx,cy]=this.center;
      let x=0,y=0;
      this.origin=[];
      for(let i=0;i<=this.tail;i++) {
        this.origin.push([x,y]);
        if(x*x+y*y>1024) continue;
        const nx=x*x-y*y+cx;
        y=2*x*y+cy; x=nx;
      }
    }

    // Replace the reference *inside the same local chart*. The second row
    // still starts with the critical orbit at 0, even on a very deep turn.
    steer(center, points, sign, skipped) {
      const [cx,cy] = center;
      const n = skipped > BigInt(this.tail) ? this.tail + 1 : Number(skipped);
      if (!this.local && n <= this.tail) {
        let [x,y] = points[0];
        for (let j=n-1; j>0; j--) {
          [x,y] = inverse(x-cx, y-cy, ...this.origin[j]);
          this.origin[j] = [x,y];
        }
      }
      this.center = center;
      this.landing = {point:points[points.length-1], sign, remaining:points.length-1};
      this.forward = false;
      this.queue = points;
      this.head = 0;
      this.fill();
      if (this.local) this.rebuildOrigin();
      else for (let j=n; j<=this.tail; j++) this.origin[j] = this.queue[j-n];
      this.revision = (this.revision || 0) + 1;
    }

    next() {
      if (this.landing && this.landing.remaining) this.landing.remaining--;
      const pair = this.queue[this.head++];
      if (this.head >= 512) {
        this.queue = this.queue.slice(this.head);
        this.head = 0;
      }
      if (this.head === this.queue.length) this.fill();
      return pair;
    }

    rows(array) {
      this.fill();
      for (let i = 0, j = 0; i <= this.tail; i++, j += 2) {
        const [x, y] = this.queue[this.head + i];
        const [a, b] = this.origin[i];
        array[j] = x; array[j + 1] = y;
        const k = j + (this.tail + 1) * 2;
        array[k] = a; array[k + 1] = b;
      }
    }
  }

  // The pixel is C + u*2^-depth. Expand its orbit difference as
  // A*u + B*u^2 + T*u^3 and advance only while the whole view is very small.
  // Each doubling rescales these coefficients instead of computing 2^depth.
  class Zoom {
    constructor(route, tail = 512) {
      this.stream = new Stream(route, tail);
      this.depth = 0n;
      this.skipped = 0n;
      this.dc = 1;
      this.ax = this.ay = this.bx = this.by = this.tx = this.ty = 0;
      this.advance();
    }

    advance() {
      let {ax, ay, bx, by, tx, ty} = this;
      while (ax * ax + ay * ay < 2 ** -28) {
        const [x, y] = this.stream.next();
        const nt = 2 * (x * tx - y * ty + ax * bx - ay * by);
        ty = 2 * (x * ty + y * tx + ax * by + ay * bx);
        tx = nt;
        const nb = 2 * (x * bx - y * by) + ax * ax - ay * ay;
        by = 2 * (x * by + y * bx + ax * ay);
        bx = nb;
        const na = 2 * (x * ax - y * ay) + this.dc;
        ay = 2 * (x * ay + y * ax);
        ax = na;
        this.skipped++;
      }
      this.ax = ax; this.ay = ay;
      this.bx = bx; this.by = by;
      this.tx = tx; this.ty = ty;
    }

    double() {
      this.depth++;
      this.ax *= 0.5; this.ay *= 0.5;
      this.bx *= 0.25; this.by *= 0.25;
      this.tx *= 0.125; this.ty *= 0.125;
      // Only the additive +dc term of the *remaining* recurrence is tiny.
      // The accumulated displacement A, B, T is always in local units.
      if (this.dc) this.dc = this.depth > 96n ? 0 : this.dc * 0.5;
      this.advance();
    }
  }

  return {choose, wordAt, wordsFrom, backward, refine, Zoom,
          generator, blockHash, candidate, makeWord, solve, inverse, Stream};
}
const MandelOrbit = createOrbit();
if (typeof module !== "undefined") module.exports = MandelOrbit;

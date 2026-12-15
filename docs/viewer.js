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

;
// Analytic targets for the first part of the flight. The chosen point is
// subsequently matched to an infinite expanding orbit, not to an interior.
const Landmarks = ((orbit) => {
  "use strict";
  const TAU = Math.PI * 2;

  // Solve z_p(c)=0 for a nucleus or z_q(c)+z_{q-1}(c)=0 for a point
  // landing on a repelling fixed point. Track both parameter and orbit
  // derivatives. Stop early if Newton wanders off the sampled region.
  function root(cx, cy, n, spiral) {
    for (let step = 0; step < 22; step++) {
      let x = 0, y = 0, dx = 0, dy = 0, lx = 1, ly = 0;
      let px, py, vx, vy;
      for (let j = 0; j < n; j++) {
        if (x*x + y*y > 64) return;
        if (j) {
          const t = 2 * (x*lx - y*ly);
          ly = 2 * (x*ly + y*lx);
          lx = t;
        }
        px = x; py = y; vx = dx; vy = dy;
        dx = 2 * (px*vx - py*vy) + 1;
        dy = 2 * (px*vy + py*vx);
        x = px*px - py*py + cx;
        y = 2 * px*py + cy;
      }
      const u = spiral ? x + px : x, v = spiral ? y + py : y;
      const a = spiral ? dx + vx : dx, b = spiral ? dy + vy : dy;
      const den = a*a + b*b;
      if (!(den > 1e-14)) return;
      const shiftX = (a*u + b*v)/den, shiftY = (a*v - b*u)/den;
      if (shiftX*shiftX + shiftY*shiftY > .09) return;
      if (u*u + v*v < 1e-20 && shiftX*shiftX + shiftY*shiftY < 1e-28) {
        return {cx, cy, x, y, dx, dy, lx, ly};
      }
      cx -= shiftX;
      cy -= shiftY;
    }
  }

  function spiralTarget(guess, random, kind) {
    const n = Math.min(guess.prefix, 7 + Math.floor(random() * (kind === "spiral" ? 48 : 25)));
    const result = root(guess.cx, guess.cy, n, true);
    if (!result) return;
    const {cx, cy, x, y, dx, dy} = result;
    const expansion = 2 * Math.hypot(x, y);
    const derivative = Math.hypot(dx, dy);
    if (expansion < (kind === "spiral" ? 1.035 : 1.105) || expansion > 1.83 || derivative < 25 ||
        derivative > 1e7 || Math.abs(cy) < .02) return;
    // At a fixed point the local map multiplies by 2z. Its argument tells
    // how much the pattern turns, its modulus how fast it grows.
    const turns = Math.abs(Math.atan2(y, x)) / TAU;
    let arms = 2, gap = Infinity;
    for (let k = 2; k <= 10; k++) {
      const e = Math.abs(k * turns - Math.round(k * turns));
      if (e < gap) { gap = e; arms = k; }
    }
    const twist = TAU * gap / (arms * Math.log2(expansion));
    if (kind === "crown" && (arms < 3 || twist > .12)) return;
    if (kind === "spiral" && (twist < .80 || expansion > 1.20 || turns < .13)) return;
    const radius = Math.min(.09, .3 * (expansion - 1));
    return {
      cx, cy, prefix:n, rx:x, ry:y, radius,
      tolerance:1.55 * radius / derivative, words:[],
      landmark:{kind, arms, twist, expansion}
    };
  }

  // Confirm that an inward probe converges to the miniature's attracting
  // cycle. A long escape time alone can also mean a dense filament.
  function attracts(cx,cy,period) {
    let x=0,y=0;
    for(let k=0;k<512;k++) {
      const a=x,b=y;
      let multiplier=1;
      for(let j=0;j<period;j++) {
        multiplier*=4*(x*x+y*y);
        const t=x*x-y*y+cx;
        y=2*x*y+cy; x=t;
        if(x*x+y*y>4) return false;
      }
      if(Math.hypot(x-a,y-b)<1e-10 && multiplier<.99) return true;
    }
    return false;
  }

  function islandTarget(guess, random, rim=false) {
    const period = 5 + Math.floor(random() * 18);
    const result = root(guess.cx, guess.cy, period, false);
    if (!result) return;
    const {cx, cy, dx, dy, lx, ly} = result;
    // First return z -> L*z^2 + D*(c-c0) near a nucleus. The complex
    // inverse of L*D estimates both the scale and the orientation of a copy.
    const a = dx*lx - dy*ly, b = dx*ly + dy*lx;
    const size = 1 / Math.hypot(a, b);
    if (!(size < .024 && size > 1e-6) || Math.hypot(lx, ly) < 6) return;
    const sx = a*size*size, sy = -b*size*size;
    for (let attempt = 0; attempt < (rim ? 48 : 16); attempt++) {
      let u,v,inside;
      if (rim) {
        // In the local quadratic model, |lambda|=1 traces the cardioid.
        const t=TAU*random(), r=1.015+.045*random();
        u=.5*r*Math.cos(t)-.25*r*r*Math.cos(2*t);
        v=.5*r*Math.sin(t)-.25*r*r*Math.sin(2*t);
        const a=.445*Math.cos(t)-.25*.89**2*Math.cos(2*t);
        const b=.445*Math.sin(t)-.25*.89**2*Math.sin(2*t);
        inside=[cx+sx*a-sy*b,cy+sx*b+sy*a];
      } else {
        u=random()*1.85-1.45; v=random()*2.15-1.075;
      }
      const px = cx + sx*u - sy*v, py = cy + sx*v + sy*u;
      let x = 0, y = 0, ox = 0, oy = 0;
      let near = null;
      for (let j = 1; j <= (rim ? 720 : 180); j++) {
        const tx = x*x - y*y + px;
        const ux = 2*(x*ox - y*oy) + 1;
        oy = 2*(x*oy + y*ox);
        ox = ux;
        y = 2*x*y + py;
        x = tx;
        const d2 = x*x + y*y;
        if (d2 > 4) {
          if (near && j >= near.prefix + 5 && (!rim || attracts(...inside,period))) return near;
          break;
        }
        if (near || j < 3 * period || d2 < .33 || d2 > 2.6) continue;
        const mag = Math.hypot(ox, oy);
        if (mag * size < (rim ? 256 : 12) || mag > 2e9) continue;
        near = {
          cx:px, cy:py, prefix:j, rx:x, ry:y, radius:.105, tolerance:.39/mag, words:[],
          landmark:{kind:rim?"rim":"island", period, x:cx, y:cy, size, inside}
        };
      }
    }
  }

  function aim(seed, kind) {
    const random = orbit.generator(seed);
    for (let tries = 0; tries < 60000; tries++) {
      const guess = orbit.candidate(random);
      if (!guess) continue;
      let target;
      if (kind === "island" || kind === "rim") target = islandTarget(guess, random, kind==="rim");
      else if (kind === "lace") target = {...guess, landmark:{kind}};
      else target = spiralTarget(guess, random, kind);
      if (target) { target.seed = seed; return target; }
    }
  }

  // Make several types of inverse excursions. Some follow a rotating
  // repeller for a few turns, others pass near a fold of the critical orbit.
  function branches(target, seed, count) {
    const random = orbit.generator(seed ^ 0x517cc1b7);
    const {cx, cy, landmark} = target;
    const spiral = !!landmark.expansion;
    const end = [target.rx, target.ry];
    const u = 1 - 4*cx, v = -4*cy;
    const a = Math.sqrt((Math.hypot(u,v) + u) * .5);
    const pole = [(1-a)*.5, -v/(4*a || 1)];
    const path = [];
    let x = 0, y = 0;
    for (let i=0; i<Math.min(20, target.prefix); i++) {
      const temp = x*x - y*y + cx;
      y = 2*x*y + cy; x = temp;
      path.push([x, y]);
    }
    for (let i = 0; i < 80 * count && target.words.length < count; i++) {
      const mode = Math.floor(random()*4);
      const free = 6 + Math.floor(random()*18);
      const stay = mode === 0 ? 0 : mode === 1 ? path.length :
        5 + Math.floor(random() * 19);
      const close = free + stay + Math.floor(12*random());
      const guide = {
        minimum:Math.max(15, free + stay),
        steps:spiral ? close + (landmark.kind === "spiral" ? 160 : 48) : 64,
        pull(j) {
          if (spiral && j >= close) return end;
          if (j >= free && j < free + stay) {
            return mode === 1 ? path[free + stay - j - 1] : pole;
          }
        }
      };
      const word = orbit.makeWord(target, random, guide);
      if (word) target.words.push(word);
      if (i === 240 && !target.words.length) break;
    }
    return target.words.length;
  }

  return {aim, branches, root, attracts};
})(typeof module === "undefined" ? MandelOrbit : require("./orbit"));
if (typeof module !== "undefined") module.exports = Landmarks;

;
// Search seeds only. Regenerate with tools/scan.cjs and tools/catalog.cjs.
const Catalog = {
  spiral: [781, 775, 990, 5, 217, 749, 321, 768, 836, 338, 67, 474, 242, 725, 375, 529, 247, 228, 42, 519, 539, 297, 243, 452, 417, 715, 680, 855, 940, 869, 709, 176, 828, 737, 332, 707, 1023, 289, 60, 656, 640, 212, 470, 379, 408, 770, 27, 912, 827, 813, 336, 283, 769, 23, 761, 416, 14, 875, 43, 1004, 75, 89, 847, 108, 788, 160, 309, 696, 1015, 320, 651, 995, 365, 44, 592, 754, 535, 891, 549, 593, 817, 81, 834, 560, 837, 82, 288, 633, 168, 610, 258, 37, 502, 346, 726, 1013],
  crown: [337, 309, 269, 605, 150, 940, 289, 20, 683, 251, 590, 393, 568, 841, 343, 477, 164, 403, 781, 390, 1009, 3, 44, 520, 955, 982, 72, 392, 572, 277, 356, 380, 351, 362, 921, 702, 962, 518, 704, 735, 450, 182, 763, 119, 886, 791, 772, 859, 589, 788, 733, 957, 341, 256, 800, 12, 872, 544, 89, 848, 51, 726, 745, 931, 59, 613, 533, 550, 948, 252, 1012, 976, 799, 862, 603, 132, 476, 713, 719, 409, 91, 1, 857, 546, 691, 71, 354, 226, 41, 105, 717, 1000, 286, 183, 927, 410],
  island: [680, 645, 556, 593, 261, 657, 250, 490, 127, 162, 368, 499, 141, 104, 774, 822, 1003, 858, 165, 281, 762, 459, 197, 766, 649, 248, 813, 757, 945, 69, 715, 936, 761, 252, 870, 74, 465, 724, 147, 651, 103, 167, 200, 639, 170, 125, 417, 867, 821, 885, 688, 705, 251, 982, 707, 52, 407, 574, 31, 508, 302, 662, 555, 37, 7, 136, 223, 142, 512, 754, 212, 899, 940, 695, 985, 447, 258, 1016, 981, 331, 45, 790, 995, 468, 327, 841, 257, 731, 696, 5, 85, 550, 480, 563, 799, 826],
  lace: [284, 413, 792, 394, 535, 606, 409, 121, 4, 638, 686, 984, 148, 158, 630, 659, 959, 40, 1003, 1001, 808, 431, 28, 435, 960, 673, 965, 342, 734, 983, 298, 146, 247, 786, 410, 406, 801, 884, 588, 257, 651, 149, 88, 108, 13, 430, 220, 858, 451, 679, 573, 349, 294, 333, 385, 414, 629, 919, 351, 918, 306, 85, 0, 700, 313, 553, 145, 276, 719, 581, 597, 784, 577, 976, 43, 423, 372, 612, 490, 310, 945, 237, 318, 201, 368, 555, 964, 670, 454, 188, 596, 428, 727, 461, 751, 957],
  rim: [10, 11, 20, 22, 23, 24, 31, 32, 40, 43, 45, 49, 52, 55, 57, 62, 65, 73, 75, 87, 89, 90, 97, 100, 106, 112, 127, 128, 130, 137, 138, 144, 149, 159, 160, 161, 162, 164, 176, 179, 182, 187, 197, 204, 207, 211, 218, 235, 239, 251, 254, 258, 262, 268, 270, 275, 280, 308, 309, 311, 313, 318, 322, 323, 327, 328, 329, 334, 337, 359, 367, 381, 384, 386, 397, 398, 402, 405, 408, 410, 411, 413, 424, 433, 434, 439, 445, 446, 453, 455, 457, 465, 467, 468, 473, 479]
};
if (typeof module !== "undefined") module.exports = Catalog;

;
// Rank the geometry, independently of colour and GPU speed.
const Director = ((orbit, sights) => {
  "use strict";
  const N = 24, rings = 5, harmonics = 9;
  const cos = [], sin = [];
  for (let k = 0; k < harmonics; k++) {
    for (let j = 0; j < N; j++) {
      cos.push(Math.cos(2*Math.PI*k*j/N));
      sin.push(Math.sin(2*Math.PI*k*j/N));
    }
  }
  const cap = x => Math.max(0, Math.min(1, x));
  const fit = (x, mean, width) => Math.exp(-(((x-mean)/width)**2));
  const average = (frames, key) => frames.reduce((s, f) => s + f[key], 0) / frames.length;

  // A tiny polar image of distances to the boundary. The orbit and its
  // derivative start at the common prefix. Near a deep target dc is negligible.
  function probe(cx, cy, zx, zy, ax, ay, dc = 0, limit = 100) {
    const row = new Float64Array(N);
    const prev = new Float64Array(2*harmonics);
    const energy = new Float64Array(harmonics);
    const coherence = new Float64Array(2*harmonics);
    let total = 0, variance = 0, tooFine = 0, flat = 0, occupied = 0;
    for (let r = 0; r < rings; r++) {
      const radius = 1.25 * 2 ** ((r + 1 - rings) * .63);
      let sum = 0, sum2 = 0;
      for (let j = 0; j < N; j++) {
        const u = radius*cos[N+j], v = radius*sin[N+j];
        let x = zx + ax*u - ay*v, y = zy + ax*v + ay*u;
        const px = cx + dc*u, py = cy + dc*v;
        let dx = ax, dy = ay;
        let d = x*x + y*y;
        for (let i=0; i<limit && d<256; i++) {
          const tx = x*x - y*y + px;
          const td = 2*(x*dx - y*dy) + dc;
          dy = 2*(x*dy + y*dx);
          dx = td;
          y = 2*x*y + py;
          x = tx;
          d = x*x + y*y;
        }
        const dist = d >= 256 ? .5*Math.log(d)*Math.sqrt(d/(dx*dx + dy*dy)) : 0;
        if (dist < .001) tooFine++;
        if (dist < .085) occupied++;
        const value = 1 / (1 + 12*dist);
        row[j] = value;
        sum += value;
        sum2 += value*value;
      }
      total += sum;
      const spread = Math.max(0, sum2 - sum*sum/N);
      variance += spread;
      if (spread < .24) flat++;
      // Angular Fourier components measure spokes. Consistent phase drift
      // between concentric rings is evidence of a spiral.
      for (let k = 1; k < harmonics; k++) {
        let re = 0, im = 0;
        for (let j=0; j<N; j++) {
          re += row[j]*cos[k*N+j];
          im += row[j]*sin[k*N+j];
        }
        energy[k] += re*re + im*im;
        coherence[2*k] += prev[2*k]*re + prev[2*k+1]*im;
        coherence[2*k+1] += prev[2*k]*im - prev[2*k+1]*re;
        prev[2*k] = re;
        prev[2*k+1] = im;
      }
    }
    const norm = 2 / (N * Math.max(.001, variance));
    let arms = 2, symmetry = 0, twist = 0;
    for (let k=2; k<harmonics; k++) {
      const re = coherence[2*k], im = coherence[2*k+1];
      const signal = (.4*energy[k] + .75*Math.hypot(re, im)) * norm;
      if (signal > symmetry) { symmetry = signal; arms = k; }
      twist = Math.max(twist, Math.abs(im) * norm);
    }
    const density = occupied/(N*rings), black = tooFine/(N*rings);
    const contrast = Math.sqrt(variance/(N*rings));
    const oneSided = energy[1]*norm;
    const balance = fit(density, .53, .34);
    const clear = cap((.63 - black)*2.6) * cap(contrast*4.8);
    const score = clear*(.49*balance + .28*(1-oneSided) + .23*cap(3*symmetry))
                - .08*flat - .50*cap((black-.25)*2);
    return {score, density, contrast, black, symmetry, twist, arms, oneSided};
  }

  // A future block can be previewed in the dynamical plane without knowing
  // the far-away decimal digits of the zoom centre or the screen orientation.
  function describe(route, word) {
    const frames = [];
    let bits = 0, next = .1;
    for (const [x, y] of word.points) {
      if (bits >= next && bits < word.bits - 3) {
        frames.push(probe(route.cx, route.cy, x, y, .036, 0));
        next = bits + 3;
      }
      bits += Math.log2(2 * Math.hypot(x, y));
    }
    if (!frames.length) frames.push(probe(route.cx, route.cy, route.rx, route.ry, .036, 0));
    const low = Math.min(...frames.map(f => f.score));
    const high = Math.max(...frames.map(f => f.symmetry));
    const twist = Math.max(...frames.map(f => f.twist));
    const coverage = average(frames, "density");
    const kinds = new Set(frames.filter(f => f.symmetry > .17).map(f => f.arms));
    const quality = .82*average(frames, "score") + .18*low + .03*kinds.size;
    return {word, quality, coverage, high, twist, dark:average(frames,"black"),
            lead:frames[0], end:frames[frames.length-1]};
  }

  function novelty(a, b) {
    return cap(1.7*Math.abs(a.density-b.density) + .85*Math.abs(a.symmetry-b.symmetry)
      + .42*Math.abs(a.oneSided-b.oneSided) + .17*(a.arms !== b.arms));
  }

  // Plan a group of six successive excursions. Fixed endpoints make each
  // group independently reproducible, including when seeking or refining C.
  // A look-ahead cache never changes a choice that has already been used.
  function planner(seed, candidates) {
    const cache = new Map();
    const bridge = index => candidates[orbit.blockHash(seed, index) % Math.ceil(candidates.length*.55)];
    function group(index) {
      const random = orbit.generator(orbit.blockHash(seed ^ 0x9e3779b9, index));
      const picks = [bridge(index)];
      const after = bridge(index+1n);
      while (picks.length < 6) {
        const prev = picks[picks.length-1];
        const focus = Math.floor(random()*4);
        let best, highest = -Infinity;
        for (const c of candidates) {
          if (c === after || picks.includes(c)) continue;
          const change = novelty(prev.end, c.lead);
          const interest = [c.twist*2, c.high, c.coverage, 1-c.coverage][focus];
          const range = Math.abs(prev.coverage - c.coverage) + Math.abs(prev.dark - c.dark);
          const score = c.quality + .22*change + .24*interest + .26*range + .35*random();
          if (score > highest) { highest = score; best = c; }
        }
        picks.push(best);
      }
      if (cache.size >= 6) cache.delete(cache.keys().next().value);
      cache.set(index, picks);
      return picks;
    }
    return {
      at(index) {
        const key = index/6n;
        return (cache.get(key) || group(key))[Number(index%6n)].word;
      }
    };
  }

  function prepare(route, anchor) {
    if (sights.branches(route, anchor, 48) < 14) return;
    const choices = route.words.map(word => describe(route, word));
    choices.sort((a,b) => b.quality - a.quality);
    return choices.slice(0, Math.ceil(choices.length*.76));
  }

  function configure(route, choices, seed) {
    route.seed = seed;
    route.plan = planner(seed, choices);
    route.center = orbit.solve(route);
    return !!route.center;
  }

  function plan(route, anchor, seed = anchor) {
    const choices = prepare(route, anchor);
    route.anchor = anchor;
    return !!choices && configure(route, choices, seed);
  }

  // Survey the actual parameter plane using the same normalized prefix as the GPU.
  function survey(route, depths) {
    const z = new orbit.Zoom(route);
    const [cx, cy] = z.stream.center;
    const views = [];
    for (const d of depths) {
      while (z.depth < d) z.double();
      const [x,y] = z.stream.queue[z.stream.head];
      views.push(probe(cx,cy,x,y,z.ax,z.ay,z.dc,260));
    }
    return views;
  }

  // The catalogue supplies promising neighbourhoods. Each visit uses new
  // inverse branches selected by the session seed, including the first one.
  // Score three versions of the same approach before committing to a centre.
  const preview = [6, 8, 11, 14, 17, 21, 26, 32, 39, 48, 57, 69, 84, 102];
  function audition(base, anchor, seed) {
    const choices = prepare(base, anchor);
    if (!choices) return;
    let best, highest = -Infinity;
    for (let i = 0n; i < 3n; i++) {
      const route = {...base, anchor};
      if (!configure(route, choices, orbit.blockHash(seed, i))) continue;
      const m = route.landmark;
      if (m.size && Math.hypot(m.x-route.center[0],m.y-route.center[1]) > 1.35*m.size) continue;
      const frames = survey(route, preview);
      let total = 0;
      for (let j = 0; j < frames.length; j++) {
        const f = frames[j];
        total += f.score + (j ? .4*novelty(f, frames[j-1]) : 0);
        if (m.kind === "spiral") total += .4*cap(5*f.twist);
        if (m.kind === "crown" && f.arms >= 3) total += .4*cap(3*f.symmetry);
      }
      if (total > highest) { highest = total; best = route; }
    }
    return best;
  }

  function pick(seed, mode = "auto", history = []) {
    const catalog = typeof module === "undefined" ? Catalog : require("./catalog");
    const random = orbit.generator(seed);
    let kind = mode;
    if (mode === "auto") {
      const recent = history.slice(history.length < 4 ? -3 : -2);
      const next = Object.keys(catalog).filter(k => !recent.some(h => h.kind === k));
      kind = next[Math.floor(random()*next.length)];
    }
    const pool = catalog[kind].filter(id => !history.some(h => h.kind === kind && h.anchor === id));
    const past = history.slice(-6);
    for (let i = 0; i < 12 && pool.length; i++) {
      const j = Math.floor(pool.length * random()**1.3);
      const anchor = pool.splice(j, 1)[0];
      const base = sights.aim(anchor, kind);
      if (!base) continue;
      if (i < 5 && past.some(h => Math.hypot(h.center[0] - base.cx,
              Math.abs(h.center[1]) - Math.abs(base.cy)) < .032)) continue;
      const route = audition(base, anchor, seed);
      if (route) return route;
    }
    throw new Error("Не удалось найти интересную точку на границе");
  }

  return {plan, pick, survey, probe, novelty};
})(typeof module === "undefined" ? MandelOrbit : require("./orbit"),
   typeof module === "undefined" ? Landmarks : require("./landmarks"));
if (typeof module !== "undefined") module.exports = Director;

;
// Live camera. A screen coordinate u is measured in units of 2^-depth.
// A change of course translates the entire local polynomial, including
// derivatives. It never has to add a sub-pixel delta to a global double.
function createPilot(orbit) {
  "use strict";
  const {inverse, generator, blockHash} = orbit;
  const clamp = x => Math.min(1,Math.max(0,x));

  const renderTail=1024;
  const turnLength=40;
  // Screen-space motion keeps the selected point in view across 2^40.
  function panWeight(t,legacy=false) {
    const v=clamp(t/(legacy ? 4 : turnLength));
    const k=1-v*v*(3-2*v);
    return legacy ? (1+1.6*t)*Math.exp((Math.LN2-1.6)*t)*k : k;
  }

  function duration(arrival,stay,legacy=false,initial=false) {
    if (legacy) return stay ? 10 : Math.max(initial ? 18 : 16,arrival+3);
    return stay ? turnLength : Math.max(turnLength,arrival+3);
  }

  // The coordinate of a selected grid cell is all that a bookmark needs
  // for a turn. Reconstruction doesn't depend on re-ranking the other cells.
  function gridOrigin(random) {
    return [.8*(random()-.5)-15,.8*(random()-.5)-11];
  }

  function chart(z) {
    const [x,y] = z.stream.queue[z.stream.head];
    const [cx,cy] = z.stream.center;
    const {ax,ay,bx,by,tx,ty,dc} = z;
    const repeating=z.stream.landing?.remaining===0;
    return {x,y,cx,cy,ax,ay,bx,by,tx,ty,dc,repeating};
  }

  // Translate z(u)=z0 + Au + Bu² + Tu³ and its Taylor coefficients.
  function shift(q,u,v) {
    const r=u*u-v*v, s=2*u*v;
    const bx=q.bx+q.tx*u-q.ty*v, by=q.by+q.tx*v+q.ty*u;
    return {
      x:q.x+q.ax*u-q.ay*v+bx*r-by*s, y:q.y+q.ax*v+q.ay*u+bx*s+by*r,
      cx:q.cx+q.dc*u, cy:q.cy+q.dc*v,
      ax:q.ax+2*(q.bx*u-q.by*v)+3*(q.tx*r-q.ty*s),
      ay:q.ay+2*(q.bx*v+q.by*u)+3*(q.tx*s+q.ty*r),
      bx:3*bx-2*q.bx, by:3*by-2*q.by, tx:q.tx, ty:q.ty, dc:q.dc
    };
  }

  // An uncoloured distance sample in screen units. A finite iteration
  // budget intentionally treats unresolved detail as dense foreground.
  function distance(q,u,v,limit) {
    const r=u*u-v*v, s=2*u*v;
    const bx=q.bx+q.tx*u-q.ty*v, by=q.by+q.tx*v+q.ty*u;
    let x=q.x+q.ax*u-q.ay*v+bx*r-by*s, y=q.y+q.ax*v+q.ay*u+bx*s+by*r;
    let dx=q.ax+2*(q.bx*u-q.by*v)+3*(q.tx*r-q.ty*s);
    let dy=q.ay+2*(q.bx*v+q.by*u)+3*(q.tx*s+q.ty*r);
    const cx=q.cx+q.dc*u, cy=q.cy+q.dc*v;
    for (let i=0; i<limit; i++) {
      const d=x*x+y*y;
      if (d>=256) return .5*Math.log(d)*Math.sqrt(d/(dx*dx+dy*dy));
      const nx=x*x-y*y+cx, nd=2*(x*dx-y*dy)+q.dc;
      dy=2*(x*dy+y*dx); dx=nd;
      y=2*x*y+cy; x=nx;
    }
    return 0;
  }

  // Enclose a whole square in a disk of radius r. Write the orbit as
  // z + D*w + E for |w|<=1. Squaring gives the next remainder bound
  // 2|z||E| + (|D|+|E|)^2. Only skip tiles bounded for the full horizon.
  const maskSize=128;
  function bounded(p,r) {
    let {x,y,cx,cy}=p;
    let dx=r*p.ax,dy=r*p.ay;
    let err=r*r*(Math.hypot(p.bx,p.by)+r*Math.hypot(p.tx,p.ty));
    for (let i=0;i<renderTail;i++) {
      const m=Math.sqrt(x*x+y*y), radius=Math.sqrt(dx*dx+dy*dy)+err;
      if (!(m+radius<2.1)) return false;
      err=2*m*err+radius*radius+1e-14;
      const nx=x*x-y*y+cx, nd=2*(x*dx-y*dy)+r*p.dc;
      dy=2*(x*dy+y*dx); dx=nd;
      y=2*x*y+cy; x=nx;
    }
    return true;
  }

  function interiorMask(q) {
    // A sparse survey can only disable the shortcut, never classify a tile.
    let hits=0;
    for (let y=-4;y<=4;y++) for (let x=-4;x<=4;x++) {
      if (distance(q,x*.4,y*.3,renderTail)===0) hits++;
    }
    if (hits<2) return null;
    const mask=new Uint8Array(maskSize*maskSize);
    const step=5/maskSize;
    for (let j=0;j<maskSize;j++) for (let i=0;i<maskSize;i++) {
      const p=shift(q,(i+.5)*step-2.5,(j+.5)*step-2.5);
      if (bounded(p,.71*step)) mask[i+j*maskSize]=255;
    }
    return mask;
  }

  // Pick well-spaced regions that contain detail at more than one scale.
  // This is a geometric scan of the current view, independent of palette.
  function regions(q,random) {
    const nx=31, ny=23, step=.081, grid=new Float32Array(nx*ny);
    const [ox,oy]=gridOrigin(random);
    for (let j=0; j<ny; j++) for (let i=0; i<nx; i++) {
      const d=distance(q,(i+ox)*step,(j+oy)*step,340);
      grid[i+j*nx]=1/(1+18*d);
    }
    const sites=[];
    for (let j=2; j<ny-2; j++) for (let i=2; i<nx-2; i++) {
      const k=i+j*nx, u=(i+ox)*step, v=(j+oy)*step;
      const radius=Math.hypot(u,v);
      if (radius>1.0 || grid[k]<.36) continue;
      let sum=0, sum2=0, fine=0, difference=0;
      for (let l=k-2*nx; l<=k+2*nx; l+=nx) for (let h=l-2; h<=l+2; h++) {
        const value=grid[h];
        sum+=value; sum2+=value*value;
        if (value>.98) fine++;
        if (h>l-2) difference+=Math.abs(value-grid[h-1]);
        if (l>k-2*nx) difference+=Math.abs(value-grid[h-nx]);
      }
      const spread=Math.sqrt(Math.max(0,sum2/25-(sum/25)**2));
      const merit=spread + .02*difference + .10*grid[k] - .012*fine
        - .12*radius + .13*random();
      sites.push({u,v,merit,cell:k});
    }
    sites.sort((a,b)=>b.merit-a.merit);
    const out=[];
    for (const p of sites) {
      if (out.some(a => (p.u-a.u)**2+(p.v-a.v)**2 < .026)) continue;
      out.push(p);
      if (out.length===22) break;
    }
    // Include the area already approached, even when the scout is sparse.
    out.push({u:0,v:0,cell:1});
    return out;
  }

  // A parameter whose critical orbit lands on a repelling fixed point can
  // serve as a stable reference. The camera can leave it on the next turn.
  function pole(cx,cy,sign) {
    const [a,b]=inverse(1-4*cx,-4*cy,sign,0);
    return [.5*(1+a),.5*b];
  }

  // Follow the orbit of a promising pixel until neighbouring samples have
  // separated. The recorded directions specify a local inverse branch.
  function trace(q,u,v,reach) {
    let {x,y,cx,cy,ax,ay,dc}=shift(q,u,v);
    const path=[];
    for (let i=0; i<432; i++) {
      const d=x*x+y*y, mag=ax*ax+ay*ay;
      if (mag>=reach*reach || d>4) return mag>6 && i>0 ? path : null;
      if (d<1e-12) return null;
      path.push([x,y]);
      const nx=x*x-y*y+cx, na=2*(x*ax-y*ay)+dc;
      ay=2*(x*ay+y*ax); ax=na;
      y=2*x*y+cy; x=nx;
    }
    return null;
  }

  function pull(cx,cy,sign,path,points) {
    let [x,y]=pole(cx,cy,sign);
    if (!(4*(x*x+y*y)>1.08)) return null;
    const a=1-2*x, b=-2*y, m=a*a+b*b;
    let dx=a/m, dy=-b/m;
    if (points) points[path.length]=[x,y];
    for (let j=path.length-1; j>=0; j--) {
      [x,y]=inverse(x-cx,y-cy,path[j][0],path[j][1]);
      const norm=x*x+y*y;
      if (!(norm>1e-10)) return null;
      const f=.5/norm;
      const nx=((dx-1)*x+dy*y)*f;
      dy=(dy*x-(dx-1)*y)*f; dx=nx;
      if (points) points[j]=[x,y];
    }
    return {x,y,dx,dy};
  }

  // Newton iteration in the *local* coordinate; even at depth 1,000,000
  // the derivative used in the solve is of ordinary floating-point size.
  function target(q,u,v,path,sign,manual=false) {
    const u0=u, v0=v;
    for (let pass=0; pass<10; pass++) {
      const p=shift(q,u,v);
      const w=pull(p.cx,p.cy,sign,path);
      if (!w) return;
      const a=p.ax-q.dc*w.dx, b=p.ay-q.dc*w.dy;
      const den=a*a+b*b;
      if (den<1e-18) return;
      const x=w.x-p.x, y=w.y-p.y;
      const du=(a*x+b*y)/den, dv=(a*y-b*x)/den;
      if (du*du+dv*dv<1e-20 && x*x+y*y<1e-22) {
        const points=[];
        pull(p.cx,p.cy,sign,path,points);
        p.x=w.x; p.y=w.y;
        return {p,u,v,points,sign};
      }
      u+=du; v+=dv;
      if (!((u-u0)**2+(v-v0)**2<.24 && (manual || u*u+v*v<1.1))) break;
    }
  }

  // Inspect a neighbourhood using a low-resolution distance field. Reward
  // structure in several directions, contrast and balanced negative space.
  // No named motif, colour or target order is part of the score.
  function inspect(q,scale,fine=false,legacy=false) {
    const w=fine ? 33 : 15, h=fine ? 21 : 9;
    const dx=3.458/(w-1), dy=1.976/(h-1);
    const values=new Float32Array(w*h), sectors=new Float32Array(9);
    let unresolved=0,ink=0,thread=0,open=0;
    let sum=0, sum2=0, dark=0, xx=0, yy=0, xy=0, edge=0, bends=0;
    for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
      const d=distance(q,(i-(w-1)/2)*dx*scale,(j-(h-1)/2)*dy*scale,legacy ? 360 : renderTail)/scale;
      if (!d) unresolved++;
      else if (d<.0003) ink++;
      else if (d<.01) thread++;
      else open++;
      const a=1/(1+12*d), k=i+w*j;
      values[k]=a;
      sectors[Math.floor(3*i/w)+3*Math.floor(3*j/h)]+=a;
      sum+=a; sum2+=a*a;
      if (d<.0018) dark++;
    }
    for (let j=1; j<h-1; j++) for (let i=1; i<w-1; i++) {
      const k=i+w*j;
      const x=values[k-1]-values[k+1], y=values[k-w]-values[k+w];
      xx+=x*x; yy+=y*y; xy+=x*y;
      const mag=Math.hypot(x,y);
      edge+=mag;
      const lap=4*values[k]-values[k-1]-values[k+1]-values[k+w]-values[k-w];
      bends+=Math.min(mag,Math.abs(lap));
    }
    const mean=sum/(w*h), contrast=Math.sqrt(Math.max(0,sum2/(w*h)-mean*mean));
    const variety=1-Math.hypot(xx-yy,2*xy)/(xx+yy+.00001);
    const balance=1-clamp(Math.abs(mean-.47)*2);
    const clarity=clamp((.59-dark/(w*h))*2.7)*clamp(contrast*4.9);
    const density=91/((w-2)*(h-2));
    const score=clarity*(.28*balance+.24*variety+.22*clamp(edge*density/43)
      +.15*clamp(bends*density/27)+.11*clamp(contrast*3.7));
    const signature=Array.from(sectors,s=>Math.round(s*255/(w*h/9)));
    signature.push(Math.round(variety*255),Math.round(255*dark/(w*h)));
    // Separate true interiors from thin filaments. A web has dense strands,
    // visible detail between them and gaps wide enough to read at this scale.
    const n=w*h;
    const web=legacy ? 0 : clamp((.32-unresolved/n)*6)*clamp(ink/n*5.5)*
      clamp(thread/n*3.6)*clamp(open/n*8)*clamp((dark/n-.2)*5);
    return {score:Math.max(score,web*(.74+.14*variety+.12*clamp(bends*density/8))),signature,web};
  }

  function difference(a,b) {
    let d=0;
    for (let i=0; i<a.length; i++) d+=Math.abs(a[i]-b[i]);
    return clamp(d/(a.length*60));
  }

  // The target is reached when the common orbit prefix has consumed every
  // branch up to the selected repelling point. Follow the same derivative
  // recurrence as Zoom.advance. After d doublings its values are 2^-d
  // times the values here. An attractive intermediate frame cannot unlock
  // the camera before it has actually reached the end of the branch.
  function arrivalTime(p,points) {
    let {ax,ay,dc}=p, maximum=0;
    for (let j=0; j<points.length-1; j++) {
      maximum=Math.max(maximum,ax*ax+ay*ay);
      const [x,y]=points[j];
      const nx=2*(x*ax-y*ay)+dc;
      ay=2*(x*ay+y*ax); ax=nx;
    }
    return maximum===0 ? 0 : Math.max(0,15+Math.floor(.5*Math.log2(maximum)));
  }

  function preview(view,depth) {
    const {p,points}=view;
    const z=Object.assign(Object.create(orbit.Zoom.prototype),p,{depth,skipped:0n});
    z.stream={queue:points,head:0,center:[p.cx,p.cy],next() {
      const a=points[this.head];
      if (this.head+1<points.length) this.head++;
      return a;
    }};
    return z;
  }

  // Magnitudes of angular harmonics describe the geometry independently
  // of orientation. Compare several rings and several stages of a flight.
  const circle=Array.from({length:24},(_,j)=>{
    const a=2*Math.PI*j/24;
    return [Math.cos(a),Math.sin(a)];
  });
  const historySize=12;
  function describe(q) {
    const features=new Float64Array(11);
    for (const r of [.25,.56,1]) {
      const ring=circle.map(([x,y])=>1/(1+12*distance(q,r*x,r*y,360)));
      const mean=ring.reduce((a,b)=>a+b)/ring.length;
      let spread=0,rough=0;
      for (let j=0;j<ring.length;j++) {
        spread+=(ring[j]-mean)**2;
        rough+=Math.abs(ring[j]-ring[(j+1)%ring.length]);
      }
      features[0]+=mean;
      features[1]+=2*Math.sqrt(spread/ring.length);
      features[2]+=rough*2/ring.length;
      for (let h=1;h<=8;h++) {
        let x=0,y=0;
        for (let j=0;j<ring.length;j++) {
          const [a,b]=circle[j*h%ring.length];
          x+=ring[j]*a; y+=ring[j]*b;
        }
        features[2+h]+=clamp(5*Math.hypot(x,y)/ring.length);
      }
    }
    return features;
  }

  // Keep the 11-byte bookmark representation. Capture the route leading
  // to the pole as well as the final frame, including after link replay.
  function fingerprint(view,depth,hold) {
    const z=preview(view,depth);
    const sum=new Float64Array(11);
    let d=0;
    for (const fraction of [.25,.45,.65,1]) {
      const at=Math.round(hold*fraction);
      while (d<at) { z.double(); d++; }
      const features=describe(chart(z));
      for (let j=0;j<sum.length;j++) sum[j]+=features[j];
    }
    const image=Array.from(sum,x=>Math.round(255*clamp(x/12)));
    // Keep the landing branch in the low bit of the final harmonic.
    const positive=view.sign ? view.sign>0 : view.p.x>.5;
    image[10]=(image[10]&254) | Number(positive);
    return image;
  }

  // A dark neighbourhood alone can be slow to escape. Look for multiple
  // probes converging to the same attracting cycle beside escaping probes.
  // Use local coordinates throughout, including after many doublings.
  function rimPeriod(q) {
    if(!q.dc) return 0;
    const periods=new Uint8Array(65);
    let escaped=0, period=0;
    for(let i=0;i<12;i++) {
      const t=i*Math.PI/6;
      let {x,y,cx,cy}=shift(q,.065*Math.cos(t),.065*Math.sin(t));
      for(let n=0;n<2048 && x*x+y*y<4;n++) {
        const a=x*x-y*y+cx;
        y=2*x*y+cy; x=a;
      }
      if(x*x+y*y>=4) { escaped++; continue; }
      const a=x,b=y;
      let multiplier=1;
      for(let p=1;p<=64;p++) {
        multiplier*=4*(x*x+y*y);
        const u=x*x-y*y+cx;
        y=2*x*y+cy; x=u;
        if(x*x+y*y>=4) break;
        if((x-a)**2+(y-b)**2<1e-18) {
          if(p>=5 && multiplier<.99 && ++periods[p]>=2) period=p;
          break;
        }
      }
    }
    return escaped>=2 ? period : 0;
  }

  // Sample the journey and the destination separately. Accelerate the
  // chart between samples just as the real camera will, so a small feature
  // twenty or thirty doublings ahead can be evaluated at its own scale.
  function approach(view,depth,memory,legacy=false) {
    const z=preview(view,depth);
    const arrival=arrivalTime(view.p,view.points);
    const hold=duration(arrival,view.stay);
    let total=0, low=1, variation=0, previous=null, end=0, peak=0, web=0;
    let shape,change=0;
    const samples=14;
    for (let i=1,d=0; i<=samples; i++) {
      const at=Math.round(i*hold/samples);
      while (d<at) { z.double(); d++; }
      // Check whether structure survives at finer resolution across the
      // destination. No preference for any particular motif or symmetry.
      const k=view.stay ? 0 : panWeight(at);
      const q=k ? shift(chart(z),-view.u*k,-view.v*k) : chart(z);
      const coarse=inspect(q,1,false,legacy);
      const fine=i>samples-5 || coarse.web>.5 ? inspect(q,1,true,legacy) : coarse;
      const detail=Math.min(coarse.web,fine.web);
      peak=Math.max(peak,detail); web+=detail;
      const score=.4*coarse.score+.6*fine.score;
      // Angular magnitudes change little under rotation. A spiral merely
      // spinning in place should not earn the same credit as new geometry.
      if(!legacy) {
        const next=describe(q);
        if(shape) {
          let delta=0;
          for(let j=0;j<next.length;j++) delta+=Math.abs(next[j]-shape[j]);
          change+=clamp((delta-.65)/2.6);
        }
        shape=next;
      }
      const signature=fine.signature;
      total+=score;
      if (i>samples-3) end+=score;
      low=Math.min(low,score);
      if (previous) variation+=difference(previous,signature);
      previous=signature;
    }
    const signature=fingerprint(view,depth,hold);
    let repeat=0;
    for (let i=0;i<memory.length;i++) {
      const age=memory.length-1-i;
      const match=1-clamp(difference(signature,memory[i])*3);
      repeat=Math.max(repeat,match/(1+.08*age));
    }
    const merit=.42*total/samples+.12*low+.30*end/3+.21*variation/(samples-1)
      -.35*repeat-.20*clamp((hold-arrival-4)/18);
    const bonus=legacy ? 0 : .18*peak+.12*clamp(web/4)
      +.32*change/(samples-1)-.17*variation/(samples-1)
      -.16*clamp((hold-arrival-4)/6)-.09*clamp((web-7)/5);
    return {merit:merit+bonus,hold,signature,arrival};
  }

  // The original 31 x 23 grid never uses codes 713..1023. Reuse 289
  // of those codes for deeper paths from the central 17 x 17 cells.
  // This keeps old turn codes and the length of shared links unchanged.
  const extended=31*23;
  function deeper(q,u,v,path,sign,seed,depth,cell) {
    const random=generator(blockHash(seed^cell,depth));
    const extra=[];
    // Extend the inverse itinerary before returning to a fixed point.
    // Aim for an arrival close to the end of the pan, not halfway through.
    let length=15, best, error=Infinity;
    for (let pass=0;pass<5 && length>0;pass++) {
      length=Math.min(length,432-path.length,48);
      while (extra.length<length) extra.push([random()-.5,random()-.5]);
      const view=target(q,u,v,path.concat(extra.slice(0,length)),sign);
      if (!view) break;
      const delta=36-arrivalTime(view.p,view.points);
      if (Math.abs(delta)<error) { best=view; error=Math.abs(delta); }
      if (!Number.isFinite(delta) || Math.abs(delta)<=1) break;
      length+=Math.round(delta*.8);
    }
    return best;
  }

  // Follow the critical orbit for part of the inverse itinerary. Returning
  // near zero folds a branch into finer branches instead of immediately
  // winding around a fixed point. Fit the detour to the current leg.
  const branchStart=extended+17*17;
  function branching(q,u,v,path,sign) {
    const guide=[];
    let x=0,y=0;
    for(let i=path.length;i<432 && x*x+y*y<4;i++) {
      guide.push([x,y]);
      const a=x*x-y*y+q.cx;
      y=2*x*y+q.cy; x=a;
    }
    let lo=6,hi=guide.length,best,error=Infinity;
    for(let i=0;i<7 && lo<=hi;i++) {
      const n=Math.floor((lo+hi)/2);
      const view=target(q,u,v,path.concat(guide.slice(0,n)),sign);
      if(!view) { hi=n-1; continue; }
      const delta=36-arrivalTime(view.p,view.points);
      if(Math.abs(delta)<error) { best=view; error=Math.abs(delta); }
      if(error<=1) break;
      if(delta>0) lo=n+1;
      else hi=n-1;
    }
    return error<=7 ? best : null;
  }

  function replayTurn(q,seed,depth,code,legacy) {
    let view;
    if (code===0) {
      view={p:q,points:[[q.x,q.y]],stay:true};
    } else {
      const cell=code&1023;
      const [ox,oy]=gridOrigin(generator(blockHash(seed,depth)));
      const branch=cell>=branchStart;
      const long=cell>=extended && !branch;
      const grid=long ? 7+(cell-extended)%17+31*(3+Math.floor((cell-extended)/17)) : cell;
      const site=branch && regions(q,generator(blockHash(seed,depth)))[cell-branchStart];
      const u=site ? site.u : grid===1 ? 0 : (grid%31+ox)*.081;
      const v=site ? site.v : grid===1 ? 0 : (Math.floor(grid/31)+oy)*.081;
      const path=trace(q,u,v,4096);
      const sign=code&1024 ? 1 : -1;
      view=path && (branch ? branching(q,u,v,path,sign) : long ? deeper(q,u,v,path,sign,seed,depth,cell) : target(q,u,v,path,sign));
      if (!view) throw new Error("Не удалось восстановить поворот");
      view.cell=cell;
    }
    view.hold=duration(arrivalTime(view.p,view.points),view.stay,legacy);
    view.signature=fingerprint(view,depth,view.hold);
    return view;
  }

  // Penalize completed cycles of any period fitting into the history.
  // A different itinerary may still win on visual merit at the same pole.
  function cycleCost(memory,sign) {
    const branch=memory.map(image=>image[10]&1);
    branch.push(Number(sign>0));
    let cost=0;
    for (let period=1;period*2<=branch.length;period++) {
      let matched=0;
      for (let i=branch.length-1;i>=period && branch[i]===branch[i-period];i--) matched++;
      if (matched>=period) cost=Math.max(cost,.04*Math.min(5,matched));
    }
    return cost;
  }

  // Run a few small previews per animation frame. A candidate is judged by
  // the entire approach, so an intricate speck surrounded by empty space
  // doesn't win on the merit of a single image.
  function* search(q,seed,depth,memory,legacySearch=false) {
    const random=generator(blockHash(seed,depth));
    const straight=approach({p:q,points:[[q.x,q.y]],stay:true},depth,memory,legacySearch);
    const sites=regions(q,random);
    yield;
    let best=null, highest=-Infinity;
    // The remaining 22 bookmark codes identify an alternate path through
    // a reproducible site. Keep the original site order for old seed links.
    if(!legacySearch) sites.push(...sites.slice(0,10).map(({u,v},i)=>({u,v,cell:branchStart+i})));
    for (const {u,v,cell} of sites) {
      const path=trace(q,u,v,4096);
      if (!path) continue;
      const x=cell%31-7,y=Math.floor(cell/31)-3;
      const branch=cell>=branchStart;
      const long=!branch && x>=0 && x<17 && y>=0 && y<17;
      for (const sign of [-1,1]) {
        const key=long ? extended+x+17*y : cell;
        const view=long && deeper(q,u,v,path,sign,seed,depth,key);
        const candidate=branch ? branching(q,u,v,path,sign) : view || target(q,u,v,path,sign);
        if (!candidate) continue;
        const radius=Math.hypot(candidate.u,candidate.v);
        if (radius>1.02 || (q.repeating && radius<.06)) continue;
        const rating=approach(candidate,depth,memory,legacySearch);
        const familiarity=cycleCost(memory,sign);
        // Keep the journey score and the repetition penalty in control.
        const rim=legacySearch ? 0 : rimPeriod(candidate.p);
        const merit=rating.merit+(rim ? .13 : 0)-.19*radius*radius-.06*radius+.012*random()-familiarity;
        if (merit>highest) {
          highest=merit; best={...candidate,...rating,rim,cell:view ? key : cell};
        }
        yield;
      }
    }
    // An already interesting forward view wins close calls. Re-evaluate
    // later without changing the reference or starting a new pan.
    // At the fixed point, going straight only magnifies a rotating
    // self-similar motif forever. Prefer a new composition in that case.
    const repeated=q.repeating ? .31 : 0;
    if (!best || highest<straight.merit+.055-repeated) {
      return {...straight,stay:true};
    }
    return best;
  }

  // Preview a future chart by advancing a shallow copy. No mutable camera
  // data is read by the search after that: pausing or changing speed cannot
  // change which candidates it evaluates.
  function predict(z,steps) {
    const copy=Object.assign(Object.create(orbit.Zoom.prototype),z);
    const s=z.stream;
    copy.stream=Object.assign(Object.create(orbit.Stream.prototype),s,{
      queue:s.queue.slice(s.head), head:0,
      landing:s.landing && {...s.landing}
    });
    for (let i=0; i<steps; i++) copy.double();
    return chart(copy);
  }

  function initialTarget(z,route) {
    const q=chart(z), origin=z.stream.origin;
    const m=route.landmark;
    if (m?.expansion) {
      // Centre the actual rotating landmark, not a neighbouring filament.
      const direct=target(q,0,0,origin.slice(1,route.prefix),-1);
      if (direct) return direct;
    }
    // Keep an island fly-by close to its selected boundary. Elsewhere use
    // the local derivative to resolve a target inside the starting region.
    const magnification=m?.size ? (m.kind==="rim" ? 512 : 64)/m.size : 8192;
    const limit=m?.kind==="rim" ? 432 : 150;
    let ax=1,ay=0;
    for (let j=1; j<=limit; j++) {
      const [x,y]=origin[j];
      [ax,ay]=[2*(x*ax-y*ay)+1,2*(x*ay+y*ax)];
      if (Math.hypot(ax,ay)<magnification && j<limit) continue;
      const path=origin.slice(1,j+1);
      const view=target(q,0,0,path,-1) || target(q,0,0,path,1);
      if (view) return view;
    }
  }

  // A finite pixel may cover an escaping point or an interior. Search
  // outwards for the closest stable branch, never a distant substitute.
  function resolveAim(q,x,y,sign) {
    const path=trace(q,x,y,65536);
    return path && target(q,x,y,path,sign,true);
  }

  function near(q,x,y,scale) {
    let best, error=.08*scale;
    for (const r of [0,.001,.004,.012,.03,.05,.075]) {
      if (best && r*scale>2*error) break;
      const count=r ? 16 : 1;
      for (let i=0;i<count;i++) {
        const a=i*2*Math.PI/count;
        const u=Math.fround(x+r*scale*Math.cos(a));
        const v=Math.fround(y+r*scale*Math.sin(a));
        for (const sign of [-1,1]) {
          const view=resolveAim(q,u,v,sign);
          if (!view) continue;
          const d=Math.hypot(view.u-x,view.v-y);
          if (!(d<error) || arrivalTime(view.p,view.points)>200) continue;
          best={view,u,v,sign}; error=d;
        }
      }
    }
    return best;
  }

  class Camera extends orbit.Zoom {
    constructor(route,tail=renderTail,legacyLegs=0,liveStart=false) {
      super(route,tail);
      // Start with a finite preperiodic reference as well. This makes every
      // frame self contained, even if it is shared before the first turn.
      let start=initialTarget(this,route);
      if (!start) throw new Error("Не удалось построить начальную орбиту");
      // Fill the first approach with a detour if it would otherwise spend
      // many doublings on the terminal spiral. Old routes retain their start.
      let detour=false;
      if(liveStart && arrivalTime(start.p,start.points)<32) {
        const next=branching(chart(this),0,0,start.points.slice(0,-1),start.sign);
        if(next && arrivalTime(next.p,next.points)>=34 &&
           Math.hypot(next.p.cx-start.p.cx,next.p.cy-start.p.cy)<.0003) {
          start=next;
          detour=true;
        }
      }
      this.nextTurn=BigInt(duration(arrivalTime(start.p,start.points),false,legacyLegs>0,true));
      this.stream.steer([start.p.cx,start.p.cy],start.points,start.sign,this.skipped);
      this.initial=this.stream.center.slice();
      this.seed=route.seed;
      this.gained=0;
      this.memory=[];
      this.pan=null;
      this.plan=null;
      this.choice=null;
      this.tour=detour ? null : {turns:[],jumps:[],aims:[],legacyLegs};
    }

    // A shared view has a finite forward orbit which may escape. Choose
    // a nearby stable branch only once playback or a seek actually starts.
    resume(phase=this.sharedPhase) {
      if(!this.stream.forward)return true;
      if(this.aim(0,0,phase))return true;
      const q=chart(this),random=generator(this.seed);
      for(const {u,v} of regions(q,random)){
        for(const sign of [-1,1])if(this.aim(u,v,phase,sign))return true;
      }
      // At overview scales the centre can be deep inside a component.
      // Look farther out in rings without moving the displayed centre.
      for(const r of [.12,.3,.6,1,1.5,2,3,5,8]){
        for(let i=0;i<48;i++){
          const a=i*2*Math.PI/48,x=r*Math.cos(a),y=r*Math.sin(a);
          for(const sign of [-1,1])if(this.aim(x,y,phase,sign))return true;
        }
      }
      return false;
    }

    offset(fraction) {
      const factor=this.dc*2**-fraction;
      let x=(-.735-this.initial[0])*factor, y=-this.initial[1]*factor;
      if (this.pan) {
        const {start,phase=0,legacy,u,v}=this.pan;
        const t=Number(this.depth-start)+fraction-phase;
        if (t<(legacy ? 4 : turnLength)) {
          const k=panWeight(t,legacy);
          x-=u*k; y-=v*k;
        }
      }
      return [x,y];
    }

    // x,y are local chart coordinates at this integer depth. Retain the
    // old screen centre even when interrupting another fractional pan.
    aim(x,y,phase,sign=0) {
      const q=chart(this);
      const hit=sign ? {view:resolveAim(q,x,y,sign),u:x,v:y,sign}
                     : near(q,x,y,2**-phase);
      if (!hit?.view) return false;
      const {view}=hit;
      const [ox,oy]=this.offset(phase);
      const u=view.u*2**phase-ox, v=view.v*2**phase-oy;
      if (Math.hypot(u,v)>16) return false;
      const arrival=arrivalTime(view.p,view.points);
      if (!(arrival<=200)) return false;
      this.initial=[-.735,0];
      this.turn(view);
      this.pan={start:this.depth,phase,u,v};
      this.plan=this.choice=null;
      this.nextTurn=this.depth+BigInt(Math.max(Math.ceil(turnLength+phase),
        arrival+3));
      if (this.tour) {
        this.tour.aims.push({at:this.depth,u:hit.u,v:hit.v,phase,sign:hit.sign});
        if (this.tour.aims.length>16) this.tour=null;
      }
      return true;
    }

    scout(budget=1.5) {
      if (this.choice!==null) return;
      const end=performance.now()+budget;
      if (!this.plan) {
        const q=predict(this,Number(this.nextTurn-this.depth));
        this.plan=search(q,this.seed,this.nextTurn,this.memory,this.legacySearch);
      }
      do {
        const result=this.plan.next();
        if (result.done) {
          this.choice=result.value || false;
          this.plan=null;
          return;
        }
      } while (performance.now()<end);
    }

    turn(view) {
      const {u,v,p,points,sign}=view;
      this.stream.steer([p.cx,p.cy],points,sign,this.skipped);
      this.ax=p.ax; this.ay=p.ay; this.bx=p.bx; this.by=p.by;
      this.pan={start:this.depth,u,v};
    }

    double() {
      if (this.stream.forward && !this.resume()) throw Error('No nearby reference');
      const previous=this.skipped;
      super.double();
      // Keep the absolute escape horizon continuous as the common
      // prefix advances. Only this small local difference goes to WebGL.
      this.gained=Number(this.skipped-previous);
      if (this.depth<this.nextTurn) return;
      if (this.stream.landing.remaining>0) {
        this.plan=this.choice=null;
        this.nextTurn=this.depth+3n;
        return;
      }
      if (this.replay) {
        const code=this.replay.pop();
        if (code===undefined) throw new Error("В ссылке пропущен поворот");
        const legacy=this.tour.turns.length+1<this.tour.legacyLegs;
        this.choice=replayTurn(chart(this),this.seed,this.depth,code,legacy);
      } else {
        this.scout(Infinity);
      }
      if (this.tour) {
        const v=this.choice;
        this.tour.turns.push(v.stay ? 0 : v.cell+(v.sign>0 ? 1024 : 0));
        if (this.tour.turns.length>180) this.tour=null;
      }
      if (!this.choice.stay) {
        this.turn(this.choice);
        if (this.replay && this.tour.turns.length<=this.tour.legacyLegs) this.pan.legacy=true;
      }
      this.memory.push(this.choice.signature);
      if (this.memory.length>historySize) this.memory.shift();
      this.nextTurn=this.depth+BigInt(this.choice.hold);
      this.choice=null;
    }

    // A deliberate seek follows the current reference without surveying
    // the hundreds of thousands of invisible frames. Survey the arrival.
    jump(count,last) {
      if (this.stream.forward && !this.resume()) throw Error('No nearby reference');
      if (this.tour) {
        const log=this.tour;
        log.from ??= this.depth;
        if (last) {
          log.jumps.push({at:log.from,amount:this.depth+BigInt(count)-log.from});
          delete log.from;
          if (log.jumps.length>40) this.tour=null;
        }
      }
      this.choice=this.plan=null;
      const arrival=last ? Math.min(count,7) : 0;
      for (let i=0; i<count-arrival; i++) super.double();
      this.pan=null;
      this.nextTurn=this.depth+1n;
      for (let i=0; i<arrival; i++) this.double();
    }
  }

  function study({q,seed,depth,memory}) {
    const plan=search(q,seed,depth,memory);
    let result;
    do { result=plan.next(); } while (!result.done);
    return result.value;
  }

  return {maskSize,interiorMask,rimPeriod,renderTail,cycleCost,historySize,turnLength,Camera,chart,shift,distance,regions,pole,trace,target,inspect,arrivalTime,predict,study};
}
const Pilot = createPilot(typeof module === "undefined" ? MandelOrbit : require("./orbit"));
if (typeof module !== "undefined") module.exports=Pilot;

;
// Public v5 links store a local chart. Legacy routes and bookmarks remain readable.
const Position = ((orbit,pilot,sights,director) => {
  "use strict";
  const legacy="#v1.", prefix="#2";
  const kinds=["spiral","crown","island","lace"];
  const axes=[[1,0],[0,1],[-1,0],[0,-1]];
  const fields=["ax","ay","bx","by","tx","ty"];
  const oldTail=512;

  function check(valid) {
    if (!valid) throw new Error("Ссылка повреждена или устарела");
  }
  function hash(bytes) {
    let h=2166136261;
    for (const byte of bytes) h=Math.imul(h^byte,16777619);
    return h>>>0;
  }
  function direction([x,y]) {
    return Math.abs(x)>Math.abs(y) ? (x>0 ? 0 : 2) : (y>0 ? 1 : 3);
  }

  function base64(data) {
    return btoa(String.fromCharCode(...data))
      .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  }
  function parse(fragment,marker) {
    check(fragment.startsWith(marker) && fragment.length<2048);
    const code=fragment.slice(marker.length);
    check(/^[A-Za-z0-9_-]+$/.test(code));
    const raw=atob(code.replaceAll("-","+").replaceAll("_","/"));
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
  }

  // v2 uses 11 bits per turn (grid position + inverse branch). Speed
  // and palette share space with the origin descriptor. Preserve every
  // bit of the frame time, including in the middle of a camera movement.
  function encode(z,fraction,rate,theme) {
    if (z.stream.local) return share(z,fraction,rate,theme);
    const route=z.stream.route, log=z.tour;
    if (!route || !log || route.landmark?.kind==="rim" || log.from!==undefined) return snapshot(z,fraction,rate,theme);
    const data=[];
    const put16=n=>data.push(n&255,n>>>8&255);
    const variable=n=>{
      do {
        const low=n&127;
        n>>>=7;
        data.push(low+(n ? 128 : 0));
      } while (n);
    };
    const kind=kinds.indexOf(route.landmark?.kind);
    const origin=kind<0 ? 32768 : kind*1024+route.anchor;
    put16(z.seed); put16(z.seed>>>16);
    put16(origin|((4+Math.log2(rate))<<12));
    const exact=Math.round(fraction*10000);
    const format=fraction===0 ? 0 : exact/10000===fraction ? 1 : 2;
    // Old links implicitly use short legs up to the last recorded turn.
    // Carry a single boundary byte only when extending an old flight.
    const timing=log.legacyLegs===log.turns.length ? 0 : log.legacyLegs ? 64 : 32;
    data.push(theme|(format<<2)|(log.jumps.length ? 16 : 0)|timing|(log.aims.length ? 128 : 0));
    if (timing===64) data.push(log.legacyLegs);
    if (format===1) put16(exact);
    if (format===2) {
      const buffer=new ArrayBuffer(8);
      new DataView(buffer).setFloat64(0,fraction,true);
      data.push(...new Uint8Array(buffer));
    }
    // Store only each accepted probe, not the search around the cursor.
    if (log.aims.length) {
      data.push(log.aims.length);
      const record=new DataView(new ArrayBuffer(20));
      for (const {at,u,v,phase,sign} of log.aims) {
        record.setUint32(0,Number(at)*2+(sign===1 ? 1 : 0),true);
        record.setFloat32(4,u,true); record.setFloat32(8,v,true);
        record.setFloat64(12,phase,true);
        data.push(...new Uint8Array(record.buffer));
      }
    }
    let previous=0n;
    if (log.jumps.length) {
      data.push(log.jumps.length);
      for (const {at,amount} of log.jumps) {
        if (amount!==4096n && amount!==1000000n) return snapshot(z,fraction,rate,theme);
        variable(2*Number(at-previous)+(amount===1000000n ? 1 : 0));
        previous=at+amount;
      }
    }
    variable(Number(z.depth-previous));
    let bits=0,n=0;
    for (const code of log.turns) {
      bits|=code<<n; n+=11;
      while (n>=8) { data.push(bits&255); bits>>>=8; n-=8; }
    }
    if (n) data.push(bits);
    put16(hash(data));
    return prefix+base64(data);
  }

  function signature(data,turns) {
    return hash([...data.subarray(0,10),...turns.flatMap(n=>[n&255,n>>8])])&255;
  }

  function start(seed,origin,legacyLegs) {
    let route;
    if(origin&32768) route=orbit.choose(seed);
    else {
      const anchor=origin&1023;
      route=sights.aim(anchor,kinds[(origin>>10)&3]);
      check(route && director.plan(route,anchor,seed));
    }
    return new pilot.Camera(route,pilot.renderTail,legacyLegs);
  }

  function readSeed(fragment) {
    check(fragment.length===17);
    const bytes=parse(fragment,"#4"),view=new DataView(bytes.buffer);
    check(base64(bytes)===fragment.slice(2));
    const seed=view.getUint32(0,true),packed=view.getUint32(4,true);
    const origin=packed&8191,theme=(packed>>13)&3,rate=2**(((packed>>15)&7)-4);
    const fraction=view.getUint16(8,true)/64000,index=packed>>>18;
    check(theme<3 && origin<=4096 && fraction<1);
    const zoom=start(seed,origin===4096?32768:origin,0);
    // Seed-only v4 links replay the original ranking, then use the live pilot.
    zoom.legacySearch=true;
    const pair=index-1025;
    const steps=pair<0?index:Math.floor((Math.sqrt(1+4*pair)-1)/2);
    const at=pair<0?-1:(pair-steps*(steps+1))>>1;
    for(let i=0;i<=steps;i++) {
      if(i===at) zoom.jump(pair&1?1000000:4096,true);
      if(i<steps) zoom.double();
    }
    delete zoom.legacySearch;
    check(signature(bytes,zoom.tour.turns)===bytes[10]);
    return {zoom,theme,rate,fraction};
  }

  // v5 is exactly 30 bytes (40 base64url characters). The first six
  // bits spell "5". The last byte is CRC-8 over the preceding 29 bytes.
  // [depth, fractional depth, c, z, first, second, third, gain]
  const standard=[
    [10,16,31,33,19,9,0,4],
    [22,16,29,32,18,9,0,0],
    [32,14,27,31,17,9,0,0]
  ];
  const extended=[
    [10,14,26,29,17,15,7,0],
    [22,14,25,29,15,13,6,0],
    [32,14,24,28,14,12,5,0],
    [54,14,21,25,12,10,4,0]
  ];
  function checksum(bytes) {
    let crc=0;
    for(const b of bytes) {
      crc^=b;
      for(let i=0;i<8;i++) crc=((crc<<1)^(crc&128?7:0))&255;
    }
    return crc;
  }

  // Keep fine steps around zero. Reserve the outer eighth for the rare
  // larger derivatives that occur near critical returns.
  function compress(x) {
    const a=Math.abs(x);
    return a<=1 ? x*.875 : Math.sign(x)*(.875+Math.log2(a)/160);
  }
  function expand(x) {
    const a=Math.abs(x);
    return a<=.875 ? x/.875 : Math.sign(x)*2**((a-.875)*160);
  }

  function share(z,fraction,rate,theme) {
    const s=z.stream,depth=z.depth;
    const [u,v]=z.offset(fraction).map(x=>x*2**-fraction);
    // Translate the local polynomial so its origin is the visible pixel
    // at the centre, including any unfinished pan. Keep the first three
    // derivatives in local units even when dc has fallen to zero.
    const r=u*u-v*v,t=2*u*v;
    const ax=z.ax+2*(z.bx*u-z.by*v)+3*(z.tx*r-z.ty*t);
    const ay=z.ay+2*(z.bx*v+z.by*u)+3*(z.tx*t+z.ty*r);
    const bx=z.bx+3*(z.tx*u-z.ty*v),by=z.by+3*(z.tx*v+z.ty*u);
    const wide=depth>=2n**32n || (z.skipped!==1n && Math.max(Math.abs(ax),Math.abs(ay))>=2**-12) ||
      Math.max(Math.abs(bx),Math.abs(by))>1.9e-7 || Math.max(Math.abs(z.tx),Math.abs(z.ty))>2**-32;
    const size=depth<1024n?0:depth<4194304n?1:depth<2n**32n?2:3;
    const [D,F,C,Z,A,B,T,G]=wide?extended[size]:standard[size];
    let bits="";
    function put(x,n) {
      const val=BigInt(x);
      check(val>=0n && val<(1n<<BigInt(n)));
      bits+=val.toString(2).padStart(n,"0");
    }
    function fixed(x,n,scale) {
      const unit=2**(n-1);
      const i=Math.min(unit-1,Math.round(x*unit/scale));
      check(Math.abs(x)<=scale);
      put(i+unit,n);
      return i*scale/unit;
    }
    put(57,6); put(wide?3:size,2);
    if(wide) put(size,2);
    put(depth,D); put(Math.min(2**F-1,Math.round(fraction*2**F)),F);
    put(4+Math.log2(rate),3); put(theme,2); put(z.skipped%32n,5);
    if(G) put(Math.min(2**G-1,z.gained||0),G);
    const cx=fixed(s.center[0]+z.dc*u,C,2)-z.dc*u;
    const cy=fixed(s.center[1]+z.dc*v,C,2)-z.dc*v;
    let [x,y]=s.queue[s.head];
    if(z.skipped===1n) { x=cx;y=cy; }
    else if(!s.forward) {
      // Keep the same inverse branches when rounding the parameter.
      [x,y]=pilot.pole(cx,cy,s.landing.sign);
      for(let j=s.landing.remaining-1;j>=0;j--)
        [x,y]=orbit.inverse(x-cx,y-cy,...s.queue[s.head+j]);
    }
    const b=z.bx+z.tx*u-z.ty*v,c=z.by+z.tx*v+z.ty*u;
    fixed(x+z.ax*u-z.ay*v+b*r-c*t,Z,2);
    fixed(y+z.ax*v+z.ay*u+b*t+c*r,Z,2);
    for(const a of [ax,ay]){
      const value=z.skipped===1n?0:a;
      if(wide) fixed(compress(value*2**12),A,1);
      else fixed(value,A,2**-12);
    }
    for(const a of [bx,by])
      fixed(wide?compress(a*2**15):Math.asinh(a*2**27),B,wide?1:4);
    if(T) for(const a of [z.tx,z.ty]) fixed(compress(a*2**27),T,1);
    check(bits.length===232);
    const bytes=bits.match(/.{8}/g).map(x=>parseInt(x,2));
    bytes.push(checksum(bytes));
    return "#"+base64(bytes);
  }

  function readView(fragment) {
    check(fragment.length===41);
    const bytes=parse(fragment,"#");
    check(bytes.length===30 && checksum(bytes.subarray(0,29))===bytes[29]);
    const bits=Array.from(bytes,b=>b.toString(2).padStart(8,"0")).join("");
    let pos=6;
    function take(n){pos+=n;return parseInt(bits.slice(pos-n,pos),2)}
    const fixed=(n,scale)=>(take(n)/2**(n-1)-1)*scale;
    const mode=take(2),wide=mode===3;
    const [D,F,C,Z,A,B,T,G]=wide?extended[take(2)]:standard[mode];
    const depth=BigInt("0b"+bits.slice(pos,pos+D));pos+=D;
    const fraction=take(F)/2**F,rate=2**(take(3)-4),theme=take(2),phase=take(5);
    const gained=G?take(G):0,first=depth<=14n;
    check(theme<3 && (!first || phase===1));
    const center=[fixed(C,2),fixed(C,2)];
    let x=fixed(Z,2),y=fixed(Z,2);
    const dc=depth>96n?0:2**-Number(depth);
    const linear=()=>wide?expand(fixed(A,1))/2**12:fixed(A,2**-12);
    const quadratic=()=>wide?expand(fixed(B,1))/2**15:Math.sinh(fixed(B,4))/2**27;
    const cubic=()=>T?expand(fixed(T,1))/2**27:0;
    const a=linear(),b=linear(),ax=first?dc:a,ay=first?0:b;
    const bx=quadratic(),by=quadratic(),tx=cubic(),ty=cubic();
    check(Math.hypot(...center)<2.01 && Math.hypot(x,y)<2.01 && Math.hypot(ax,ay)>1e-8);
    // This finite orbit is for the paused frame only. Before advancing,
    // attach the camera to a nearby expanding reference (Camera.resume).
    const queue=[],tail=pilot.renderTail;
    for(let j=0;j<=tail;j++){
      queue.push([x,y]);
      if(x*x+y*y<=1024)[x,y]=[x*x-y*y+center[0],2*x*y+center[1]];
    }
    const stream=Object.assign(Object.create(orbit.Stream.prototype),
      {center,queue,head:0,tail,local:true,forward:true});
    stream.rebuildOrigin();
    const zoom=Object.assign(Object.create(pilot.Camera.prototype),{
      depth,skipped:first?1n:BigInt(32+phase),gained,dc,ax,ay,bx,by,tx,ty,stream,
      initial:[-.735,0],memory:[],seed:hash(bytes),tour:null,pan:null,
      choice:null,plan:null,nextTurn:depth+1n,sharedPhase:fraction
    });
    return {zoom,theme,rate,fraction};
  }

  function readFrame(fragment) {
    const bytes=parse(fragment,"#3"),data=new DataView(bytes.buffer);
    const end=bytes.length-2,seed=hash(bytes.subarray(0,end));
    check(end>=24 && end<=130 && (seed&65535)===data.getUint16(end,true));
    let pos=0;
    function uint() {
      let n=0n,shift=0n,b;
      do {
        check(pos<end && shift<70n);
        b=bytes[pos++];
        n|=BigInt(b&127)<<shift;
        shift+=7n;
      } while(b&128);
      return n;
    }
    function number(wide=false) {
      const n=wide?data.getFloat64(pos,true):data.getFloat32(pos,true);
      pos+=wide?8:4;
      check(Number.isFinite(n) && Math.abs(n)<32);
      return n;
    }
    const flags=bytes[pos++],theme=flags&3,rate=2**(((flags>>2)&7)-4);
    const sign=flags&32?1:-1,tail=flags&128?oldTail:pilot.renderTail;
    const depth=uint(),skipped=uint(),gained=Number(uint()),size=Number(uint());
    const wide=size>=512,remaining=size-(wide?512:0);
    check(theme<3 && skipped>=1n && gained<=Number(skipped) && gained<=65535 && remaining<=432);
    const fraction=(bytes[pos++]|bytes[pos++]<<8|bytes[pos++]<<16)/0x1000000;
    const center=[number(wide),number(wide)], [cx,cy]=center;
    check(Math.hypot(cx,cy)<=2.001);
    const z=Object.create(pilot.Camera.prototype);
    const dc=depth>96n?0:2**-Number(depth);
    Object.assign(z,{depth,skipped,gained,seed,dc,initial:[-.735,0],memory:[],
      tour:null,plan:null,choice:null,pan:null});
    if(skipped===1n) {
      check(depth<=14n);
      Object.assign(z,{ax:dc,ay:0,bx:0,by:0,tx:0,ty:0});
    } else {
      for(const name of fields) z[name]=compact();
      check(Math.hypot(z.ax,z.ay)>1e-8 && Math.hypot(z.ax,z.ay)<.005);
    }
    function compact() {
      if(skipped===1n) return number();
      const word=new DataView(new ArrayBuffer(4));
      word.setUint32(0,bytes[pos++]<<8|bytes[pos++]<<16|bytes[pos++]<<24,true);
      const n=word.getFloat32(0,true);
      check(Number.isFinite(n) && Math.abs(n)<32);
      return n;
    }
    if(flags&64) z.pan={start:depth,phase:fraction,u:-compact(),v:-compact()};
    check(pos+Math.ceil(remaining/8)===end);
    const point=pilot.pole(cx,cy,sign);
    check(Math.hypot(...point)>.519);
    const queue=new Array(remaining+1);
    queue[remaining]=point;
    for(let j=remaining-1;j>=0;j--) {
      const branch=bytes[pos+(j>>3)]&(1<<(j%8))?-1:1;
      const x=queue[j+1][0]-cx,y=queue[j+1][1]-cy;
      queue[j]=orbit.inverse(x,y,x>=0?branch:0,x>=0?0:branch);
      check(Math.hypot(...queue[j])>1e-10);
    }
    if(skipped===1n) check(Math.hypot(queue[0][0]-cx,queue[0][1]-cy)<1e-6);
    const stream=z.stream=Object.create(orbit.Stream.prototype);
    Object.assign(stream,{center,tail,head:0,queue,landing:{point,sign,remaining},local:true});
    stream.fill();
    stream.rebuildOrigin();
    z.nextTurn=depth+BigInt(z.pan?pilot.turnLength+1:1);
    return {zoom:z,fraction,theme,rate};
  }

  function decode(fragment) {
    if (fragment.startsWith("#5")) return readView(fragment);
    if (fragment.startsWith("#4")) return readSeed(fragment);
    if (fragment.startsWith("#3")) return readFrame(fragment);
    if (fragment.startsWith(legacy)) return restore(fragment);
    const bytes=parse(fragment,prefix), data=new DataView(bytes.buffer);
    const end=bytes.length-2;
    check(end>=8 && (hash(bytes.subarray(0,end))&65535)===data.getUint16(end,true));
    let pos=0;
    const byte=()=>{check(pos<end); return bytes[pos++];};
    const variable=()=>{
      let n=0,shift=0,b;
      do {
        check(shift<=14);
        b=byte(); n|=(b&127)<<shift; shift+=7;
      } while (b>=128);
      return n;
    };
    const seed=data.getUint32(pos,true); pos+=4;
    const origin=data.getUint16(pos,true); pos+=2;
    const rate=2**(((origin>>12)&7)-4);
    const flags=byte(), theme=flags&3, format=(flags>>2)&3;
    check(theme<3 && format<3 && (flags&96)!==96);
    const legacyLegs=flags&64 ? byte() : flags&32 ? 0 : null;
    const fraction=format===2 ? data.getFloat64(pos,true) :
      format===1 ? data.getUint16(pos,true)/10000 : 0;
    pos+=format===2 ? 8 : format===1 ? 2 : 0;
    check(fraction>=0 && fraction<1);
    const aimCount=flags&128 ? byte() : 0;
    check(aimCount<=16 && pos+20*aimCount<=end);
    const aims=Array.from({length:aimCount},()=>{
      const key=data.getUint32(pos,true);
      const u=data.getFloat32(pos+4,true),v=data.getFloat32(pos+8,true);
      const phase=data.getFloat64(pos+12,true);
      check(Math.hypot(u,v)<=32 && phase>=0 && phase<1);
      pos+=20;
      return {at:BigInt(key>>>1),u,v,phase,sign:key&1 ? 1 : -1};
    });
    const count=flags&16 ? byte() : 0;
    check(count<=40);
    const jumps=Array.from({length:count},variable);
    const last=variable();
    check(last+jumps.reduce((s,j)=>s+(j>>1),0)<65536);
    const turns=[];
    let bits=0,n=0;
    while (pos<end) {
      bits|=byte()<<n; n+=8;
      if (n>=11) { turns.push(bits&2047); bits>>>=11; n-=11; }
    }
    check(n<8 && !bits && turns.length<=180);
    check(legacyLegs===null || legacyLegs<=turns.length);
    const zoom=start(seed,origin,legacyLegs ?? turns.length);
    zoom.replay=turns.reverse();
    function advance(steps) {
      for (let i=0; i<=steps; i++) {
        if (i) zoom.double();
        while (aims.length && aims[0].at===zoom.depth) {
          const {u,v,phase,sign}=aims.shift();
          check(zoom.aim(u,v,phase,sign));
        }
      }
    }
    for (const j of jumps) {
      advance(j>>1);
      zoom.jump(j&1 ? 1000000 : 4096,true);
    }
    advance(last);
    check(!aims.length && zoom.replay.length===0);
    delete zoom.replay;
    return {zoom,fraction,rate,theme};
  }

  function snapshot(z,fraction,rate,theme) {
    const data=[], word=new DataView(new ArrayBuffer(8));
    const uint=n=>{
      do {
        const low=Number(n & 127n);
        n>>=7n;
        data.push(low+(n ? 128 : 0));
      } while (n);
    };
    const number=x=>{
      word.setFloat64(0,x,true);
      data.push(...new Uint8Array(word.buffer));
    };
    // Two bits per inverse branch give a well-conditioned sign test even
    // if the complex square root is nearly horizontal or nearly vertical.
    const pack=(path,start,count)=>{
      for (let j=0; j<count; j+=4) {
        let b=0;
        for (let i=0; i<4 && i+j<count; i++) b|=direction(path[start+i+j])<<(i*2);
        data.push(b);
      }
    };
    const s=z.stream, tail=s.tail;
    uint(z.depth); uint(z.skipped); uint(BigInt(z.seed>>>0));
    // The top two bits describe extended orbit data and the fractional
    // iteration ramp. Keep the original layout for old, shallow snapshots.
    const extended=tail>oldTail && z.skipped>BigInt(oldTail);
    data.push(theme|(extended?128:0)|(z.gained?64:0),4+Math.log2(rate),Number(z.nextTurn-z.depth));
    if (z.gained) uint(BigInt(z.gained));
    number(fraction);
    s.center.forEach(number);
    if (z.depth<=96n) z.initial.forEach(number);
    if (z.skipped!==1n) for (const key of fields) number(z[key]);
    // 0..3 retain the original four-octave movement, 4 means centred.
    const age=z.pan ? Number(z.depth-z.pan.start) : Infinity;
    if (z.pan?.legacy && age<4) {
      data.push(age); number(z.pan.u); number(z.pan.v);
    } else if (z.pan && !z.pan.legacy && age<=pilot.turnLength) {
      data.push(5+age); number(z.pan.u); number(z.pan.v); number(z.pan.phase ?? 0);
    } else data.push(4);
    const {remaining,sign}=s.landing;
    data.push(Math.min(remaining,255),sign===1 ? 1 : 0);
    if (remaining>=255) uint(BigInt(remaining));
    pack(s.queue,s.head,remaining);
    if (z.skipped>BigInt(tail)) s.origin[tail].forEach(number);
    pack(s.origin,1,Math.min(tail,Number(z.skipped))-1);
    data.push(z.memory.length);
    for (const image of z.memory) data.push(...image);
    const checksum=hash(data);
    for (let i=0; i<4; i++) data.push((checksum>>>(i*8))&255);
    return legacy+base64(data);
  }

  function restore(fragment) {
    const bytes=parse(fragment,legacy);
    const data=new DataView(bytes.buffer);
    const end=bytes.length-4;
    check(end>30 && hash(bytes.subarray(0,end))===data.getUint32(end,true));
    let pos=0;
    const byte=()=>{check(pos<end); return bytes[pos++];};
    const uint=()=>{
      let n=0n, shift=0n, b;
      do {
        b=byte();
        n+=BigInt(b&127)<<shift;
        shift+=7n;
      } while (b>=128);
      return n;
    };
    const number=(limit=4)=>{
      const x=data.getFloat64(pos,true);
      pos+=8;
      check(Number.isFinite(x) && Math.abs(x)<=limit);
      return x;
    };
    const pair=()=>[number(),number()];
    const z=Object.create(pilot.Camera.prototype);
    z.depth=uint(); z.skipped=uint(); z.seed=Number(uint());
    check(z.skipped>=1n && z.seed<=0xffffffff);
    const flags=byte(), theme=flags&63, speed=byte(), ahead=byte();
    z.gained=flags&64 ? Number(uint()) : 0;
    check(z.gained<=Number(z.skipped) && Number.isSafeInteger(z.gained));
    const fraction=number();
    // Legacy deep snapshots only contain 512 critical orbit entries.
    const tail=(flags&128) || z.skipped<=BigInt(oldTail) ? pilot.renderTail : oldTail;
    check(theme<3 && speed<=7 && ahead>=1 && fraction>=0 && fraction<1);
    z.nextTurn=z.depth+BigInt(ahead);
    const center=pair();
    z.initial=z.depth<=96n ? pair() : center.slice();
    z.dc=z.depth>96n ? 0 : 2**-Number(z.depth);
    if (z.skipped===1n) {
      check(z.depth<=14n);
      z.ax=z.dc;
      z.ay=z.bx=z.by=z.tx=z.ty=0;
    } else {
      for (const key of fields) z[key]=number();
      check(Math.hypot(z.ax,z.ay)>1e-8 && Math.hypot(z.ax,z.ay)<.005);
    }
    const age=byte();
    check(age<=5+pilot.turnLength);
    z.pan=age<4 ? {start:z.depth-BigInt(age),u:number(),v:number(),legacy:true} : null;
    if (age>=5) {
      z.pan={start:z.depth-BigInt(age-5),u:number(16),v:number(16),phase:number()};
      check(z.pan.phase>=0 && z.pan.phase<1);
    }
    z.choice=z.plan=null;
    const [cx,cy]=center;
    check(Math.hypot(cx,cy)<=2.001);
    function unpack(count,point) {
      const path=new Array(count+1);
      path[count]=point;
      const start=pos;
      pos+=Math.ceil(count/4);
      check(pos<=end);
      for (let j=count-1; j>=0; j--) {
        const b=bytes[start+(j>>2)]>>(2*(j&3));
        const [x,y]=path[j+1];
        path[j]=orbit.inverse(x-cx,y-cy,...axes[b&3]);
        check(Math.hypot(...path[j])>1e-10);
      }
      return path;
    }
    const length=byte(), pole=byte(), sign=pole===1 ? 1 : -1;
    const remaining=length===255 ? Number(uint()) : length;
    const point=pilot.pole(cx,cy,sign);
    check(remaining<=432 && pole<=1 && Math.hypot(...point)>.519);
    const queue=unpack(remaining,point);
    const n=Math.min(Number(z.skipped),tail);
    const terminal=z.skipped>BigInt(tail) ? pair() : queue[0];
    const origin=[[0,0],...unpack(n-1,terminal)];
    check(Math.hypot(origin[1][0]-cx,origin[1][1]-cy)<1e-6);
    const stream=Object.create(orbit.Stream.prototype);
    Object.assign(stream,{center,queue,origin,head:0,tail,landing:{point,sign,remaining}});
    stream.fill();
    for (let i=n+1; i<=tail; i++) origin[i]=queue[i-n];
    z.stream=stream;
    const images=byte();
    check(images<=pilot.historySize && pos+images*11===end);
    z.memory=Array.from({length:images},()=>Array.from({length:11},byte));
    return {zoom:z,fraction,rate:2**(speed-4),theme};
  }

  return {encode,decode,share,prefix,legacy};
})(typeof module==="undefined" ? MandelOrbit : require("./orbit"),
   typeof module==="undefined" ? Pilot : require("./pilot"),
   typeof module==="undefined" ? Landmarks : require("./landmarks"),
   typeof module==="undefined" ? Director : require("./director"));
if (typeof module!=="undefined") module.exports=Position;

;
// Each row contains the language name, control labels and feedback messages.
// Keep keyboard shortcuts, the brand and numerical values outside the translations.
const languages = (() => {
  const keys = ("name language canvas scale controls pause resume space random skip slower faster speed " +
    "palette photo share copy full exit invalid help wait prompt copied miss aimed restoring graphics failure").split(" ");
  const rows = {
    en: [
      "English|Language|Automatic zoom into the Mandelbrot set|Magnification|Zoom controls",
      "Pause|Resume|Space|Start over|Skip 4,096 doublings (→) or one million (Shift + →)|Slower|Faster|×2 in {n} s",
      "Change palette|Save frame as PNG|Share|Copy link to this frame|Full screen|Exit full screen",
      "Could not open this frame|Check that you copied the whole link. You can paste it directly into the app.",
      "Wait for the jump to finish|Copy the link to this frame|Frame link copied",
      "No target nearby. Click closer to the edge of the pattern.|Target selected. Press ▶ to continue.",
      "Restoring graphics…|WebGL 2 is required. Enable hardware acceleration in your browser.|Could not start the flight. Reload the app."
    ],
    ru: [
      "Русский|Язык|Автоматическое приближение к множеству Мандельброта|Масштаб|Управление приближением",
      "Пауза|Продолжить|Пробел|Начать заново|Вперёд на 4 096 удвоений (→) или на миллион (Shift + →)|Медленнее|Быстрее|×2 за {n} с",
      "Сменить палитру|Сохранить кадр в PNG|Поделиться|Скопировать ссылку на кадр|На весь экран|Выйти из полноэкранного режима",
      "Не удалось открыть кадр|Проверьте, что ссылка скопирована целиком. Её можно вставить прямо в окно приложения.",
      "Дождитесь окончания перемотки|Скопируйте ссылку на кадр|Ссылка на кадр скопирована",
      "Рядом нет цели. Нажмите ближе к границе узора.|Цель выбрана. Нажмите ▶ для продолжения.",
      "Восстанавливаю отрисовку…|Нужен WebGL 2. Включите аппаратное ускорение в браузере.|Не удалось начать полёт. Перезапустите приложение."
    ],
    es: [
      "Español|Idioma|Acercamiento automático al conjunto de Mandelbrot|Aumento|Controles de zoom",
      "Pausar|Continuar|Espacio|Reiniciar|Avanzar 4096 duplicaciones de escala (→) o un millón (Shift + →)|Más lento|Más rápido|×2 en {n} s",
      "Cambiar paleta|Guardar imagen en PNG|Compartir|Copiar enlace a esta imagen|Pantalla completa|Salir de pantalla completa",
      "No se pudo abrir la imagen|Comprueba que has copiado el enlace completo. Puedes pegarlo directamente en la aplicación.",
      "Espera a que termine el salto|Copia el enlace a esta imagen|Enlace copiado",
      "No hay un destino cercano. Pulsa más cerca del borde del patrón.|Destino seleccionado. Pulsa ▶ para continuar.",
      "Restaurando gráficos…|Se necesita WebGL 2. Activa la aceleración por hardware en el navegador.|No se pudo iniciar el recorrido. Vuelve a cargar la aplicación."
    ],
    fr: [
      "Français|Langue|Zoom automatique dans l’ensemble de Mandelbrot|Grossissement|Commandes de zoom",
      "Pause|Reprendre|Espace|Recommencer|Avancer de 4 096 doublements (→) ou d’un million (Shift + →)|Ralentir|Accélérer|×2 en {n} s",
      "Changer de palette|Enregistrer l’image en PNG|Partager|Copier le lien vers cette image|Plein écran|Quitter le plein écran",
      "Impossible d’ouvrir cette image|Vérifiez que le lien est complet. Vous pouvez le coller directement dans l’application.",
      "Attendez la fin du saut|Copiez le lien vers cette image|Lien copié",
      "Aucune cible à proximité. Cliquez plus près du bord du motif.|Cible choisie. Appuyez sur ▶ pour continuer.",
      "Restauration de l’affichage…|WebGL 2 est requis. Activez l’accélération matérielle du navigateur.|Impossible de démarrer le voyage. Rechargez l’application."
    ],
    de: [
      "Deutsch|Sprache|Automatischer Zoom in die Mandelbrot-Menge|Vergrößerung|Zoomsteuerung",
      "Pause|Fortsetzen|Leertaste|Neu starten|4.096 Verdopplungen (→) oder eine Million (Shift + →) vorspringen|Langsamer|Schneller|×2 in {n} s",
      "Farbpalette wechseln|Bild als PNG speichern|Teilen|Link zu diesem Bild kopieren|Vollbild|Vollbild beenden",
      "Bild konnte nicht geöffnet werden|Prüfe, ob der Link vollständig ist. Du kannst ihn direkt in die App einfügen.",
      "Warte, bis der Sprung abgeschlossen ist|Kopiere den Link zu diesem Bild|Link kopiert",
      "Kein Ziel in der Nähe. Klicke näher an den Rand des Musters.|Ziel gewählt. Mit ▶ fortsetzen.",
      "Grafik wird wiederhergestellt…|WebGL 2 wird benötigt. Aktiviere die Hardwarebeschleunigung im Browser.|Start fehlgeschlagen. Lade die App neu."
    ],
    pt: [
      "Português|Idioma|Zoom automático no conjunto de Mandelbrot|Ampliação|Controles de zoom",
      "Pausar|Continuar|Espaço|Recomeçar|Avançar 4.096 duplicações de escala (→) ou um milhão (Shift + →)|Mais devagar|Mais rápido|×2 em {n} s",
      "Trocar paleta|Salvar imagem em PNG|Compartilhar|Copiar link desta imagem|Tela cheia|Sair da tela cheia",
      "Não foi possível abrir a imagem|Verifique se o link foi copiado por inteiro. Você pode colá-lo diretamente no aplicativo.",
      "Aguarde a conclusão do salto|Copie o link desta imagem|Link copiado",
      "Nenhum alvo próximo. Toque mais perto da borda do padrão.|Alvo selecionado. Pressione ▶ para continuar.",
      "Restaurando gráficos…|É necessário usar WebGL 2. Ative a aceleração de hardware no navegador.|Não foi possível iniciar a viagem. Recarregue o aplicativo."
    ],
    zh: [
      "简体中文|语言|自动放大曼德博集合|放大倍数|缩放控制",
      "暂停|继续|空格键|重新开始|前进 4096 次倍增（→）或 100 万次倍增（Shift + →）|减速|加速|{n} 秒放大 2 倍",
      "切换配色|将画面保存为 PNG|分享|复制当前画面的链接|全屏|退出全屏",
      "无法打开此画面|请检查链接是否完整。你可以直接将链接粘贴到应用中。",
      "请等待跳转完成|请复制当前画面的链接|画面链接已复制",
      "附近没有目标，请点击更靠近图案边缘的位置。|已选择目标，按 ▶ 继续。",
      "正在恢复画面…|需要 WebGL 2。请在浏览器中启用硬件加速。|无法开始，请重新加载应用。"
    ],
    ja: [
      "日本語|言語|マンデルブロ集合を自動で拡大|倍率|ズーム操作",
      "一時停止|再開|スペース|最初から|倍率の倍増を4,096回分（→）または100万回分（Shift + →）進める|遅くする|速くする|{n}秒で2倍",
      "配色を変更|画像をPNGで保存|共有|この画像のリンクをコピー|全画面表示|全画面表示を終了",
      "画像を開けませんでした|リンクがすべてコピーされているか確認してください。アプリに直接貼り付けることもできます。",
      "移動が終わるまでお待ちください|この画像のリンクをコピーしてください|リンクをコピーしました",
      "近くに目標がありません。模様の縁に近い場所を選んでください。|目標を選択しました。▶で再開します。",
      "描画を復元中…|WebGL 2が必要です。ブラウザのハードウェアアクセラレーションを有効にしてください。|開始できませんでした。アプリを再読み込みしてください。"
    ],
    hi: [
      "हिन्दी|भाषा|मैंडेलब्रॉट समुच्चय में अपने आप ज़ूम करें|आवर्धन|ज़ूम नियंत्रण",
      "रोकें|जारी रखें|स्पेस|फिर शुरू करें|4,096 बार (→) या दस लाख बार (Shift + →) ज़ूम दोगुना करें|धीमा करें|तेज़ करें|{n} सेकंड में ×2",
      "रंग बदलें|चित्र PNG में सहेजें|साझा करें|इस चित्र का लिंक कॉपी करें|पूरी स्क्रीन|पूरी स्क्रीन से बाहर निकलें",
      "चित्र नहीं खुल सका|जाँचें कि पूरा लिंक कॉपी हुआ है। आप इसे सीधे ऐप में पेस्ट कर सकते हैं।",
      "आगे बढ़ने की प्रक्रिया पूरी होने दें|इस चित्र का लिंक कॉपी करें|चित्र का लिंक कॉपी हो गया",
      "आसपास कोई लक्ष्य नहीं मिला। पैटर्न के किनारे के करीब टैप करें।|लक्ष्य चुना गया। जारी रखने के लिए ▶ दबाएँ।",
      "चित्र बहाल हो रहा है…|WebGL 2 की ज़रूरत है। ब्राउज़र में हार्डवेयर एक्सेलरेशन चालू करें।|शुरू नहीं हो सका। ऐप फिर से लोड करें।"
    ],
    ar: [
      "العربية|اللغة|تكبير تلقائي لمجموعة ماندلبروت|درجة التكبير|أدوات التكبير",
      "إيقاف مؤقت|متابعة|المسافة|البدء من جديد|تقدّم ٤٠٩٦ مضاعفة (→) أو مليون مضاعفة (Shift + →)|أبطأ|أسرع|×٢ في {n} ث",
      "تغيير الألوان|حفظ الصورة بصيغة PNG|مشاركة|نسخ رابط هذه الصورة|ملء الشاشة|الخروج من ملء الشاشة",
      "تعذّر فتح الصورة|تأكد من نسخ الرابط بالكامل. يمكنك لصقه مباشرة في التطبيق.",
      "انتظر حتى يكتمل الانتقال|انسخ رابط هذه الصورة|تم نسخ رابط الصورة",
      "لا يوجد هدف قريب. اضغط بالقرب من حافة النمط.|تم اختيار الهدف. اضغط على ▶ للمتابعة.",
      "جارٍ استعادة العرض…|يلزم WebGL 2. فعّل تسريع الأجهزة في المتصفح.|تعذّر بدء الرحلة. أعد تحميل التطبيق."
    ]
  };
  const shareErrors={
    en:"This frame could not be encoded. Try again a little farther along.",
    ru:"Не удалось закодировать кадр. Попробуйте чуть дальше по ходу полёта.",
    es:"No se pudo codificar esta vista. Inténtalo un poco más adelante.",
    fr:"Impossible de coder cette vue. Réessayez un peu plus loin.",
    de:"Diese Ansicht konnte nicht kodiert werden. Versuche es etwas weiter im Flug erneut.",
    pt:"Não foi possível codificar esta vista. Tente um pouco mais adiante.",
    zh:"无法编码此画面，请继续放大后重试。",
    ja:"この画面を保存できませんでした。もう少し進んでからお試しください。",
    hi:"यह दृश्य एन्कोड नहीं हो सका। थोड़ा आगे बढ़कर फिर कोशिश करें।",
    ar:"تعذر ترميز المشهد. حاول مجددًا بعد التقدم قليلًا."
  };
  const audio = {
    en:["Ambient sound","Volume","Press ▶ to hear the sound","Audio is unavailable"],
    ru:["Космический эмбиент","Громкость","Нажмите ▶, чтобы услышать звук","Звук недоступен"],
    es:["Sonido ambiental","Volumen","Pulsa ▶ para escuchar","Audio no disponible"],
    fr:["Ambiance sonore","Volume","Appuyez sur ▶ pour écouter","Son indisponible"],
    de:["Klanglandschaft","Lautstärke","Zum Anhören ▶ drücken","Ton nicht verfügbar"],
    pt:["Som ambiente","Volume","Pressione ▶ para ouvir","Áudio indisponível"],
    zh:["环境音乐","音量","按 ▶ 播放声音","音频不可用"],
    ja:["アンビエント音楽","音量","▶を押すと音が流れます","音声を利用できません"],
    hi:["परिवेश संगीत","आवाज़","सुनने के लिए ▶ दबाएँ","ऑडियो उपलब्ध नहीं है"],
    ar:["موسيقى محيطية","مستوى الصوت","اضغط على ▶ للاستماع","الصوت غير متاح"]
  };
  const loading={
    en:"Loading",ru:"Загрузка",es:"Cargando",fr:"Chargement",de:"Laden",pt:"Carregando",
    zh:"加载中",ja:"読み込み中",hi:"लोड हो रहा है",ar:"جارٍ التحميل"
  };
  const rewind={
    en:"Rewind and pause",ru:"Перемотать назад и остановить",es:"Retroceder y pausar",
    fr:"Reculer et mettre en pause",de:"Zurückspulen und pausieren",pt:"Voltar e pausar",
    zh:"后退并暂停",ja:"巻き戻して一時停止",hi:"पीछे जाएँ और रोकें",ar:"رجوع وإيقاف مؤقت"
  };
  return Object.fromEntries(Object.entries(rows).map(([code,groups])=>{
    const values=groups.join("|").split("|");
    if (values.length!==keys.length) throw new Error(code);
    const [sound,volume,listen,silent]=audio[code];
    return [code,{...Object.fromEntries(keys.map((key,i)=>[key,values[i]])),sound,volume,listen,silent,loading:loading[code],rewind:rewind[code],shareError:shareErrors[code]}];
  }));
})();

;
// Only the fractional octave and elapsed frame time use Number. The scale of
// the whole view is never converted to a floating point number.
class Motion {
  constructor() {
    this.fraction = 0;
    this.rate = .25;
    this.setLocale("en");
    this.previous = null;
  }

  setLocale(locale) {
    this.format = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  }

  step(zoom, now, history, paced=false) {
    let elapsed = this.previous === null ? 0 : now - this.previous;
    if (this.previous===null || elapsed>=2000) {
      this.interval=1000/60;
      this.delay=0;
    }
    this.previous = now;
    if (elapsed <= 0) return 0;
    // Do not fast-forward after a sleeping computer or a suspended tab.
    if (elapsed >= 2000) return 0;
    // Absorb isolated stalls over several frames. Limit catch-up after a
    // long GPU stall and adapt to sustained changes in the refresh rate.
    if (paced) {
      const interval=this.interval || elapsed;
      this.interval=interval+.15*(Math.min(elapsed,interval*2)-interval);
      const due=elapsed+(this.delay||0);
      elapsed=Math.min(due,interval*1.3,elapsed+(this.delay||0)*.12);
      this.delay=Math.min(65,due-elapsed);
    }
    this.fraction += elapsed * this.rate / 1000;
    while (this.fraction >= 1) {
      history?.save(history.copy(zoom),1,0);
      zoom.double();
      this.fraction--;
    }
    return elapsed;
  }

  // Decimal approximation for display only. Retain the exact binary exponent
  // for values beyond the precision of the conversion constant.
  label(depth) {
    if (depth < 14n) {
      const n = 2 ** (Number(depth) + this.fraction);
      return [this.format.format(n) + "×", ""];
    }
    if (depth > 10n ** 25n) {
      return [this.format.format(2 ** this.fraction) + " · 2", depth.toString()];
    }
    const unit = 10n ** 32n;
    const log = 30102999566398119521373889472449n * depth;
    let exponent = log / unit;
    let m = 10 ** (Number(log % unit) / 1e32 + this.fraction * Math.LOG10E * Math.LN2);
    if (m >= 9.995) { exponent++; m *= .1; }
    return [this.format.format(m) + " · 10", exponent.toString()];
  }
}

// Between camera changes the fractional zoom alone determines the view.
// Orbit points are immutable. Copy mutable lists, never pixels or in-flight searches.
class FlightHistory {
  constructor() { this.reset(0); }

  reset(fraction) {
    this.entries=[];
    this.start=fraction;
  }

  copy(z) {
    const stream=Object.assign(Object.create(Object.getPrototypeOf(z.stream)),z.stream);
    stream.queue=stream.queue.slice();
    stream.origin=stream.origin.slice();
    if (stream.landing) stream.landing={...stream.landing};
    const camera=Object.assign(Object.create(Object.getPrototypeOf(z)),z,{
      stream,plan:null,memory:z.memory.slice(),
      tour:z.tour && {...z.tour,turns:z.tour.turns.slice(),aims:z.tour.aims.slice(),jumps:z.tour.jumps.slice()}
    });
    return camera;
  }

  save(camera,end,start,jump=false) {
    this.entries.push({camera,end,start:this.start,jump});
    if (this.entries.length>128) this.entries.shift();
    this.start=start;
  }

  available(fraction) {
    return fraction>this.start || this.entries.length>0;
  }

  back(camera,fraction,amount) {
    while (amount>=fraction-this.start && this.entries.length) {
      const last=this.entries[this.entries.length-1];
      if (amount===fraction-this.start && last.end===1) break;
      amount-=fraction-this.start;
      this.entries.pop();
      camera=last.camera;
      fraction=last.end;
      this.start=last.start;
      // A forward seek skipped the intervening frames entirely.
      if (last.jump) { amount=0; break; }
    }
    return {camera,fraction:Math.max(this.start,fraction-amount)};
  }
}

if (typeof module !== "undefined") module.exports = {Motion,FlightHistory};

;
// WebGL2 only sees a local chart. No global coordinate or zoom exponent
// is packed into a 32-bit uniform.
class FractalRenderer {
  constructor(canvas, tail, fragment=FractalRenderer.fragment) {
    const gl = canvas.getContext("webgl2", {
      alpha: false, antialias: false, depth: false, stencil: false,
      powerPreference: "high-performance", preserveDrawingBuffer: false
    });
    if (!gl) throw new Error("Для отрисовки нужен WebGL 2. Включите аппаратное ускорение в браузере.");
    this.gl = gl;
    this.tail = tail;
    this.rows = new Float32Array(4 * (tail + 1));
    const program = this.program = FractalRenderer.compile(gl,fragment);
    gl.useProgram(program);
    gl.disable(gl.DITHER);
    this.u = {};
    for (const key of ["size", "a", "b", "t", "scale", "dc", "offset", "phase",
                       "mask", "masked", "tail", "horizon", "theme", "orbit", "first"]) {
      this.u[key] = gl.getUniformLocation(program, key);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.orbitTexture=gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, tail + 1, 2);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(this.u.orbit, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture=gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, Pilot.maskSize, Pilot.maskSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(this.u.mask, 1);
    gl.activeTexture(gl.TEXTURE0);
  }

  static compile(gl,fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, FractalRenderer.vertex],
                                 [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader));
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    return program;
  }

  bind() {
    const {gl}=this;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,this.maskTexture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.orbitTexture);
  }

  dispose() {
    const {gl}=this;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.orbitTexture);
    gl.deleteTexture(this.maskTexture);
  }

  updateMask(zoom) {
    const {gl,u,forecast}=this;
    const ready=forecast?.camera===zoom && forecast.depth===zoom.depth &&
      forecast.revision===zoom.stream.revision;
    const mask=ready ? forecast.mask : Pilot.interiorMask(Pilot.chart(zoom));
    if (mask) {
      gl.activeTexture(gl.TEXTURE1);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,Pilot.maskSize,Pilot.maskSize,gl.RED,gl.UNSIGNED_BYTE,mask);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.uniform1i(u.masked,!!mask);
  }

  draw(zoom, fraction, theme = 0) {
    const {gl, u} = this;
    const {width, height} = gl.canvas;
    if (this.width !== width || this.height !== height) {
      this.width = width;
      this.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(u.size, width, height);
    }
    if (this.stream !== zoom.stream || this.last !== zoom.skipped ||
        this.revision !== zoom.stream.revision) {
      this.stream = zoom.stream;
      this.revision = this.stream.revision;
      this.last = zoom.skipped;
      this.stream.rows(this.rows);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.stream.tail + 1, 2, gl.RG, gl.FLOAT, this.rows);
    }
    // An escape at the same absolute iteration has identical brightness
    // on either side of a doubling. Only newly reachable detail fades in.
    const horizon=this.stream.tail-(zoom.gained || 0)*(1-fraction);
    gl.uniform1i(u.tail, Math.max(0, Math.ceil(horizon)));
    gl.uniform1f(u.horizon, horizon);
    const scale = 2 ** -fraction;
    const [cx, cy] = this.stream.center;
    const offset = zoom.offset ? zoom.offset(fraction) :
      [(-.735 - cx)*scale*zoom.dc, -cy*scale*zoom.dc];
    gl.uniform2f(u.offset, offset[0], offset[1]);
    gl.uniform1f(u.scale, scale);
    // Between doublings only pan and fractional magnification change.
    if (this.camera !== zoom || this.depth !== zoom.depth ||
        this.chartRevision !== zoom.stream.revision) {
      this.updateMask(zoom);
      this.camera = zoom;
      this.depth = zoom.depth;
      this.chartRevision = zoom.stream.revision;
      gl.uniform1f(u.dc, zoom.dc);
      gl.uniform2f(u.a, zoom.ax, zoom.ay);
      gl.uniform2f(u.b, zoom.bx, zoom.by);
      gl.uniform2f(u.t, zoom.tx, zoom.ty);
      gl.uniform1f(u.phase, Number(zoom.skipped % 32n));
      gl.uniform1i(u.first, zoom.skipped === 1n);
    }
    if (this.theme !== theme) {
      this.theme = theme;
      gl.uniform1i(u.theme, theme);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  static vertex = `#version 300 es
  void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
    gl_Position = vec4(p, 0., 1.);
  }`;

  static sampling = `#version 300 es
  precision highp float;
  precision highp int;
  uniform highp sampler2D orbit, mask;
  uniform bool masked;
  uniform vec2 size, a, b, t, offset;
  uniform float scale, dc, phase, horizon;
  uniform int tail, theme;
  uniform bool first;
  out vec4 outColor;
  const vec3 ink = vec3(.009, .014, .030);

  vec2 mul(vec2 x, vec2 y) {
    return vec2(x.x*y.x - x.y*y.y, x.x*y.y + x.y*y.x);
  }

  vec3 palette(float n) {
    float q = fract(n / 32.);
    vec3 dark = vec3(.028, .060, .153);
    vec3 mid = vec3(.055, .38, .56);
    vec3 bright = vec3(.61, .962, .94);
    vec3 hot = vec3(1., .719, .315);
    vec3 rust = vec3(.49, .151, .076);
    if (theme == 1) {
      dark = vec3(.095, .036, .168);
      mid = vec3(.40, .19, .745);
      bright = vec3(.97, .68, .90);
      hot = vec3(1., .441, .228);
      rust = vec3(.534, .076, .236);
    } else if (theme == 2) {
      dark = vec3(.030, .044, .051);
      mid = vec3(.22, .403, .477);
      bright = vec3(.999, .999, .96);
      hot = vec3(.555, .81, .819);
      rust = vec3(.072, .229, .279);
    }
    vec3 col = mix(dark, mid, smoothstep(.034, .217, q));
    col = mix(col, bright, smoothstep(.213, .363, q));
    col = mix(col, vec3(1., .972, .846), smoothstep(.355, .426, q));
    col = mix(col, hot, smoothstep(.42, .525, q));
    col = mix(col, rust, smoothstep(.51, .726, q));
    return mix(col, dark, smoothstep(.71, 1., q));
  }

  float escapeRadius;
  vec3 sampleSet(vec2 frag) {
    escapeRadius=0.;
    float pixel = 2. * max(1.30 / size.y, 1.62 / size.x);
    vec2 u = ((frag - size * .5) * pixel + offset) * scale;
    if (masked && all(lessThan(abs(u),vec2(2.5))) &&
        textureLod(mask,u*.2+.5,0.).r>.5) return ink;
    vec2 delta = mul(a + mul(b + mul(t, u), u), u);
    vec2 deriv = a + mul(2. * b + mul(3. * t, u), u);
    vec2 add = dc * u;
    vec2 ref = texelFetch(orbit, ivec2(0), 0).rg;
    vec2 z = ref + delta;
    if (first) {
      // Here the current orbit index is 1. A conservative margin avoids
      // rounding interior tests across the boundary of the main two bulbs.
      vec2 m = z - vec2(.25, 0.);
      float q = dot(m, m);
      vec2 bulb = z + vec2(1., 0.);
      if (q * (q + m.x) < .25 * m.y * m.y - 0.000002 ||
          dot(bulb, bulb) < .062498) return ink;
    }

    int j = 0, row = 0;
    float weight = 1.;
    // Finish the divergent loop before shading so lanes can shade together.
    int i = 0;
    for (; i < tail; i++) {
      float d2 = dot(z, z);
      if (d2 > 256.) break;

      // Perturbation with rebasing. Ref and delta are kept separate until
      // testing escape, even when adding them would erase the displacement.
      if (d2 < dot(delta, delta)) {
        delta = z;
        ref = vec2(0.);
        j = 0;
        row = 1;
      }
      deriv = 2. * mul(z, deriv) + vec2(dc * weight, 0.);
      if (dot(deriv, deriv) > 1e24) {
        deriv *= 5.960464477539063e-8;
        weight *= 5.960464477539063e-8;
      }
      delta = mul(2. * ref + delta, delta) + add;
      j++;
      ref = texelFetch(orbit, ivec2(j, row), 0).rg;
      z = ref + delta;
    }
    if (i == tail) return ink;
    float d2 = dot(z, z);
    float logRadius = .5 * log(d2);
    float n = phase + float(i) + 1. - log2(logRadius);
    float distance = sqrt(d2) * logRadius / max(length(deriv), 1e-20);
    distance *= weight / scale;
    vec2 normal = mul(z, vec2(deriv.x, -deriv.y));
    normal /= max(length(normal), 1e-20);
    float light = clamp(.5 + .5 * dot(normal, vec2(-.6, .8)), 0., 1.);
    float radius = sqrt(distance);
    escapeRadius=radius;
    float glow = exp(-1.52 * radius);
    vec3 col = palette(n);
    col *= .67 + .48 * light;
    col += .10 * pow(light, 9.) * vec3(1., .96, .91);
    col += .10 * exp(-4. * radius) * palette(n + 11.);
    // The distance estimate is in view units. Below a pixel, neighbouring
    // samples can land on unrelated palette cycles and specular highlights.
    // Keep a soft, palette-specific rim until those details resolve.
    float span = distance / pixel;
    vec3 rim = ink + .36 * palette(8.) * smoothstep(.005, .075, span);
    vec3 shaded = mix(rim, mix(ink, col, glow), smoothstep(.03, .65, span));
    return mix(ink, shaded, smoothstep(0., 128., horizon - float(i)));
  }

  `;

  static fragment = FractalRenderer.sampling + `
  void main() {
    vec2 p = gl_FragCoord.xy;
    // Reference path for exports and devices without room for the grids.
    vec3 c = .25 * (sampleSet(p + vec2(-.125, -.375)) + sampleSet(p + vec2(.375, -.125))
                 + sampleSet(p + vec2(.125, .375)) + sampleSet(p + vec2(-.375, .125)));
    float noise = fract(52.982 * fract(dot(p, vec2(.06711056, .00583715))));
    outColor = vec4(c + (noise - .5) / 255., 1.);
  }`;
}

;
"use strict";

class GridUnavailable extends Error {}

// A zoom is an affine change of screen coordinates within one chart.
// Sample the fractal on a denser grid, then move the viewing window over
// it while building the next grid in strips. No scaled frame feeds another.
class ZoomCache extends FractalRenderer {
  static grid=FractalRenderer.sampling+`
  uniform vec3 gridScale;
  void main() {
    vec2 p=(gl_FragCoord.xy*gridScale.xy-size*.5)*gridScale.z+size*.5;
    vec3 c=sampleSet(p);
    outColor=vec4(c,escapeRadius*.33333333);
  }`;

  static display=`#version 300 es
  precision highp float;
  uniform highp sampler2D currentGrid, nextGrid;
  uniform vec2 inverseSize;
  uniform vec4 currentView, nextView;
  uniform float blend;
  out vec4 outColor;
  vec3 resolve(highp sampler2D grid, vec4 view, vec2 p) {
    vec2 uv=p*view.z+view.xy;
    // The linear sampler already filters over a texel. Account for that
    // footprint when placing the four taps to avoid a second blur.
    vec2 density=vec2(textureSize(grid,0))*inverseSize*view.z;
    vec2 stride=inverseSize*view.z*sqrt(max(vec2(.09),1.-2.13/(density*density)));
    vec2 a=vec2(.125,.375)*stride;
    vec2 b=vec2(.375,-.125)*stride;
    vec4 c=.25*(texture(grid,uv+a)+texture(grid,uv-a)+
                texture(grid,uv+b)+texture(grid,uv-b));
    // Distance to the boundary grows with magnification. Keep the glow
    // continuous while the anchor changes, using the radius packed in A.
    const vec3 ink=vec3(.009,.014,.030);
    return ink+(c.rgb-ink)*exp(-4.56*c.a*(inversesqrt(view.w)-1.));
  }
  void main() {
    vec2 p=gl_FragCoord.xy*inverseSize-.5;
    vec3 c=resolve(currentGrid,currentView,p);
    if(blend>0.) c=mix(c,resolve(nextGrid,nextView,p),blend);
    float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    outColor=vec4(c+(noise-.5)/255.,1.);
  }`;

  constructor(canvas,tail,mobile) {
    super(canvas,tail,ZoomCache.grid);
    const {gl}=this;
    this.mobile=mobile;
    this.limit=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.scaleLocation=gl.getUniformLocation(this.program,"gridScale");
    this.displayProgram=FractalRenderer.compile(gl,ZoomCache.display);
    gl.useProgram(this.displayProgram);
    this.displayUniforms={};
    for(const name of ["currentView","nextView","inverseSize","blend"])
      this.displayUniforms[name]=gl.getUniformLocation(this.displayProgram,name);
    gl.uniform1i(gl.getUniformLocation(this.displayProgram,"currentGrid"),2);
    gl.uniform1i(gl.getUniformLocation(this.displayProgram,"nextGrid"),3);
    this.fbo=gl.createFramebuffer();
    this.layers=[];
  }

  dispose() {
    const {gl}=this;
    for(const layer of this.layers) gl.deleteTexture(layer.texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.activeTexture(gl.TEXTURE0);
    if(this.fence) gl.deleteSync(this.fence);
    this.exporter?.dispose();
    gl.deleteProgram(this.displayProgram);
    gl.deleteFramebuffer(this.fbo);
    super.dispose();
  }

  // Keep the original four independent orbit samples for a saved PNG.
  // The export program has separate uniforms, so a half-filled grid can resume.
  drawForExport(z,f,theme) {
    try {
      this.exporter ??= new FractalRenderer(this.gl.canvas,this.tail);
      this.exporter.bind();
      this.exporter.draw(z,f,theme);
    } finally {
      this.bind();
    }
  }

  allocate(w,h) {
    const {gl}=this;
    // Bound the two RGBA8 textures, including on high-DPI monitors.
    const density=Math.min(this.mobile?1.65:2.25, this.limit/Math.max(w,h),
      Math.sqrt((this.mobile?8500000:26000000)/(w*h)));
    if(density<1.4) throw new GridUnavailable("Zoom grid exceeds texture budget");
    this.width=w;
    this.height=h;
    gl.useProgram(this.program);
    gl.uniform2f(this.u.size,w,h);
    this.tw=Math.floor(w*density);
    this.th=Math.floor(h*density);
    for(const layer of this.layers) gl.deleteTexture(layer.texture);
    this.layers=[];
    this.front=this.back=null;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
    for(let i=0;i<2;i++) {
      const texture=gl.createTexture();
      this.layers.push({texture});
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,this.tw,this.th);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
        throw new GridUnavailable("Zoom grid allocation failed");
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.activeTexture(gl.TEXTURE0);
  }

  anchor(texture,z,f,offset) {
    // A turn near the edge can reveal a strip that did not fit in the
    // previous frame. Reserve just enough overscan along that trajectory.
    const pixel=2*Math.max(1.30/this.height,1.62/this.width);
    let extent=1;
    for(const dt of [.06,.15,.28]) {
      const future=z.offset(f+dt), ratio=2**-dt;
      const x=Math.abs(future[0]*ratio-offset[0])/(pixel*this.width);
      const y=Math.abs(future[1]*ratio-offset[1])/(pixel*this.height);
      extent=Math.max(extent,ratio+2*Math.max(x,y));
    }
    return {texture,depth:z.depth,f,offset,pan:z.pan,line:0,extent:extent+.003};
  }

  // Keep the BigInt exponent separate. Only the difference between nearby
  // frames is converted to Number. Reject any view outside the source grid.
  view(layer,z,f,offset) {
    const age=Number(z.depth-layer.depth)+f-layer.f;
    if(age<0 || age>.42) return null;
    const ratio=2**-age;
    const pixel=2*Math.max(1.30/this.height,1.62/this.width);
    const x=(offset[0]*ratio-layer.offset[0])/(pixel*this.width);
    const y=(offset[1]*ratio-layer.offset[1])/(pixel*this.height);
    if(Math.max(Math.abs(x),Math.abs(y))+.5*ratio>.5*layer.extent) return null;
    return {x:x/layer.extent+.5,y:y/layer.extent+.5,scale:ratio/layer.extent,ratio,age};
  }

  strip(layer,z,f,theme,lines) {
    const {gl,tw,th}=this;
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,layer.texture,0);
    gl.useProgram(this.program);
    gl.viewport(0,0,tw,th);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0,layer.line,tw,Math.min(lines,th-layer.line));
    if(layer.line===0) {
      gl.uniform3f(this.scaleLocation,gl.canvas.width/tw,gl.canvas.height/th,layer.extent);
      super.draw(z,f,theme);
    } else {
      // The orbit texture and grid program retain the anchor's uniforms
      // between strips, even if the live camera has crossed a doubling.
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    layer.line+=lines;
    this.markStrip();
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }

  // Never wait synchronously for a slow GPU. Let the browser process
  // input while the previous strip finishes. A lost fence cannot stall us.
  busy(now) {
    const {gl,fence}=this;
    if(!fence) return false;
    if(now-this.submitted<250 && gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)
      return true;
    gl.deleteSync(fence);
    this.fence=null;
    return false;
  }

  markStrip() {
    const {gl}=this;
    if(this.fence) gl.deleteSync(this.fence);
    this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    this.submitted=performance.now();
  }

  draw(z,f,theme=0,preparing=false) {
    const {gl,displayUniforms:u}=this;
    const {width:w,height:h}=gl.canvas;
    if(w!==this.width || h!==this.height) this.allocate(w,h);
    const offset=z.offset(f);
    let view=this.front && this.camera===z && this.theme===theme &&
      this.revision===z.stream.revision && this.front.pan===z.pan &&
      this.view(this.front,z,f,offset);
    const anchor=texture=>this.anchor(texture,z,f,offset);
    if(!view) {
      this.front=anchor(this.layers[0].texture);
      this.back=null;
      view=this.view(this.front,z,f,offset);
    }
    if(this.front.line<this.th) {
      this.strip(this.front,z,f,theme,preparing ? Math.ceil(this.th/6) : this.th);
      if(this.front.line<this.th) {
        // No default framebuffer draw yet. WebKit may otherwise leave
        // offscreen-only commands queued until the first presentation.
        gl.flush();
        return false;
      }
    }
    // Avoid making the next GPU submission heavier after a late frame.
    // Track sustained speed changes, spreading each grid over most of its lifetime.
    const dt=Math.max(0,view.age-(this.previousAge||0));
    if(!view.age) this.stride=0;
    if(dt>0) {
      const previous=this.stride || dt;
      this.stride=previous+.2*(Math.min(dt,previous*1.5)-previous);
    }
    this.previousAge=view.age;
    let next=view,blend=0;
    if(!this.back && view.age>=.12) {
      const spare=this.layers.find(layer=>layer.texture!==this.front.texture);
      this.back=anchor(spare.texture);
    }
    if(this.back) {
      const back=this.back;
      const position=this.view(back,z,f,offset);
      if(!position) {
        this.back=null;
      } else {
        if(back.line<this.th) {
          const budget=Math.max(1/64,(this.stride||dt)/.09);
          this.strip(back,z,f,theme,Math.ceil(this.th*Math.min(1,budget)));
        }
        if(back.line>=this.th) {
          next=position;
          const t=Math.max(0,Math.min(1,(position.age-.09)/.03));
          blend=t*t*(3-2*t);
          if(t===1) {
            this.front=back;
            this.back=null;
            this.previousAge=position.age;
            view=position;
            blend=0;
          }
        }
      }
    }
    gl.viewport(0,0,w,h);
    gl.useProgram(this.displayProgram);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,this.front.texture);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D,this.back?.texture || this.front.texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(u.inverseSize,1/w,1/h);
    gl.uniform4f(u.currentView,view.x,view.y,view.scale,view.ratio);
    gl.uniform4f(u.nextView,next.x,next.y,next.scale,next.ratio);
    gl.uniform1f(u.blend,blend);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
}

;
"use strict";

// Sample the quantities that feed the shader BEFORE palette and lighting.
// Use the same perturbation, rebasing threshold, smooth escape index and
// derivative as sampleSet. No GPU readback or global float coordinates.
function acousticSample(camera,q,u,v,scale,horizon) {
  const {stream,dc}=camera;
  const p=Pilot.shift(q,u,v);
  const x2=u*u-v*v, y2=2*u*v;
  const bx=camera.bx+camera.tx*u-camera.ty*v;
  const by=camera.by+camera.tx*v+camera.ty*u;
  let dx=camera.ax*u-camera.ay*v+bx*x2-by*y2;
  let dy=camera.ax*v+camera.ay*u+bx*y2+by*x2;
  let ax=p.ax,ay=p.ay,weight=1;
  let path=stream.queue,j=stream.head;
  for (let i=0;i<horizon;i++) {
    let [rx,ry]=path[j];
    const x=rx+dx,y=ry+dy,d2=x*x+y*y;
    if (d2>256) {
      const log=.5*Math.log(d2);
      const n=Number(camera.skipped%32n)+i+1-Math.log2(log);
      const mag=Math.max(1e-20,Math.sqrt(ax*ax+ay*ay));
      const distance=Math.sqrt(d2)*log*weight/(mag*scale);
      const normal=(y*ax-x*ay)/(mag*Math.sqrt(d2));
      const t=Math.max(0,Math.min(1,(horizon-i)/128));
      return {n,distance,normal,visible:t*t*(3-2*t)};
    }
    if (d2<dx*dx+dy*dy) {
      path=stream.origin; j=0; rx=ry=0; dx=x; dy=y;
    }
    const next=2*(x*ax-y*ay)+dc*weight;
    ay=2*(x*ay+y*ax); ax=next;
    if (ax*ax+ay*ay>1e24) {
      ax*=2**-24; ay*=2**-24; weight*=2**-24;
    }
    const nx=(2*rx+dx)*dx-(2*ry+dy)*dy+dc*u;
    dy=(2*rx+dx)*dy+(2*ry+dy)*dx+dc*v;
    dx=nx;
    j++;
  }
  return {n:0,distance:0,normal:0,visible:0};
}

// Map a 32-iteration colour cycle to five related notes, with continuous
// crossfades at the seam. The palette itself has no role in this mapping.
const tones=[0,3,5,7,10];
const pitch=degree=>55*2**(Math.floor(degree/5)+tones[degree%5]/12);
function soundField(camera,fraction) {
  const scale=2**-fraction, [x,y]=camera.offset(fraction);
  const bands=[0,0,0,0,0], harmonics=[0,0,0,0,0,0,0];
  const points=[], tau=2*Math.PI;
  let edges=0,light=0,density=0,balance=0,slope=0;
  camera.stream.fill();
  const q=Pilot.chart(camera);
  const horizon=camera.stream.tail-(camera.gained || 0)*(1-fraction);
  for (const r of [.09,.23,.43,.65,.90,1.19]) {
    const ring=[];
    for (let j=0;j<32;j++) {
      const angle=tau*j/32, u=r*Math.cos(angle),v=r*Math.sin(angle);
      const sample=acousticSample(camera,q,(u+x)*scale,(v+y)*scale,scale,horizon);
      const {n,distance,normal,visible}=sample;
      const glow=visible*Math.exp(-1.52*Math.sqrt(distance));
      const edge=glow/(1+18*distance);
      const phase=((n%32+32)%32)*5/32;
      const k=Math.floor(phase), f=phase-k;
      const strength=glow*(.2+.8*Math.min(1,100*distance))/(.18+r);
      bands[k]+=strength*(1-f);
      bands[(k+1)%5]+=strength*f;
      density+=edge;
      balance+=u*glow;
      light+=glow;
      slope+=normal*glow;
      ring.push(edge);
      points.push({u,v,phase,normal,edge,glow});
    }
    for (let j=0;j<32;j++) edges+=Math.abs(ring[j]-ring[(j+1)%32]);
    for (let k=1;k<=7;k++) {
      let a=0,b=0;
      for (let j=0;j<32;j++) {
        a+=ring[j]*Math.cos(tau*k*j/32);
        b+=ring[j]*Math.sin(tau*k*j/32);
      }
      harmonics[k-1]+=Math.hypot(a,b);
    }
  }
  const detail=Math.min(1,edges/47);
  const depth=density/points.length;
  const pan=Math.tanh(6*balance/(light+1));
  const colour=Math.tanh(5*slope/(light+1));
  const power=Math.hypot(...harmonics)||1;
  const shape=harmonics.map(h=>h/power);
  const levels=Array(15).fill(0);
  // A changing bass fundamental, an open voicing above it and high
  // harmonics picked by the actual angular structure of the view.
  for (let i=0;i<5;i++) {
    const weight=bands[i]**6;
    levels[i]+=weight;
    levels[i+5]+=weight*.68;
    levels[i+8]+=weight*(.18+shape[1]);
    levels[i+10]+=weight*(.15+.6*depth);
  }
  const norm=Math.hypot(...levels)||1;
  for (let i=0;i<levels.length;i++) levels[i]*=.22/norm;
  for (let i=0;i<7;i++) levels[i+8]+=.16*shape[i]**3*detail;
  if (light<1) levels[0]+=.09*(1-light);
  return {levels,points,pan,colour,detail,depth};
}

class Ambience {
  constructor(context) {
    this.context=context;
    const gain=value=>{
      const g=context.createGain();
      g.gain.value=value;
      return g;
    };
    this.master=gain(0);
    const mix=gain(.8);
    const compressor=context.createDynamicsCompressor();
    compressor.threshold.value=-14;
    compressor.ratio.value=4;
    mix.connect(compressor).connect(this.master).connect(context.destination);

    // A synthetic stereo impulse, repeatable offline and without audio assets.
    const reverb=context.createConvolver();
    const impulse=context.createBuffer(2,Math.floor(context.sampleRate*3.8),context.sampleRate);
    const random=MandelOrbit.generator(0xface);
    for (let ch=0;ch<2;ch++) {
      const samples=impulse.getChannelData(ch);
      let low=0;
      for (let i=0;i<samples.length;i++) {
        low+=.35*(2*random()-1-low);
        const t=i/context.sampleRate;
        samples[i]=low*Math.min(1,t*20)*Math.exp(-1.75*t);
      }
    }
    reverb.buffer=impulse;
    this.wet=gain(.23);
    reverb.connect(this.wet).connect(mix);
    const echo=context.createDelay(2);
    echo.delayTime.value=.83;
    const damp=context.createBiquadFilter();
    damp.frequency.value=1450;
    echo.connect(damp).connect(gain(.37)).connect(echo);
    damp.connect(gain(.42)).connect(reverb);

    this.nextNote=0;
    this.scan=0;
    this.mix=mix;
    this.reverb=reverb;
    this.echo=echo;
    this.filter=context.createBiquadFilter();
    this.filter.Q.value=.45;
    this.filter.connect(mix);
    this.filter.connect(reverb);
    this.voices=Array.from({length:15},(_,i)=>{
      const volume=gain(0), stereo=context.createStereoPanner();
      volume.connect(stereo).connect(this.filter);
      for (const cents of [-3,3]) {
        const osc=context.createOscillator();
        osc.type=cents<0 ? "triangle" : "sine";
        osc.frequency.value=pitch(i);
        osc.detune.value=cents;
        osc.connect(gain(.56)).connect(volume);
        osc.start();
      }
      return {gain:volume.gain,pan:stereo.pan};
    });
  }

  // Follow a spiral through the samples. A ridge near the scanned point
  // excites a short resonant tone at its own position in the stereo field.
  bloom(field,time) {
    const {points,detail}=field, ctx=this.context;
    let best=-1,point;
    for (let j=0;j<6;j++) {
      const p=points[(this.scan+5*j)%points.length];
      const strength=p.glow*(.3+Math.abs(p.normal))+.5*p.edge;
      if (strength>best) { best=strength; point=p; }
    }
    this.scan=(this.scan+43)%points.length;
    this.nextNote=time+.7+2.6*(1-detail)+.6*(1-point.edge);
    if (best<.12) return;
    const note=10+Math.round(point.phase)+Math.round(2*point.v+point.normal);
    const stereo=ctx.createStereoPanner();
    stereo.pan.value=point.u*.8;
    stereo.connect(this.mix);
    stereo.connect(this.echo);
    stereo.connect(this.reverb);
    const attack=.09+.4*(1-detail);
    for (const ratio of [1,2.003,3.01]) {
      const osc=ctx.createOscillator(), envelope=ctx.createGain();
      const peak=(.055+.055*point.glow)*(ratio===1 ? 1 : .45*detail/ratio);
      osc.frequency.value=pitch(note)*ratio;
      envelope.gain.setValueAtTime(0,time);
      envelope.gain.linearRampToValueAtTime(peak,time+attack);
      envelope.gain.exponentialRampToValueAtTime(.00001,time+attack+4/ratio);
      osc.connect(envelope).connect(stereo);
      osc.start(time);
      osc.stop(time+attack+4/ratio+.01);
    }
  }

  update(field,time=this.context.currentTime) {
    this.voices.forEach(({gain,pan},i)=>{
      const spread=i<5 ? .15 : .93;
      const drift=Math.sin(i*2.4+field.colour*1.6);
      pan.setTargetAtTime(spread*(.55*drift+.45*field.pan),time,.6);
      gain.setTargetAtTime(field.levels[i],time,i<5 ? .85 : .45);
    });
    this.filter.frequency.setTargetAtTime(240+2600*field.detail**2+280*field.depth,time,.5);
    this.wet.gain.setTargetAtTime(.44+.38*(1-field.depth),time,1);
    if (time>=this.nextNote) this.bloom(field,time);
  }

  volume(value,time=this.context.currentTime) {
    this.master.gain.setTargetAtTime(value,time,.055);
  }
}

;
// Curated frames. Each preview is rendered from its adjacent position code.
const places=[
  {"id":"#2AsZJ0zwgBcQJGM2e","depth":24.25,"file":"places/01.webp"},
  {"id":"#2gwAAAACgBMQJExof","depth":19.25,"file":"places/02.webp"},
  {"id":"#2twMAAACgBsQJAurD","depth":2.25,"file":"places/03.webp"},
  {"id":"#2QAldgTwmBcQJEHL8","depth":16.25,"file":"places/04.webp"},
  {"id":"#2u2EJmhsgJsQJgAFqKznIAKmT","depth":128.25,"file":"places/05.webp"},
  {"id":"#2eQAAAACgBsQJDYho","depth":13.25,"file":"places/06.webp"},
  {"id":"#2mAy78NQgJsQJUGnbO_Ik","depth":80.25,"file":"places/07.webp?v=2"},
  {"id":"#2MxTpaUknJsQJO0kDTls","depth":59.25,"file":"places/08.webp"},
  {"id":"#2oKJL2GwsBcQJCU8W","depth":9.25,"file":"places/09.webp"},
  {"id":"#2x5ST-ygvBsQJJsD2","depth":38.25,"file":"places/10.webp"},
  {"id":"#2xUmrf8ksBMQJInNJ","depth":34.25,"file":"places/11.webp"},
  {"id":"#2vAMAAACgBcQJB0Wq","depth":7.25,"file":"places/12.webp"},
  {"id":"#2d866joklJcQJKzcDQQA","depth":43.25,"file":"places/13.webp"},
  {"id":"#2Jvea7l4uJMQJgARYk3nG2Pa3m9vMaGdf-t7OBtZU","depth":512.25,"file":"places/14.webp"},
  {"id":"#2l-rGhYAiBMQJHvgV","depth":30.25,"file":"places/15.webp"},
  {"id":"#2wQMAAACgJsQJgAFH4zsTACeh","depth":128.25,"file":"places/16.webp"},
  {"id":"#2pgAAAACgJMQJO2oDTHE","depth":59.25,"file":"places/17.webp"},
  {"id":"#2M-M8vcQvJsQJK8IHWPQ","depth":43.25,"file":"places/18.webp"},
  {"id":"#2yxV--QcjJcQJgARJS7nS_tZ5f-Bsa3zPG9bcBij_","depth":512.25,"file":"places/19.webp"},
  {"id":"#20AMAAACgJMQJgAhcs3vbUOb5mkVcazQzm9GzZvK0f85znzfZ0vIm8pK37fdrA304","depth":1024.25,"file":"places/20.webp"}
];

;
const bookmarks=(()=>{
  const translations={
    en:"Bookmarks|Add bookmark|Rename|My places|Editor's picks|Remove|Remove?|Close|Already saved|Could not save. Check browser storage.|Bookmark saved",
    ru:"Закладки|Добавить закладку|Переименовать|Мои места|Подборка|Удалить|Удалить?|Закрыть|Уже сохранено|Не удалось сохранить. Проверьте хранилище браузера.|Закладка сохранена",
    es:"Marcadores|Añadir marcador|Renombrar|Mis lugares|Selección|Eliminar|¿Eliminar?|Cerrar|Ya guardado|No se pudo guardar. Revisa el almacenamiento del navegador.|Marcador guardado",
    fr:"Favoris|Ajouter aux favoris|Renommer|Mes lieux|Sélection|Supprimer|Supprimer ?|Fermer|Déjà enregistré|Échec de l’enregistrement. Vérifiez le stockage du navigateur.|Favori enregistré",
    de:"Lesezeichen|Lesezeichen hinzufügen|Umbenennen|Meine Orte|Auswahl|Entfernen|Entfernen?|Schließen|Schon gespeichert|Speichern fehlgeschlagen. Prüfe den Browserspeicher.|Lesezeichen gespeichert",
    pt:"Favoritos|Adicionar aos favoritos|Renomear|Meus lugares|Seleção|Excluir|Excluir?|Fechar|Já salvo|Não foi possível salvar. Verifique o armazenamento do navegador.|Favorito salvo",
    zh:"书签|添加书签|重命名|我的收藏|精选|删除|确认删除？|关闭|已保存|无法保存，请检查浏览器存储空间。|书签已保存",
    ja:"ブックマーク|ブックマークに追加|名前を変更|お気に入り|おすすめ|削除|削除しますか？|閉じる|保存済み|保存できません。ブラウザのストレージを確認してください。|保存しました",
    hi:"बुकमार्क|बुकमार्क जोड़ें|नाम बदलें|मेरी जगहें|चुनिंदा जगहें|हटाएँ|हटाएँ?|बंद करें|पहले से सहेजा है|सहेजा नहीं जा सका। ब्राउज़र का स्टोरेज जाँचें।|बुकमार्क सहेजा गया",
    ar:"الإشارات المرجعية|إضافة إشارة مرجعية|تغيير الاسم|أماكني|مختارات|حذف|حذف؟|إغلاق|محفوظ بالفعل|تعذر الحفظ. تحقق من مساحة التخزين في المتصفح.|تم الحفظ"
  };
  const key="endlessbrot.bookmarks.v1";
  const get=id=>document.getElementById(id);
  const panel=get("library"), status=get("pin-status");
  const collection=panel.querySelector(".collection");
  let labels, resume=false, active=null;

  function localize(code) {
    labels=translations[code].split("|");
    const [title,save,,mine,picks,,,close]=labels;
    get("library-title").textContent=title;
    get("personal").textContent=mine;
    get("featured").textContent=picks;
    for(const [id,text] of [["pins",title+" (B)"],["dismiss",close],["save-pin",save]]) {
      get(id).title=text;
      get(id).setAttribute("aria-label",text);
    }
    Object.assign(languages[code],{pinSaved:labels[10],pinExists:labels[8],pinError:labels[9]});
  }

  function read() {
    const rows=JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(rows) || !rows.every(row=>row && typeof row.id==="string" &&
        typeof row.name==="string" && typeof row.preview==="string" &&
        /^data:image\/(webp|png|jpeg);base64,/.test(row.preview))) throw Error("Bookmarks");
    return rows;
  }
  function change(update) {
    try {
      const rows=update(read());
      if (!rows) return;
      localStorage.setItem(key,JSON.stringify(rows));
      status.textContent="";
      if (panel.open) personal(rows);
      else notice("pinSaved");
    } catch {
      if (panel.open) status.textContent=labels[9];
      else notice("pinError");
    }
  }
  function select(id) {
    active=id;
    for(const card of panel.querySelectorAll(".place")) {
      card.setAttribute("aria-current",String(card.dataset.position===active));
    }
  }
  function open(id) {
    if (!sharedView(id)) { panel.close(); return; }
    resume=false;
    marker.hidden=true;
    status.textContent="";
    select(id);
    // Keep the address in sync even when a visitor arrived via another frame.
    if (document.body.dataset.root && /^https?:$/.test(location.protocol)) {
      try {
        const frame=Position.share(zoom,motion.fraction,motion.rate,theme);
        frameAddress(frame);
      } catch {
        history.replaceState({frame:id},"",location.origin+"/"===sharePrefix ? "/" : location.pathname);
      }
    }
    if (innerWidth<760) panel.close();
  }
  function tile(row,index,own) {
    const box=document.createElement("div");
    const card=document.createElement("button");
    const img=new Image();
    const label=document.createElement("span");
    card.className="place";
    card.dataset.position=row.id;
    card.setAttribute("aria-current",String(active===row.id));
    img.alt="";
    img.loading="lazy";
    img.src=own ? row.preview : (document.body.dataset.root || "")+row.file;
    label.dir="auto";
    if (own) {
      label.textContent=row.name;
    } else {
      const power=document.createElement("sup");
      power.textContent=row.depth.toLocaleString(language.value,{useGrouping:false});
      label.dir="ltr";
      label.append("2",power,"×");
    }
    card.title=label.textContent;
    card.onclick=()=>withLoader(()=>{ if (panel.open) open(row.id); });
    card.append(img,label);
    box.append(card);
    if (own) {
      const rename=document.createElement("button");
      rename.className="rename";
      rename.title=labels[2];
      rename.setAttribute("aria-label",labels[2]+" · "+row.name);
      rename.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 12-12 4 4-12 12-5 1zM14 6l4 4"/></svg>';
      rename.onclick=()=>{
        const field=document.createElement("input");
        field.className="pin-name";
        field.maxLength=60;
        field.dir="auto";
        field.value=row.name;
        field.setAttribute("aria-label",labels[2]);
        field.onkeydown=e=>{
          if (e.isComposing || !["Enter","Escape"].includes(e.key)) return;
          e.preventDefault();
          if (e.key==="Escape") field.value=row.name;
          field.blur();
        };
        field.onblur=()=>{
          const name=field.value.trim();
          field.remove();
          if (name && name!==row.name)
            change(rows=>rows.map(item=>item.id===row.id ? {...item,name} : item));
        };
        box.append(field);
        field.select();
        field.focus();
      };
      box.append(rename);
      const remove=document.createElement("button");
      remove.className="erase";
      remove.title=labels[5];
      remove.setAttribute("aria-label",labels[5]+" · "+label.textContent);
      remove.textContent="×";
      remove.onblur=()=>{ remove.textContent="×"; };
      remove.onclick=()=>{
        if (remove.textContent==="×") {
          remove.focus();
          remove.textContent=labels[6];
          return;
        }
        change(rows=>rows.filter(item=>item.id!==row.id));
      };
      box.append(remove);
    } else {
      const number=document.createElement("small");
      number.textContent=String(index+1).padStart(2,"0");
      card.prepend(number);
    }
    return box;
  }
  function personal(rows) {
    get("personal").hidden=!rows.length;
    get("mine").replaceChildren(...rows.map((row,i)=>tile(row,i,true)));
  }
  function refresh() {
    try { personal(read()); }
    catch { personal([]); status.textContent=labels[9]; }
  }
  window.addEventListener("storage",event=>{
    if (panel.open && (!event.key || event.key===key)) refresh();
  });
  get("save-pin").onclick=()=>withLoader(()=>{
    if (jumping) { notice("wait"); return; }
    if (!zoom || lost) return;
    let id;
    try { id=Position.encode(zoom,motion.fraction,motion.rate,theme); }
    catch { notice('pinError'); return; }
    change(rows=>{
      if (rows.some(row=>row.id===id)) { notice("pinExists"); return; }
      // WebGL's default drawing buffer is only valid during the draw task.
      const thumb=document.createElement("canvas");
      thumb.width=224;
      thumb.height=126;
      const ctx=thumb.getContext("2d");
      paint();
      const scale=Math.max(thumb.width/canvas.width,thumb.height/canvas.height);
      const w=canvas.width*scale,h=canvas.height*scale;
      ctx.drawImage(canvas,(thumb.width-w)/2,(thumb.height-h)/2,w,h);
      const [m,e]=motion.label(zoom.depth);
      const name=e ? m+"^"+e+"×" : m;
      return [{id,name,preview:thumb.toDataURL("image/webp",.78)},...rows];
    });
    collection.scrollTop=0;
  });
  get("pins").onclick=()=>{
    if (jumping) { notice("wait"); return; }
    if (!zoom || lost || !get("invalid").hidden) return;
    clearTimeout(clickTimer);
    resume=playing;
    if (playing) playback(false);
    status.textContent="";
    try { active=Position.encode(zoom,motion.fraction,motion.rate,theme); }
    catch { active=null; }
    refresh();
    get("picks").replaceChildren(...places.map((row,i)=>tile(row,i,false)));
    panel.showModal();
    if (resume) collection.scrollTop=0;
  };
  get("dismiss").onclick=()=>panel.close();
  panel.onclick=event=>{
    if (event.target!==panel) return;
    const r=panel.getBoundingClientRect();
    if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)
      panel.close();
  };
  panel.onkeydown=event=>{
    event.stopPropagation();
    if (event.code==="KeyB" && event.target.tagName!=="INPUT" && !event.repeat) panel.close();
  };
  panel.onclose=()=>{ if (resume && !lost) playback(true); };
  return {localize};
})();

;
// The static site and live language switch use the same copy.
const guides = {
  en: [
    "Mandelbrot Set Explorer – Interactive Fractal Zoom",
    "Explore the Mandelbrot set online. Steer a continuous deep zoom, hear the patterns as ambient music and share an exact frame. No installation required.",
    "Explore the Mandelbrot set", "Guide", "Close",
    "Pick a frame below and press ▶. Click near a bright edge to steer, then watch the autopilot take over. Space pauses the zoom. Share copies a link that opens at the same magnification, on pause.",
    "Spiral", "Branching filaments", "Edge of a miniature",
    "What is the Mandelbrot set?",
    "Each pixel represents a complex number c. Start at zero, square the result and add c. Repeat. If the sequence stays bounded forever, c belongs to the set.",
    "Try c = −1. The orbit alternates between 0 and −1. For c = 1 it goes 0, 1, 2, 5, 26… Once the distance from zero exceeds 2, escape is certain.",
    "Where do the colours and music come from?",
    "Two neighbouring points can take very different numbers of steps to escape. These differences trace the coloured bands. Raise the volume to hear the same escape times shape the chords. Change the palette to see the bands in new colours while the harmony stays the same.",
    "How deep can you zoom?",
    "After 1,000 doublings, the view is about 10³⁰¹ times narrower. Endlessbrot tracks small offsets from a reference orbit and updates the reference as the camera moves. This lets the flight continue beyond ordinary floating-point precision. It follows a changing path along the boundary."
  ],
  ru: [
    "Множество Мандельброта онлайн — бесконечный зум",
    "Исследуйте фрактал Мандельброта в браузере. Направляйте полёт кликом, слушайте музыку узоров и делитесь ссылкой на точный кадр без установки приложения.",
    "Путешествие по множеству Мандельброта", "Как это работает", "Закрыть",
    "Выберите кадр и нажмите ▶. Кликните рядом со светлой границей, чтобы направить камеру. Дальше курс подхватит автопилот. Пробел ставит полёт на паузу. Кнопка «Поделиться» копирует ссылку на этот кадр с тем же масштабом.",
    "Спираль", "Ветвящиеся нити", "Край миниатюры",
    "Что такое множество Мандельброта?",
    "Каждому пикселю соответствует комплексное число c. Начните с нуля, возведите его в квадрат и прибавьте c. Повторяйте с полученным числом. Если последовательность навсегда остаётся ограниченной, точка c входит в множество.",
    "Попробуйте c = −1. Получится чередование 0 и −1. При c = 1 ряд другой — 0, 1, 2, 5, 26… Как только расстояние от нуля превысит 2, последовательность точно уйдёт в бесконечность.",
    "Откуда берутся цвет и музыка?",
    "Даже соседним точкам для выхода за границу радиуса 2 может потребоваться разное число шагов. Эти различия и рисуют цветные полосы. Прибавьте громкость, чтобы услышать, как от времени выхода зависят аккорды. Смените палитру — цвета изменятся, а гармония сохранится.",
    "Как работает бесконечное приближение?",
    "Через 1000 удвоений видимый участок сужается примерно в 10³⁰¹ раз. Endlessbrot вычисляет малые отклонения от опорной орбиты и обновляет её по мере движения камеры. Так можно продолжать полёт за пределами обычной точности чисел с плавающей запятой. Камера по пути меняет курс вдоль границы."
  ],
  es: [
    "Conjunto de Mandelbrot en línea – Zoom fractal interactivo",
    "Explora el conjunto de Mandelbrot en el navegador. Dirige el zoom, escucha la música de los patrones y comparte un enlace a la vista exacta.",
    "Explora el conjunto de Mandelbrot", "Guía", "Cerrar",
    "Elige una imagen y pulsa ▶. Haz clic cerca de un borde brillante para orientar la cámara. Luego el piloto automático retomará el control. Usa la barra espaciadora para pausar y Compartir para copiar un enlace a la vista en pausa.",
    "Espiral", "Filamentos ramificados", "Borde de una miniatura",
    "¿Qué es el conjunto de Mandelbrot?",
    "Cada píxel representa un número complejo c. Empieza en cero, eleva al cuadrado y suma c. Repite con el resultado. Si la sucesión permanece acotada para siempre, c pertenece al conjunto.",
    "Con c = −1 la órbita alterna entre 0 y −1. Con c = 1 obtenemos 0, 1, 2, 5, 26… Si la distancia al origen supera 2, la órbita escapará al infinito.",
    "¿De dónde salen los colores y la música?",
    "Dos puntos vecinos pueden tardar tiempos muy distintos en escapar. Esas diferencias dibujan las bandas de color. Sube el volumen para oír cómo esos tiempos determinan los acordes. La paleta cambia los colores y conserva la armonía.",
    "¿Hasta dónde llega el zoom?",
    "Tras duplicar el aumento 1000 veces, el campo visible es unas 10³⁰¹ veces más estrecho. Endlessbrot calcula pequeñas desviaciones de una órbita de referencia que se actualiza al avanzar por el borde. Así supera la precisión habitual de la coma flotante."
  ],
  fr: [
    "Ensemble de Mandelbrot – Zoom fractal interactif en ligne",
    "Explorez l’ensemble de Mandelbrot dans votre navigateur. Pilotez le zoom, écoutez les motifs et partagez un lien vers une vue précise.",
    "Explorer l’ensemble de Mandelbrot", "Guide", "Fermer",
    "Choisissez une image et appuyez sur ▶. Cliquez près d’un contour lumineux pour orienter la caméra. Le pilote automatique prendra le relais. La barre d’espace met le vol en pause. Le bouton de partage copie le lien vers cette vue en pause.",
    "Spirale", "Filaments ramifiés", "Bord d’une miniature",
    "Qu’est-ce que l’ensemble de Mandelbrot ?",
    "Chaque pixel représente un nombre complexe c. Partez de zéro, élevez au carré et ajoutez c. Recommencez avec le résultat. Si la suite reste bornée indéfiniment, c appartient à l’ensemble.",
    "Avec c = −1, l’orbite alterne entre 0 et −1. Avec c = 1, on obtient 0, 1, 2, 5, 26… Dès que la distance à l’origine dépasse 2, l’orbite s’échappe vers l’infini.",
    "D’où viennent les couleurs et la musique ?",
    "Deux points voisins peuvent mettre des temps très différents à s’échapper. Ces écarts dessinent les bandes colorées. Montez le volume pour entendre les accords issus de ces mêmes durées. La palette change les couleurs sans modifier l’harmonie.",
    "Jusqu’où peut-on zoomer ?",
    "Après 1 000 doublements, le champ visible est environ 10³⁰¹ fois plus étroit. Endlessbrot calcule de petits écarts par rapport à une orbite de référence renouvelée au fil du trajet le long du contour. Le zoom dépasse ainsi la précision habituelle des nombres à virgule flottante."
  ],
  de: [
    "Mandelbrot-Menge erkunden – Interaktiver Fraktal-Zoom",
    "Erkunde die Mandelbrot-Menge im Browser. Steuere den Zoom, höre die Muster als Musik und teile einen Link zum genauen Bildausschnitt.",
    "Die Mandelbrot-Menge erkunden", "Anleitung", "Schließen",
    "Wähle ein Bild und drücke ▶. Klicke nahe einer hellen Kante, um die Kamera zu lenken. Danach übernimmt der Autopilot. Die Leertaste pausiert den Flug. Mit Teilen kopierst du einen Link zur pausierten Ansicht.",
    "Spirale", "Verzweigte Fäden", "Rand einer Miniatur",
    "Was ist die Mandelbrot-Menge?",
    "Jeder Bildpunkt steht für eine komplexe Zahl c. Beginne bei null, quadriere den Wert und addiere c. Wiederhole das mit dem Ergebnis. Bleibt die Folge für immer beschränkt, gehört c zur Menge.",
    "Bei c = −1 wechselt die Folge zwischen 0 und −1. Bei c = 1 ergibt sich 0, 1, 2, 5, 26… Sobald der Abstand vom Ursprung größer als 2 ist, wächst er ins Unendliche.",
    "Wie entstehen Farben und Musik?",
    "Benachbarte Punkte brauchen oft sehr unterschiedlich viele Schritte, um zu entkommen. Daraus entstehen Farbbänder. Erhöhe die Lautstärke, um die daraus gebildeten Akkorde zu hören. Die Palette ändert die Farben und lässt die Harmonie bestehen.",
    "Wie tief geht der Zoom?",
    "Nach 1000 Verdopplungen ist der Ausschnitt etwa 10³⁰¹ Mal schmaler. Endlessbrot berechnet kleine Abweichungen von einer Referenzbahn und erneuert diese auf dem Weg am Rand entlang. So geht der Zoom über die übliche Gleitkommagenauigkeit hinaus."
  ],
  pt: [
    "Conjunto de Mandelbrot online – Zoom fractal interativo",
    "Explore o conjunto de Mandelbrot no navegador. Controle o zoom, ouça os padrões em forma de música e compartilhe um link para a imagem exata.",
    "Explore o conjunto de Mandelbrot", "Guia", "Fechar",
    "Escolha uma imagem e pressione ▶. Clique perto de uma borda iluminada para guiar a câmera. Depois o piloto automático assume. A barra de espaço pausa o voo. Compartilhar copia o link para a imagem em pausa.",
    "Espiral", "Filamentos ramificados", "Borda de uma miniatura",
    "O que é o conjunto de Mandelbrot?",
    "Cada pixel representa um número complexo c. Comece em zero, eleve ao quadrado e some c. Repita com o resultado. Se a sequência permanecer limitada para sempre, c pertence ao conjunto.",
    "Para c = −1, a órbita alterna entre 0 e −1. Para c = 1, temos 0, 1, 2, 5, 26… Se a distância até a origem ultrapassar 2, a órbita escapará para o infinito.",
    "De onde vêm as cores e a música?",
    "Pontos vizinhos podem levar tempos muito diferentes para escapar. Essas diferenças formam faixas coloridas. Aumente o volume para ouvir como os mesmos tempos definem os acordes. Trocar a paleta mantém a harmonia.",
    "Qual é o alcance do zoom?",
    "Após 1000 duplicações, a área visível fica cerca de 10³⁰¹ vezes mais estreita. Endlessbrot calcula pequenos desvios de uma órbita de referência que se renova ao longo da borda. Assim, o zoom supera a precisão habitual dos números de ponto flutuante."
  ],
  zh: [
    "曼德博集合在线探索器 – 交互式分形无限放大",
    "在浏览器中探索曼德博集合。点击分形边缘引导镜头，聆听图案生成的音乐，用链接分享当前画面和放大倍数。",
    "探索曼德博集合", "使用指南", "关闭",
    "选择下方画面并按 ▶。点击明亮的边缘附近即可改变方向，随后镜头会继续自动导航。按空格键暂停。点击分享即可复制链接，对方打开时会看到相同的暂停画面。",
    "螺旋", "分叉的细丝", "微缩副本的边缘",
    "什么是曼德博集合？",
    "每个像素对应一个复数 c。从零开始，将当前值平方再加上 c，反复进行。如果这个序列始终有界，c 就属于曼德博集合。",
    "当 c = −1 时，数值在 0 和 −1 之间交替。当 c = 1 时，序列为 0、1、2、5、26……一旦到原点的距离超过 2，轨道就一定会逃向无穷远。",
    "颜色和音乐是怎么产生的？",
    "即使是相邻的点，逃逸所需的迭代次数也可能相差很大。这些差异形成了彩色条带。调高音量，就能听到由逃逸时间决定的和弦。切换调色板会改变颜色，和声则保持不变。",
    "能放大多少倍？",
    "连续放大一千次，每次放大两倍，视野宽度将缩小到原来的约 10³⁰¹ 分之一。Endlessbrot 计算相对于参考轨道的微小偏差，并沿着边界移动时更新参考轨道，从而突破普通浮点数的精度限制。"
  ],
  ja: [
    "マンデルブロ集合を探索 – フラクタルの無限ズーム",
    "ブラウザでマンデルブロ集合を拡大。クリックで進路を変え、模様から生まれる音楽を聴きながら、好きな場所を同じ倍率で共有できます。",
    "マンデルブロ集合を旅する", "使い方", "閉じる",
    "下の画像を選び、▶ を押してください。明るい輪郭の近くをクリックすると進路が変わり、その後は自動操縦に戻ります。スペースキーで一時停止できます。共有リンクを開くと同じ画面が停止した状態で表示されます。",
    "らせん", "枝分かれする糸", "小さな複製の縁",
    "マンデルブロ集合とは？",
    "各ピクセルは複素数 c を表します。ゼロから始めて、値を二乗して c を加える操作を繰り返します。この数列がいつまでも有界なら、c は集合に属します。",
    "c = −1 なら 0 と −1 が交互に現れます。c = 1 なら 0、1、2、5、26… と続きます。原点からの距離が一度でも 2 を超えると、無限遠に発散します。",
    "色や音楽の仕組みは？",
    "隣り合う点でも発散が判明するまでの回数は大きく異なります。その差が色の帯を描きます。音量を上げると、同じ脱出時間から生まれた和音が聞こえます。配色を変えても和音は変わりません。",
    "どこまで拡大できる？",
    "倍率を 1,000 回倍にすると、視野の幅は元のおよそ 10³⁰¹ 分の 1 になります。Endlessbrot は基準軌道からの微小なずれを計算し、境界に沿って進むたびに基準を更新します。これにより通常の浮動小数点精度を超えて拡大できます。"
  ],
  hi: [
    "मैंडलब्रॉट समुच्चय – ऑनलाइन फ़्रैक्टल ज़ूम",
    "ब्राउज़र में मैंडलब्रॉट समुच्चय देखें। क्लिक से ज़ूम की दिशा चुनें, आकृतियों से बना संगीत सुनें और उसी दृश्य का लिंक साझा करें।",
    "मैंडलब्रॉट समुच्चय की सैर", "गाइड", "बंद करें",
    "नीचे कोई चित्र चुनें और ▶ दबाएँ। दिशा बदलने के लिए चमकते किनारे के पास क्लिक करें। आगे की राह ऑटोपायलट चुनेगा। स्पेस दबाकर रुकें। साझा किया गया लिंक उसी दृश्य पर रुका हुआ खुलेगा।",
    "सर्पिल", "शाखाओं जैसे तंतु", "छोटी प्रतिकृति का किनारा",
    "मैंडलब्रॉट समुच्चय क्या है?",
    "हर पिक्सेल एक सम्मिश्र संख्या c को दर्शाता है। शून्य से शुरू करें, संख्या का वर्ग करें और उसमें c जोड़ें। मिले हुए मान के साथ यही दोहराएँ। अगर अनुक्रम हमेशा परिबद्ध रहता है, तो c इस समुच्चय में है।",
    "c = −1 पर मान बारी-बारी से 0 और −1 होते हैं। c = 1 पर क्रम है 0, 1, 2, 5, 26… मूल बिंदु से दूरी 2 से ज़्यादा होते ही तय हो जाता है कि अनुक्रम अनंत की ओर जाएगा।",
    "रंग और संगीत कैसे बनते हैं?",
    "पास के दो बिंदुओं को बाहर निकलने में अलग-अलग संख्या में कदम लग सकते हैं। यही अंतर रंगीन पट्टियाँ बनाता है। आवाज़ बढ़ाकर सुनें कि इसी समय से सुरों के समूह कैसे बनते हैं। पैलेट बदलने पर रंग बदलते हैं और सुर वही रहते हैं।",
    "कितना ज़ूम कर सकते हैं?",
    "एक हज़ार बार ज़ूम दोगुना करने पर दृश्य की चौड़ाई लगभग 10³⁰¹ गुना कम हो जाती है। Endlessbrot एक संदर्भ कक्षा से छोटे अंतर गिनता है और सीमा पर आगे बढ़ते हुए संदर्भ को बदलता है। इससे सामान्य फ़्लोटिंग-पॉइंट की सटीकता से आगे भी ज़ूम चलता रहता है।"
  ],
  ar: [
    "مجموعة ماندلبروت – تكبير تفاعلي للفراكتال",
    "استكشف مجموعة ماندلبروت في المتصفح. وجّه التكبير بنقرة واستمع إلى موسيقى الأشكال وشارك رابطًا يفتح المشهد نفسه.",
    "رحلة في مجموعة ماندلبروت", "الدليل", "إغلاق",
    "اختر صورة واضغط على ▶. انقر قرب حافة مضيئة لتوجيه الكاميرا ثم يتولى الطيار الآلي القيادة. يوقف مفتاح المسافة الرحلة مؤقتًا. ينسخ زر المشاركة رابطًا يفتح المشهد نفسه في وضع التوقف.",
    "لولب", "خيوط متفرعة", "حافة نسخة مصغرة",
    "ما مجموعة ماندلبروت؟",
    "تمثل كل نقطة عددًا مركبًا c. ابدأ بالصفر ثم ربّع القيمة وأضف c وكرر العملية. إذا بقيت المتتالية محدودة إلى الأبد فإن c ينتمي إلى المجموعة.",
    "عندما يكون c = −1 تتناوب القيم بين الصفر وسالب واحد. وعندما يكون c = 1 نحصل على 0، 1، 2، 5، 26… ما إن تتجاوز المسافة عن نقطة الأصل 2 حتى يصبح التباعد إلى ما لا نهاية مؤكدًا.",
    "من أين تأتي الألوان والموسيقى؟",
    "قد تحتاج نقطتان متجاورتان إلى عدد مختلف جدًا من الخطوات للإفلات. ترسم هذه الفروق أشرطة الألوان. ارفع الصوت لتسمع كيف تحدد أزمنة الإفلات التآلفات الموسيقية. تتغير الألوان عند تبديل لوحة الألوان ويبقى التناغم كما هو.",
    "إلى أي مدى يمكن التكبير؟",
    "بعد مضاعفة التكبير ألف مرة يصغر عرض المشهد بنحو 10³⁰¹ مرة. يحسب Endlessbrot فروقًا صغيرة عن مدار مرجعي يتجدد مع حركة الكاميرا على طول الحافة. يسمح ذلك بتجاوز حدود دقة الفاصلة العائمة المعتادة."
  ]
};

const scenes=[
  ["spiral","2YHIjjE8jBcQJFAYj"],
  ["branches","2KAOiqhUlBcQJFLKj"],
  ["boundary","2whzjXRYrBcQJFHQv"]
];
function article(code,root) {
  const [, ,heading, ,close,how,spiral,branches,edge,what,definition,example,
    colour,music,depth,precision]=guides[code];
  const cards=scenes.map(([name,id],i)=>{
    const label=[spiral,branches,edge][i];
    return `<a href="?p=${id}"><img width="1200" height="630" loading="lazy"
      src="${root}${name}.jpg" alt="${label}"><span>${label} ↗</span></a>`;
  });
  const links=Object.entries(languages).map(([lang,dict])=>
    `<a lang="${lang}" dir="auto" href="${root}${lang==="en"?"":lang+"/"}">${dict.name}</a>`);
  return `<form method="dialog"><button aria-label="${close}">×</button></form>
    <h1 id="guide-title">${heading}</h1>
    <p>${how}</p><div class="scenes">${cards.join("")}</div>
    <h2>${what}</h2><p>${definition}</p>
    <div class="formula" dir="ltr">z₀ = 0 &nbsp; · &nbsp; zₙ₊₁ = zₙ² + c</div>
    <p>${example}</p><h2>${colour}</h2><p>${music}</p>
    <h2>${depth}</h2><p>${precision}</p><footer>${links.join(" ")}</footer>`;
}

;
const guide=document.getElementById("guide");
const book=document.getElementById("book");
const pathToRoot=document.body.dataset.root || "./";
let resumeFlight=false;

function guideLanguage(code) {
  const [title,,,label]=guides[code];
  document.title=title+" | Endlessbrot by watooh";
  book.title=label;
  book.setAttribute("aria-label",label);
  if (guide.lang!==code) {
    guide.innerHTML=article(code,pathToRoot);
    guide.lang=code;
  }
}
book.onclick=()=>{
  if (jumping) { notice("wait"); return; }
  clearTimeout(clickTimer);
  resumeFlight=playing;
  if (playing) playback(false);
  guide.showModal();
  guide.scrollTop=0;
};
guide.onclose=()=>{
  if (resumeFlight && !lost) playback(true);
};
guide.onclick=event=>{
  if (event.target!==guide) return;
  const r=guide.getBoundingClientRect();
  if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)
    guide.close();
};
guide.onkeydown=event=>event.stopPropagation();

guide.addEventListener("click",event=>{
  const link=event.target.closest("footer a");
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    try { localStorage.setItem("endlessbrot.language",link.lang); } catch {}
  }
});

;
// Switch only after the new preview service has passed its public checks.
const sharePrefix="https://endlessbrot.watooh.ru/";
if(typeof module!=="undefined") module.exports=sharePrefix;

;
"use strict";
const element = id => document.getElementById(id);
const canvas = document.querySelector("canvas");
const controls = document.querySelector("nav");
const routeHistory = [];
const motion = new Motion();
const flight = new FlightHistory();
const tail = Pilot.renderTail;
let renderer, zoom, timer, maxSize, noticeTimer;
let request = 0, theme = Number(document.body.dataset.theme), playing = false, lost = false, jumping = 0;
let screenWidth = 0, screenHeight = 0, preparing = false;

const loader=element("loader");
let jumpWorker=null, jumpTotal=0, tasks=0;
function loading() {
  const busy=!!(jumping || preparing || tasks) && !lost;
  if (loader.hidden===busy) {
    loader.hidden=!busy;
    canvas.setAttribute("aria-busy",String(busy));
  }
  if (!busy) return;
  const percent=jumping ? " "+Math.floor(100*(1-jumping/jumpTotal))+"%" : "…";
  const message=words.loading+percent;
  if (loader.firstElementChild.textContent!==message) loader.firstElementChild.textContent=message;
}

// Give the browser a chance to composite the indicator before a synchronous
// operation such as a WebGL readback. Keep the camera still until it returns.
async function withLoader(action) {
  tasks++;
  loading();
  try {
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    if (!lost) await action();
  } finally {
    tasks--;
    motion.previous=null;
    loading();
  }
}

const volume=element("volume");
let ambience, suspendTimer, nextSound=0, lastVolume=45;
function updateLevel() {
  const level=volume.value+"%";
  volume.parentElement.dataset.muted=String(!volume.valueAsNumber);
  volume.style.setProperty("--level",level);
  volume.setAttribute("aria-valuetext",level);
  element("level").textContent=level;
}
volume.value=0;
updateLevel();
function audioLevel() { return (volume.valueAsNumber/100)**1.5; }

function soundFailed() {
  volume.value=0;
  updateLevel();
  ambience?.context.close().catch(()=>{});
  ambience=null;
  notice("silent");
}

function syncSound() {
  if (!ambience) return;
  clearTimeout(suspendTimer);
  const audible=volume.valueAsNumber && playing && !document.hidden && !jumping && !lost;
  if (audible) {
    ambience.context.resume().catch(soundFailed);
    nextSound=0;
  } else {
    ambience.volume(0);
    suspendTimer=setTimeout(()=>ambience?.context.suspend().catch(()=>{}),450);
  }
}

function applyVolume() {
  const wasMuted=volume.parentElement.dataset.muted==="true";
  updateLevel();
  try {
    if (volume.valueAsNumber) {
      lastVolume=volume.valueAsNumber;
      ambience ??= new Ambience(new AudioContext());
      if (wasMuted) {
        syncSound();
        if (!playing) notice("listen");
      } else if (playing && !jumping && !lost && !document.hidden) {
        ambience.volume(audioLevel());
      }
    } else {
      syncSound();
      if (noticeKey==="listen") { noticeKey=null; element("notice").textContent=""; }
    }
    show();
  } catch { soundFailed(); }
}
volume.oninput=applyVolume;
volume.onfocus=volume.onblur=show;
volume.onchange=()=>{ if (volume.matches(":focus") && !volume.matches(":focus-visible")) volume.blur(); };

function show() {
  clearTimeout(timer);
  document.body.classList.remove("idle");
  if (playing) timer = setTimeout(() => {
    if (!languageMenu.hidden || document.activeElement===volume) return;
    if (!document.hasFocus() || !controls.matches(":hover, :focus-within") && document.activeElement!==language) {
      document.body.classList.add("idle");
    }
  }, 3500);
}

function label() {
  const back=element("rewind"), disabled=!!jumping || !flight.available(motion.fraction);
  if (back.disabled!==disabled) back.disabled=disabled;
  if (document.body.classList.contains("idle")) return;
  const [mantissa, exponent] = motion.label(zoom.depth);
  const m = element("mantissa"), e = element("exponent");
  if (m.textContent !== mantissa) m.textContent = mantissa;
  if (e.textContent !== exponent) e.textContent = exponent;
}

function paint(progressive=false) {
  if (!zoom || !renderer || lost) return;
  const w = Math.max(1, Math.round(screenWidth));
  const h = Math.max(1, Math.round(screenHeight));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  try {
    preparing=renderer.draw(zoom, motion.fraction, theme,progressive)===false;
    loading();
    if (preparing) return;
  } catch (error) {
    if (!(renderer instanceof ZoomCache) || !(error instanceof GridUnavailable)) throw error;
    preparing=false;
    loading();
    renderer.dispose();
    renderer=new FractalRenderer(canvas,tail);
    renderer.draw(zoom,motion.fraction,theme);
  }
  if (!marker.hidden) placeMarker();
  label();
}

function resize(progressive=false) {
  if (!renderer || lost) return;
  const dpi = Math.min(devicePixelRatio, maxSize[0] / Math.max(1, innerWidth),
                       maxSize[1] / Math.max(1, innerHeight));
  screenWidth = innerWidth * dpi;
  screenHeight = innerHeight * dpi;
  paint(progressive===true);
}

function newRoute() {
  // Keep the current view until a new target has passed all numeric checks.
  for (let attempt = 0; attempt < 4; attempt++) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    try {
      const route = seed%4 ? Director.pick(seed, "auto", routeHistory) : MandelOrbit.choose(seed);
      zoom = new Pilot.Camera(route, tail, 0, true);
      routeHistory.push({kind:route.landmark?.kind, anchor:route.anchor, center:route.center});
      if (routeHistory.length > 16) routeHistory.shift();
      cancelJump();
      flight.reset(0);
      motion.fraction = 0;
      motion.previous = null;
      return;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

// The same planner runs in a blob worker even in the standalone file.
// A seek, restart or synchronous turn invalidates the outstanding prediction.
let scoutWorker, pending, forecast, serial = 0;
function disableWorker() {
  scoutWorker?.terminate();
  scoutWorker = null;
  pending = null;
}

function scoutAhead() {
  if (zoom.choice !== null) return;
  if (scoutWorker === undefined) {
    const code = [
      createOrbit.toString(), createPilot.toString(),
      "const pilot=createPilot(createOrbit());",
      "onmessage=({data})=>postMessage(data.predictMask ?",
      "  {id:data.id,mask:pilot.interiorMask(data.q)} : {id:data.id,choice:pilot.study(data)});"
    ].join("\n");
    const url = URL.createObjectURL(new Blob([code], {type:"text/javascript"}));
    try {
      scoutWorker = new Worker(url);
      scoutWorker.onerror = disableWorker;
      scoutWorker.onmessage = ({data}) => {
        if ("mask" in data) {
          if (forecast?.id===data.id && forecast.camera===zoom && !jumping) {
            renderer.forecast={...forecast,mask:data.mask};
          }
          return;
        }
        if (pending?.id !== data.id) return;
        if (pending.camera === zoom && pending.depth === zoom.nextTurn && !jumping) {
          zoom.choice = data.choice;
        }
        pending = null;
      };
    } catch {
      disableWorker();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (!scoutWorker) return zoom.scout();
  const depth = zoom.nextTurn;
  if (pending?.camera === zoom && pending.depth === depth) return;
  const q = Pilot.predict(zoom, Number(depth - zoom.depth));
  pending = {camera:zoom, depth, id:++serial};
  scoutWorker.postMessage({id:serial, q, seed:zoom.seed, depth, memory:zoom.memory});
}

// Project one doubling ahead only while the same reference is valid.
// The renderer computes the same mask locally after seeks or late replies.
function forecastMask() {
  const depth=zoom.depth+1n, revision=zoom.stream.revision;
  // The cached view can cross a doubling before the first new grid starts.
  // Keep the worker's mask until the renderer has consumed it.
  if (!scoutWorker || renderer.depth!==zoom.depth || depth>=zoom.nextTurn) return;
  if (forecast?.camera===zoom && forecast.depth===depth && forecast.revision===revision) return;
  forecast={camera:zoom,depth,revision,id:++serial};
  scoutWorker.postMessage({id:serial,predictMask:true,q:Pilot.predict(zoom,1)});
}

function frame(now) {
  request = 0;
  if (document.hidden || lost) return;
  if (jumpWorker) return;
  if (tasks || renderer.busy?.(now)) {
    request=requestAnimationFrame(frame);
    return;
  }
  if (preparing) {
    paint(true);
    if (preparing || playing || jumping) request=requestAnimationFrame(frame);
    return;
  }
  if (jumping) {
    // Keep input responsive during long, explicitly requested seeks.
    const until = performance.now() + 5;
    do {
      const count = Math.min(256, jumping);
      zoom.jump(count, count===jumping);
      jumping -= count;
    } while (jumping && performance.now() < until);
    loading();
    if (jumping) {
      request = requestAnimationFrame(frame);
      return;
    }
    syncSound();
    if (!playing) { paint(); return; }
  }
  if (!playing) return;
  motion.step(zoom, now, flight, true);
  if (ambience && volume.valueAsNumber && now>=nextSound) {
    try {
      ambience.update(soundField(zoom,motion.fraction));
      if (!nextSound) ambience.volume(audioLevel());
      nextSound=now+100;
    } catch { soundFailed(); }
  }
  scoutAhead();
  paint();
  forecastMask();
  request = requestAnimationFrame(frame);
}

function syncAnimation() {
  syncSound();
  if (request) cancelAnimationFrame(request);
  request = 0;
  motion.previous = null;
  if (!zoom || !renderer || document.hidden || lost) return;
  if (preparing || playing || jumping) request = requestAnimationFrame(frame);
  else paint();
}

function changeSpeed(factor) {
  motion.rate = Math.max(.0625, Math.min(8, motion.rate * factor));
  element("slower").disabled = motion.rate <= .0625;
  element("faster").disabled = motion.rate >= 8;
  element("speed").textContent = words.speed.replace("{n}", (1 / motion.rate).toLocaleString(language.value));
}

function resumeView() {
  if (!zoom?.stream.forward) return true;
  const before=flight.copy(zoom);
  if (zoom.resume(motion.fraction)) {
    flight.save(before,motion.fraction,motion.fraction);
    return true;
  }
  notice("miss");
  return false;
}

function rewind(fast) {
  if (jumping || lost || !flight.available(motion.fraction)) return;
  clearTimeout(clickTimer);
  marker.hidden=true;
  pending=forecast=null;
  const past=flight.back(zoom,motion.fraction,fast ? 4 : .5);
  zoom=past.camera;
  motion.fraction=past.fraction;
  playback(false);
}

function cancelJump() {
  jumpWorker?.terminate();
  jumpWorker=null;
  jumping=0;
  loading();
}

// Run on a private camera. No intermediate depth is ever presented.
function computeJump() {
  const orbit=createOrbit(), pilot=createPilot(orbit);
  onmessage=({data:{camera,total}})=>{
    Object.setPrototypeOf(camera,pilot.Camera.prototype);
    Object.setPrototypeOf(camera.stream,orbit.Stream.prototype);
    let remaining=total, reported=performance.now();
    while (remaining) {
      const count=Math.min(4096,remaining);
      camera.jump(count,count===remaining);
      remaining-=count;
      if (remaining && performance.now()-reported>=80) {
        postMessage({remaining});
        reported=performance.now();
      }
    }
    postMessage({camera});
  };
}

function startJump() {
  const source=[createOrbit.toString(),createPilot.toString(),"("+computeJump.toString()+")()"];
  const url=URL.createObjectURL(new Blob([source.join("\n")],{type:"text/javascript"}));
  function fallback() {
    jumpWorker?.terminate();
    jumpWorker=null;
    jumping=jumpTotal;
    syncAnimation();
  }
  try {
    const worker=jumpWorker=new Worker(url);
    worker.onerror=worker.onmessageerror=()=>{ if (jumpWorker===worker) fallback(); };
    worker.onmessage=({data})=>{
      if (worker!==jumpWorker) return;
      if (data.remaining) {
        jumping=data.remaining;
        loading();
        return;
      }
      data.camera.stream.route=zoom.stream.route;
      zoom=Object.setPrototypeOf(data.camera,Pilot.Camera.prototype);
      Object.setPrototypeOf(zoom.stream,MandelOrbit.Stream.prototype);
      cancelJump();
      syncAnimation();
    };
    // Landing orbits no longer consult the procedural route. Its generators
    // cannot be cloned into a worker, so leave them on the original camera.
    const stream={...zoom.stream,route:null};
    worker.postMessage({camera:{...zoom,stream,plan:null,choice:null},total:jumpTotal});
  } catch {
    fallback();
  } finally { URL.revokeObjectURL(url); }
}

function skip(million) {
  if (jumping || lost || !resumeView()) return;
  pending = null;
  flight.save(flight.copy(zoom),motion.fraction,motion.fraction,true);
  jumping = jumpTotal = million ? 1_000_000 : 4096;
  loading();
  startJump();
  syncAnimation();
}

function setAction(id, name, key) {
  element(id).setAttribute("aria-label", name);
  element(id).title = name + " (" + key + ")";
}

const language=element("language"), languageMenu=element("languages");
let words, noticeKey, errorKey;
for (const [code,dict] of Object.entries(languages)) {
  const option=document.createElement("button");
  option.setAttribute("role","menuitemradio");
  option.tabIndex=-1;
  option.value=code;
  const name=document.createElement("bdi");
  name.lang=code;
  name.textContent=dict.name;
  option.append(name);
  languageMenu.append(option);
}

function localize(code) {
  if (!Object.hasOwn(languages,code)) code="en";
  words=languages[code];
  bookmarks.localize(code);
  guideLanguage(code);
  language.value=code;
  for (const option of languageMenu.children) option.setAttribute("aria-checked",String(option.value===code));
  document.documentElement.lang=code;
  document.documentElement.dir=code==="ar" ? "rtl" : "ltr";
  element("locale-code").textContent=code.toUpperCase();
  setAction("rewind",words.rewind,"← / Shift + ←");
  setAction("volume",words.sound,"M");
  volume.setAttribute("aria-label",words.volume);
  language.title=words.language;
  for (const [node,key] of [[language,"language"],[canvas,"canvas"],[controls,"controls"],
    [element("scale"),"scale"],[element("skip"),"skip"],[element("share"),"share"]]) {
    node.setAttribute("aria-label",words[key]);
  }
  element("skip").title=words.skip;
  element("share").title=words.copy;
  for (const id of ["random","share"]) element(id).querySelector("span").textContent=words[id];
  for (const [id,key] of Object.entries({random:"R",slower:"↓",faster:"↑",palette:"C",photo:"S"})) {
    setAction(id,words[id],key);
  }
  setAction("play",playing ? words.pause : words.resume,words.space);
  setAction("full",document.fullscreenElement ? words.exit : words.full,"F");
  element("recover").textContent=words.random;
  element("invalid").querySelector("h2").textContent=words.invalid;
  element("invalid").querySelector("p").textContent=words.help;
  motion.setLocale(code);
  changeSpeed(1);
  if (zoom) label();
  if (noticeKey) element("notice").textContent=words[noticeKey];
  if (errorKey) element("error").textContent=words[errorKey];
}

function toggleLanguages(open,restoreFocus=true) {
  languageMenu.hidden=!open;
  language.setAttribute("aria-expanded",String(open));
  if (open) languageMenu.querySelector('[aria-checked="true"]').focus();
  else if (restoreFocus) language.focus({preventScroll:true});
  show();
}
language.onclick=()=>toggleLanguages(languageMenu.hidden);
languageMenu.onclick=event=>{
  const option=event.target.closest("button");
  if (!option) return;
  localize(option.value);
  try { localStorage.setItem("endlessbrot.language",option.value); } catch {}
  toggleLanguages(false,!event.detail);
};
document.addEventListener("click",event=>{
  if (languageMenu.hidden || language.contains(event.target) || languageMenu.contains(event.target)) return;
  toggleLanguages(false,false);
  // Dismissing the menu over the fractal must not steer the camera.
  if (event.target===canvas) event.stopPropagation();
},true);
language.onfocus=show;
language.onblur=show;

function playback(on) {
  if (on && !resumeView()) return;
  playing = on;
  if (playing && noticeKey==="listen") { noticeKey=null; element("notice").textContent=""; }
  document.body.classList.toggle("paused", !playing);
  setAction("play", playing ? words.pause : words.resume, words.space);
  show();
  syncAnimation();
}

function pause() {
  if (!playing && zoom?.stream.forward) {
    const camera=zoom;
    return withLoader(()=>{ if (zoom===camera && !playing) playback(true); });
  }
  playback(!playing);
}

function notice(key) {
  noticeKey=key;
  clearTimeout(noticeTimer);
  element("notice").textContent=words[key];
  noticeTimer=setTimeout(()=>{ noticeKey=null; element("notice").textContent=""; },3200);
}

// A query identifies a separate page to the browser cache. Opening a
// bookmark therefore fetches a compatible viewer even when an older
// build is open in another tab. Preserve all old fragment links as well.
function frameAddress(frame) {
  const id=frame.slice(1);
  if (location.origin+"/"===sharePrefix && /^5[\w-]{39}$/.test(id)) {
    history.replaceState({frame},"",sharePrefix+id);
  } else {
    history.replaceState(null,"","?p="+id);
  }
}

function savedPosition() {
  const url = new URL(location.href);
  if (url.hash) return url.hash;
  return url.searchParams.has("p") ? "#"+url.searchParams.get("p") : (history.state?.frame || "");
}

function linkError(visible) {
  element("invalid").hidden = !visible;
  controls.hidden = visible;
  element("scale").hidden = visible;
}

function sharedView(fragment) {
  let saved;
  try {
    saved=Position.decode(fragment);
  } catch {
    cancelJump();
    playback(false);
    linkError(true);
    return false;
  }
  linkError(false);
  zoom=saved.zoom;
  cancelJump();
  flight.reset(saved.fraction);
  motion.fraction=saved.fraction;
  motion.rate=saved.rate;
  motion.previous=null;
  document.body.dataset.theme=theme=saved.theme;
  changeSpeed(1);
  playback(false);
  return true;
}

async function share() {
  if (jumping) { notice("wait"); return; }
  if (!zoom || lost) return;
  let id;
  try { id=Position.share(zoom,motion.fraction,motion.rate,theme); }
  catch { notice("shareError"); return; }
  const url=sharePrefix+id.slice(1);
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // Some browsers don't expose the async API.
    const field=document.createElement("textarea");
    field.value=url;
    field.readOnly=true;
    field.style.cssText="position:fixed;left:0;top:0;opacity:0";
    document.body.append(field);
    field.select();
    let copied=false;
    try { copied=document.execCommand("copy"); } catch {}
    field.remove();
    if (!copied) { window.prompt(words.prompt,url); return; }
  }
  notice("copied");
}

function snapshot() {
  if (!zoom || lost || jumping) return;
  if (renderer.drawForExport) renderer.drawForExport(zoom,motion.fraction,theme);
  else paint();
  const name = "Mandelbrot-" + zoom.seed.toString(16) +
    "-2pow" + zoom.depth + "-" + Math.floor(motion.fraction * 1000) + ".png";
  const image=new Promise(resolve=>canvas.toBlob(resolve));
  if (renderer.drawForExport) paint();
  return image.then(blob=>{
    if (!blob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 15000);
  });
}

function initGraphics() {
  try {
    renderer = new ZoomCache(canvas,tail,matchMedia("(pointer: coarse)").matches);
  } catch (error) {
    if (!canvas.getContext("webgl2") || canvas.getContext("webgl2").isContextLost()) throw error;
    renderer = new FractalRenderer(canvas,tail);
  }
  maxSize = renderer.gl.getParameter(renderer.gl.MAX_VIEWPORT_DIMS);
  errorKey=null;
  element("error").textContent = "";
  lost = false;
  preparing=false;
  loading();
  resize(renderer.mobile);
  if (preparing || playing || jumping) syncAnimation();
}

element("play").onclick = pause;
element("rewind").onclick = event => rewind(event.shiftKey);
element("random").onclick = () => withLoader(()=>{
  newRoute();
  linkError(false);
  changeSpeed(1);
  if (savedPosition()) {
    const url=new URL(location.href);
    if (url.origin+"/"===sharePrefix && (/^\/5[\w-]{39}$/.test(url.pathname) || url.pathname==="/index.html"))
      url.pathname="/";
    url.searchParams.delete("p");
    url.hash="";
    history.replaceState(null,"",url);
  }
  playback(true);
});
element("recover").onclick = () => element("random").click();
element("share").onclick = share;
element("skip").onclick = event => skip(event.shiftKey);
element("faster").onclick = () => changeSpeed(2);
element("slower").onclick = () => changeSpeed(.5);
element("photo").onclick = () => withLoader(snapshot);
element("palette").onclick = () => {
  theme = (theme + 1) % 3;
  document.body.dataset.theme = theme;
  paint();
};
element("full").onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
};
document.onfullscreenchange = () => {
  setAction("full", document.fullscreenElement ? words.exit : words.full, "F");
  resize();
};
document.onkeydown = event => {
  if (event.target.closest?.(".extras") && event.code==="Space") return;
  if (event.target===volume && event.code!=="KeyM") return;
  if (!languageMenu.hidden) {
    const items=Array.from(languageMenu.children);
    const i=items.indexOf(document.activeElement);
    const next={ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length,
      Home:0,End:items.length-1}[event.key];
    if (event.key==="Tab") { toggleLanguages(false); return; }
    if (next!==undefined) items[next].focus();
    else if (event.key==="Escape") toggleLanguages(false);
    else return;
    event.preventDefault();
    return;
  }
  if (event.target===language && ["ArrowUp","ArrowDown","Space","Enter"].includes(event.code)) {
    if (event.code.startsWith("Arrow")) { event.preventDefault(); toggleLanguages(true); }
    return;
  }
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (!element("invalid").hidden && event.code!=="KeyR") return;
  if (event.code==="KeyB") {
    event.preventDefault();
    if (!event.repeat) element("pins").click();
    return;
  }
  if (event.code==="KeyM") {
    event.preventDefault();
    if (!event.repeat) {
      volume.value=volume.valueAsNumber ? 0 : lastVolume;
      applyVolume();
    }
    return;
  }
  const id = {
    Space:"play", KeyR:"random", KeyF:"full", KeyC:"palette", KeyS:"photo",
    Equal:"faster", Minus:"slower", ArrowUp:"faster", ArrowDown:"slower",
    NumpadAdd:"faster", NumpadSubtract:"slower"
  }[event.code];
  if (event.code === "ArrowLeft") {
    event.preventDefault();
    rewind(event.shiftKey);
    show();
  } else if (event.code === "ArrowRight") {
    event.preventDefault();
    if (!event.repeat) skip(event.shiftKey);
    show();
  } else if (id) {
    event.preventDefault();
    if (!event.repeat || id === "slower" || id === "faster") element(id).click();
    show();
  } else if (event.code === "KeyH") {
    clearTimeout(timer);
    document.body.classList.toggle("idle");
    label();
  } else if (event.code === "Tab") show();
};
document.querySelector(".extras").addEventListener("click",event=>{
  if (event.detail) event.target.closest("button")?.blur();
},true);
controls.addEventListener("click", e => {
  if (e.detail && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  show();
});
controls.addEventListener("pointerleave", show);
// Use the very same units and bottom-up Y axis as the fragment shader.
function pixelSize() {
  return 2*Math.max(1.30/canvas.height,1.62/canvas.width);
}

let clickTimer;
const marker=element("target");
marker.onanimationend=()=>{marker.hidden=true;};
function placeMarker() {
  if (!zoom.pan || zoom.pan.phase===undefined || jumping) {
    marker.hidden=true;
    return;
  }
  const [x,y]=zoom.offset(motion.fraction);
  const pixel=pixelSize();
  marker.style.left=(50-100*x/(canvas.width*pixel))+"%";
  marker.style.top=(50+100*y/(canvas.height*pixel))+"%";
}

canvas.addEventListener("click", event => {
  clearTimeout(clickTimer);
  if (event.detail>1 || !zoom || lost || jumping || !element("invalid").hidden) return;
  const camera=zoom, depth=zoom.depth, pan=zoom.pan, f=motion.fraction;
  const rect=canvas.getBoundingClientRect();
  const [ox,oy]=zoom.offset(f);
  const x=((event.clientX-rect.left)/rect.width-.5)*canvas.width*pixelSize();
  const y=(.5-(event.clientY-rect.top)/rect.height)*canvas.height*pixelSize();
  // Save the point under the cursor now. While waiting for a possible
  // double-click the view can cross a doubling or an automatic turn.
  clickTimer=setTimeout(()=>withLoader(()=>{
    if (camera!==zoom || jumping || lost || zoom.depth-depth>4n) return;
    const scale=2**(Number(zoom.depth-depth)-f);
    let u=(x+ox)*scale, v=(y+oy)*scale;
    if (pan!==zoom.pan && zoom.pan) {
      const shift=2**Number(zoom.depth-zoom.pan.start);
      u-=zoom.pan.u*shift;
      v-=zoom.pan.v*shift;
    }
    const before=flight.copy(zoom);
    if (!zoom.aim(u,v,motion.fraction)) {
      notice("miss");
      return;
    }
    flight.save(before,motion.fraction,motion.fraction);
    pending=null;
    clearTimeout(noticeTimer);
    noticeKey=null; element("notice").textContent="";
    marker.hidden=false;
    for (const animation of marker.getAnimations()) animation.currentTime=0;
    paint();
    if (!playing) notice("aimed");
  }),250);
});
canvas.addEventListener("dblclick", () => {
  clearTimeout(clickTimer);
  element("full").click();
});
canvas.addEventListener("webglcontextlost", e => {
  e.preventDefault();
  lost = true;
  loading();
  errorKey="restoring";
  element("error").textContent = words[errorKey];
  syncAnimation();
});
canvas.addEventListener("webglcontextrestored", initGraphics);
document.onvisibilitychange = syncAnimation;
document.onpointermove = document.onpointerdown = show;
document.onpaste = event => {
  const text=event.clipboardData?.getData("text/plain").trim() || "";
  const match=text.match(/(?:#|[?&]p=|https:\/\/endlessbrot\.(?:vercel\.app\/s|watooh\.ru)\/)((?:[2345]|v1\.)[A-Za-z0-9_-]+)/);
  if (match && renderer) sharedView("#"+match[1]);
};
function reopenPosition() {
  const saved=savedPosition();
  if (saved) sharedView(saved);
}
window.onhashchange = reopenPosition;
window.onpageshow = event => {
  if (event.persisted) reopenPosition();
};
window.onresize = resize;
let preferred=document.body.dataset.language;
try { preferred ||= localStorage.getItem("endlessbrot.language"); } catch {}
localize(preferred);
try {
  const saved=savedPosition();
  if (saved) {
    if (sharedView(saved) && location.pathname==="/index.html" && location.origin+"/"===sharePrefix && !location.hash)
      frameAddress(saved);
  } else {
    newRoute();
    playing=true;
    setAction("play",words.pause,words.space);
  }
  initGraphics();
  show();
} catch (error) {
  lost = true;
  controls.hidden = true;
  errorKey=renderer ? "failure" : "graphics";
  element("error").textContent = words[errorKey];
  if (element("guide")) document.body.classList.add("fallback");
  console.error(error);
}

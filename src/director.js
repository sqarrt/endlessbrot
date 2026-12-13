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

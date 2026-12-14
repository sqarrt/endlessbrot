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

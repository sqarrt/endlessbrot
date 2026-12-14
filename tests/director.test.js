"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const Orbit = require("../src/orbit");
const Landmarks = require("../src/landmarks");
const Director = require("../src/director");
const Catalog = require("../src/catalog");

function assertLandmark(route) {
  const m = route.landmark;
  assert.ok(Math.hypot(route.center[0]-route.cx, route.center[1]-route.cy) < route.tolerance);
  if (m.kind === "island" || m.kind === "rim") {
    if(m.kind==="rim") assert.ok(Landmarks.attracts(...m.inside,m.period));
    let x = 0, y = 0;
    for (let i=1; i<=m.period; i++) {
      [x,y] = [x*x-y*y+m.x, 2*x*y+m.y];
      if (i < m.period) assert.ok(Math.hypot(x,y) > 1e-8, "primitive period");
    }
    assert.ok(Math.hypot(x,y) < 1e-9, "critical point returns to zero");
    assert.ok(Math.hypot(route.center[0]-m.x,route.center[1]-m.y) < 1.35*m.size);
  } else if (m.expansion) {
    const {rx:x, ry:y, cx, cy} = route;
    assert.ok(Math.hypot(x*x-y*y+cx-x,2*x*y+cy-y)<1e-9, "fixed point");
    assert.ok(m.expansion > 1);
    if (m.kind === "spiral") assert.ok(m.twist >= .8);
    if (m.kind === "crown") assert.ok(m.arms >= 3 && m.twist <= .12);
  }
}

for (const [kind, ids] of Object.entries(Catalog)) {
  test(kind + " — all catalogue seeds have continuous critical orbits", t => {
    assert.equal(new Set(ids).size, 96);
    let worst = 0;
    for (const id of ids) {
      const route = Landmarks.aim(id,kind);
      assert.ok(route && Director.plan(route,id), kind+" "+id);
      assertLandmark(route);
      const zoom = new Orbit.Zoom(route);
      const {stream} = zoom;
      const [cx,cy] = stream.center;
      const [u,v] = stream.origin[0];
      assert.equal(u,0);
      assert.equal(v,0);
      let x = u, y = v;
      for (let i=1; i<=1600; i++) {
        const [a,b] = stream.next();
        const error = Math.hypot(x*x-y*y+cx-a, 2*x*y+cy-b);
        assert.ok(error < 1e-12, [kind,id,i,error].join(" "));
        worst = Math.max(worst,error);
        x = a; y = b;
      }
    }
    t.diagnostic("Max residual = " + worst.toExponential(3));
  });
}

test("the auto picker explores all target families and avoids repeating recent starts", () => {
  const history=[];
  for (let seed=0; seed<32; seed++) {
    const route = Director.pick(seed,"auto",history);
    const {kind} = route.landmark;
    assertLandmark(route);
    assert.ok(!history.slice(-2).some(h => h.kind === kind));
    assert.ok(!history.some(h => h.kind === kind && h.anchor === route.anchor));
    history.push({kind, anchor:route.anchor, center:route.center});
    if (seed === 3) assert.equal(new Set(history.map(h=>h.kind)).size,4);
    if (history.length > 16) history.shift();
  }
});

test("the same destination survives cache eviction, distant lookahead and replay", () => {
  for (const kind of Object.keys(Catalog)) {
    const route = Director.pick(41,kind);
    const first = Orbit.refine(route,240);
    const words = Array.from({length:50},(_,i) => Orbit.wordAt(route,BigInt(i)));
    const distant = Orbit.wordAt(route,2n**1024n);
    for (let i=0; i<100; i++) Orbit.wordAt(route,(1n<<190n)+BigInt(i));
    assert.equal(Orbit.wordAt(route,2n**1024n),distant);
    for (let i=words.length-1; i>=0; i--) {
      assert.equal(Orbit.wordAt(route,BigInt(i)),words[i]);
      if (i) assert.notEqual(words[i-1],words[i]);
    }
    const replay = Landmarks.aim(route.anchor,kind);
    assert.ok(Director.plan(replay,route.anchor,route.seed));
    assert.deepEqual(Orbit.refine(route,240),first);
    assert.deepEqual(Orbit.refine(replay,240),first);
    const longer = Orbit.refine(route,512);
    const shift = longer.bits-first.bits;
    for (const coord of ["x","y"]) {
      const change = (longer[coord] >> shift) - first[coord];
      assert.ok(change >= -2n && change <= 2n);
    }
  }
});

test("a million doublings on a planned route keep only a sliding window", () => {
  const z = new Orbit.Zoom(Director.pick(10,"spiral"));
  const centre = z.stream.center.slice();
  for (let i=0; i<1_000_000; i++) z.double();
  const rows = new Float32Array(4*(z.stream.tail+1));
  z.stream.rows(rows);
  assert.equal(z.depth,1_000_000n);
  assert.deepEqual(z.stream.center,centre);
  assert.ok(z.stream.queue.length < 1300);
  assert.ok(rows.every(Number.isFinite));
  assert.ok(Math.hypot(z.ax,z.ay) >= 2**-14 && Math.hypot(z.ax,z.ay) < 2**-11);
});

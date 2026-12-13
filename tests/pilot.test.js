"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const O=require("../src/orbit");
const Pilot=require("../src/pilot");
const Position=require("../src/position");
const Director=require("../src/director");

function rows(z) {
  const result=new Float32Array(4*(z.stream.tail+1));
  z.stream.rows(result);
  return result;
}

test("turns preserve the camera centre and local orbit, even below double precision",()=>{
  for (const seed of [0,11,205]) {
    const z=new Pilot.Camera(O.choose(seed));
    let turns=0, moved=0, lastTurn=0;
    for (let d=1;d<=160;d++) {
      if (z.nextTurn!==z.depth+1n) { z.double(); continue; }
      const before=z.offset(1);
      const old=Pilot.chart(z);
      const oldN=z.skipped;
      z.scout(Infinity);
      const {arrival,hold}=z.choice;
      if (!z.choice.stay) assert.equal(hold,Math.max(16,arrival+3));
      assert.equal(z.stream.landing.remaining,0,"no steering before arrival");
      z.double();
      assert.equal(z.nextTurn-z.depth,BigInt(hold));
      if (!z.pan || z.pan.start!==z.depth) continue;
      assert.ok(d-lastTurn>=16);
      lastTurn=d;
      turns++;
      const after=z.offset(0);
      const {u,v}=z.pan;
      if (Math.hypot(u,v)>.05) moved++;
      assert.ok(Math.hypot(after[0]+u-before[0],after[1]+v-before[1])<1e-12);
      let point=Pilot.shift(old,u*.5,v*.5);
      let x=point.x,y=point.y;
      for (let n=oldN; n<z.skipped; n++) {
        [x,y]=[x*x-y*y+point.cx,2*x*y+point.cy];
      }
      const q=Pilot.chart(z);
      assert.ok(Math.hypot(q.x-x,q.y-y)<1e-9,"orbit match at "+d);
      const future=z.offset(4);
      assert.ok(Math.hypot(...future)<.004);
    }
    assert.ok(turns>=3 && moved>=2);
  }
});

test("the first approach reaches a miniature before any turn",()=>{
  const route=Director.pick(1,"island");
  const z=new Pilot.Camera(route);
  const best=Math.ceil(-Math.log2(route.landmark.size));
  assert.ok(z.nextTurn>=BigInt(best+3));
  for (let i=0;i<best+2;i++) z.double();
  assert.equal(z.pan,null);
});

test("sharing preserves every reference sample and resumes the same flight",()=>{
  const z=new Pilot.Camera(Director.pick(10));
  for (const depth of [0,4,5,8,14,15,20,32,89,101,300,1000300]) {
    if (depth===1000300) z.jump(1000000,true);
    while (z.depth<depth) z.double();
    z.scout(.1);
    const code=Position.encode(z,.4375,.25,2);
    assert.ok(code.startsWith("#2") && code.length<66);
    const state=Position.decode(code);
    assert.equal(state.fraction,.4375);
    assert.equal(state.rate,.25);
    assert.equal(state.theme,2);
    const next=state.zoom;
    assert.deepEqual(next.offset(state.fraction),z.offset(state.fraction));
    assert.deepEqual(Pilot.chart(next),Pilot.chart(z));
    assert.equal(next.depth,z.depth);
    assert.equal(next.skipped,z.skipped);
    assert.deepEqual(rows(next),rows(z));
    assert.equal(Position.encode(next,.4375,.25,2),code);
    const other=Position.decode(code).zoom;
    for (let i=0;i<6;i++) {
      other.scout(.05);
      next.double();
      other.double();
    }
    assert.deepEqual(Pilot.chart(next),Pilot.chart(other));
    assert.deepEqual(rows(next),rows(other));
  }
});

test("bad bookmarks and unsupported versions are rejected",()=>{
  const z=new Pilot.Camera(O.choose(7));
  const code=Position.encode(z,0,.5,0);
  for (const bad of [code.slice(0,-8),code.replace("#2","#3"),code+"-", "#v1.!!!",
    "#v1."+"X".repeat(2200),code.slice(0,8)+"x0"+code.slice(10)]) {
    assert.throws(()=>Position.decode(bad));
  }
});

test("a turn finishes every branch, then keeps the exact centre for another 8x",()=>{
  for (const seed of [1,2,9,11,101]) {
    const z=new Pilot.Camera(Director.pick(seed));
    for (let leg=0; leg<5; leg++) {
      const end=z.nextTurn;
      const at=z.depth;
      const old=z.pan;
      while (z.stream.landing.remaining>0) {
        z.double();
        assert.ok(z.depth<end);
        assert.equal(z.pan,old);
      }
      assert.ok(end-z.depth>=3n,"leaves the branch too soon");
      while (z.depth+1n<end) {
        z.double();
        assert.equal(z.pan,old);
      }
      z.double();
      assert.ok(z.nextTurn>end);
      if (z.pan!==old) assert.ok(end-at>=10n);
    }
  }
});

test("previously published v1 links still restore and play",()=>{
  const code="#v1.CwHEya66DgADAgAAAAAAANA_VWy9xEKP6b8eCKcmRRvHv1VsvcRCj-m_HginJkUbx78ElgGqqmYmqaqZmaiqqqqqqqqqqqq7qqqamZCL7iaqqqqqqqqqqqq6CwC0iSz5";
  const {zoom,fraction}=Position.decode(code);
  assert.equal(zoom.depth,11n);
  assert.equal(fraction,.25);
  assert.equal(Position.encode(zoom,.25,.5,0),code);
  for (let i=0;i<80;i++) zoom.double();
  const view=Position.decode(Position.encode(zoom,.333,.5,0)).zoom;
  assert.deepEqual(rows(view),rows(zoom));
});

test("short bookmarks cover free starts, chunked skips, exact timing and further sharing",()=>{
  const z=new Pilot.Camera(O.choose(16));
  const fraction=.1234567890123456;
  for (let i=0;i<74;i++) z.double();
  z.jump(4096,true);
  for (let i=0;i<3;i++) z.double();
  z.jump(4096,false);
  z.jump(1000000-4096,true);
  const code=Position.encode(z,fraction,8,2);
  assert.ok(code.length<50);
  const state=Position.decode(code);
  assert.equal(state.fraction,fraction);
  assert.equal(state.rate,8);
  assert.equal(state.theme,2);
  const friend=state.zoom;
  assert.deepEqual(friend.tour,z.tour);
  assert.deepEqual(friend.memory,z.memory);
  assert.equal(friend.depth,z.depth);
  assert.equal(friend.skipped,z.skipped);
  assert.deepEqual(rows(friend),rows(z));
  for (let i=0;i<40;i++) { z.double(); friend.double(); }
  assert.equal(Position.encode(z,0,.0625,0),Position.encode(friend,0,.0625,0));
  assert.deepEqual(Pilot.chart(z),Pilot.chart(friend));
});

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
      assert.ok(arrival>=6 && arrival<=11);
      assert.equal(hold,arrival+3);
      z.double();
      assert.equal(z.nextTurn-z.depth,BigInt(hold));
      if (!z.pan || z.pan.start!==z.depth) continue;
      assert.ok(d-lastTurn>=9);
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
    assert.ok(turns>=4 && moved>=3);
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
    assert.ok(code.length<600);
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
  for (const bad of [code.slice(0,-8),code.replace("#v1.","#v2."),code+"-", "#v1.!!!",
    "#v1."+"X".repeat(2200),code.slice(0,8)+"x0"+code.slice(10)]) {
    assert.throws(()=>Position.decode(bad));
  }
});

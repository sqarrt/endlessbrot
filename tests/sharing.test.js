"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const Position=require("../src/position");
const Director=require("../src/director");
const Pilot=require("../src/pilot");
const scene=()=>Position.decode("#2ajHFQ1o7BMQJCfHo").zoom;

function reopen(z,f=.362,rate=.25,theme=2){
  const id=Position.share(z,f,rate,theme);
  assert.match(id,/^#5[\w-]{39}$/);
  const v=Position.decode(id);
  const a=v.zoom;
  assert.equal(a.depth,z.depth);
  assert.equal(a.skipped%32n,z.skipped%32n);
  assert.equal(v.rate,rate);
  assert.equal(v.theme,theme);
  assert.ok(Math.abs(v.fraction-f)<1/16384);
  assert.equal(a.tour,null);
  assert.equal(Position.share(a,v.fraction,rate,theme),id);
  assert.equal(Position.encode(a,v.fraction,rate,theme),id);
  assert.equal(Math.hypot(...a.offset(v.fraction)),0);
  const [x,y]=z.offset(f);
  const from=Pilot.shift(Pilot.chart(z),x*2**-f,y*2**-f);
  const to=Pilot.chart(a);
  assert.ok(Math.hypot(from.cx-to.cx,from.cy-to.cy)<2e-6);
  assert.ok(Math.hypot(from.x-to.x,from.y-to.y)<2e-5);
  return a;
}

test("40 characters across pans, seeks, resume and subsequent sharing",()=>{
  for(const jump of [0,4096,1000000]){
    const z=scene();
    assert.ok(z.aim(-.5,0,.25));
    while(z.depth<42n) z.double();
    if(jump)z.jump(jump,true);
    const a=reopen(z,.362,8,0);
    const q=Pilot.chart(a);
    assert.ok(a.resume());
    const [u,v]=a.offset(a.sharedPhase);
    const resumed=Pilot.shift(Pilot.chart(a),u*2**-a.sharedPhase,v*2**-a.sharedPhase);
    assert.ok(Math.hypot(q.x-resumed.x,q.y-resumed.y)<1e-6);
    assert.ok(a.stream.landing);
    for(let i=0;i<83;i++)a.double();
    assert.ok(a.memory.length>0);
    assert.ok(reopen(a).resume());
  }
});

test("The chart is self-contained and independent of route metadata",()=>{
  const z=new Pilot.Camera(Director.pick(41));
  for(let i=0;i<60;i++)z.double();
  const id=Position.share(z,.625,.125,1);
  z.seed=0;z.tour=null;z.memory=[];z.stream.route=null;
  assert.equal(Position.share(z,.625,.125,1),id);
  assert.throws(()=>Position.decode(id.slice(0,-1)));
  assert.throws(()=>Position.decode(id+"A"));
  for(let i=2;i<id.length;i++){
    assert.throws(()=>Position.decode(id.slice(0,i)+(id[i]==="A"?"B":"A")+id.slice(i+1)));
  }
});

test("Shallow shares support steering while paused and seeking directly",()=>{
  const z=new Pilot.Camera(Director.pick(13));
  assert.ok(reopen(z,.125).resume());
  const a=reopen(scene(),.25);
  assert.ok(a.aim(-.5,0,.25));
  assert.ok(!a.stream.forward);
  const b=reopen(a,.25);
  b.jump(4096,true);
  assert.equal(b.depth,4105n);
  assert.ok(b.stream.landing);
});

test("Chart formats preserve large binary depths and strong curvature",()=>{
  const z=scene();
  z.jump(4096,true);
  z.pan=null;
  for(const depth of [1023n,1024n,4194303n,4194304n,3321928094n,2n**32n,2n**53n+1n]){
    z.depth=depth;
    for(const b of [1e-9,2.5e-5]){
      z.bx=b;
      const a=reopen(z,.75,.0625,1);
      assert.ok(a.resume());
      a.double();
      assert.equal(a.depth,depth+1n);
    }
  }
});

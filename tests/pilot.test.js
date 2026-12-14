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

test("the absolute iteration limit joins continuously, including after sharing",()=>{
  const z=new Pilot.Camera(Director.pick(51,"island"));
  for (let i=0;i<100;i++) {
    const end=z.skipped+BigInt(z.stream.tail);
    z.double();
    assert.equal(z.skipped+BigInt(z.stream.tail-z.gained),end);
    if (i===15) {
      assert.equal(z.gained,2);
      const copy=Position.decode(Position.encode(z,.375,.25,1)).zoom;
      assert.equal(copy.gained,z.gained);
    }
  }
  for (const tail of [512,1024]) {
    const camera=new Pilot.Camera(Director.pick(11),tail);
    camera.jump(4096,true);
    camera.tour=null;
    camera.gained=tail===512 ? 0 : 7;
    const copy=Position.decode(Position.encode(camera,.375,.25,1)).zoom;
    assert.equal(copy.gained,camera.gained);
    assert.equal(copy.stream.tail,tail);
    assert.deepEqual(rows(copy),rows(camera));
  }
});

test("the planner penalizes repeated branches and cycles of different lengths",()=>{
  const cost=(pattern,next)=>Pilot.cycleCost(Array.from(pattern,c=>{
    const image=Array(11).fill(0);
    image[10]=Number(c);
    return image;
  }),next);
  assert.equal(cost("0",1),0);
  assert.ok(cost("000",-1)>cost("0",-1));
  assert.ok(cost("0101",-1)>cost("0101",1));
  assert.ok(cost("00100",1)>0);
});

test("a long flight spends less time at fixed points and replays its route memory",()=>{
  const z=new Pilot.Camera(Director.pick(41));
  let fixed=0;
  for (let i=0;i<600;i++) {
    z.double();
    if (i>=40 && z.stream.landing.remaining===0) fixed++;
  }
  assert.ok(fixed<560*.25);
  assert.equal(z.memory.length,12);
  assert.ok(z.tour.turns.some(code=>(code&1023)>=713));
  const code=Position.encode(z,.25,.5,1);
  const copy=Position.decode(code).zoom;
  assert.deepEqual(copy.memory,z.memory);
  assert.deepEqual(rows(copy),rows(z));
  assert.deepEqual(copy.offset(.25),z.offset(.25));
  assert.equal(Position.encode(copy,.25,.5,1),code);
  z.tour=null;
  const snapshot=Position.decode(Position.encode(z,.25,.5,1)).zoom;
  assert.deepEqual(snapshot.memory,z.memory);
});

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
      if (!z.choice.stay) assert.equal(hold,Math.max(40,arrival+3));
      assert.equal(z.stream.landing.remaining,0,"no steering before arrival");
      z.double();
      assert.equal(z.nextTurn-z.depth,BigInt(hold));
      if (!z.pan || z.pan.start!==z.depth) continue;
      assert.ok(d-lastTurn>=40);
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
      for (const t of [4,10,20,30,39,40]) {
        const v=t/40, k=1-v*v*(3-2*v);
        const point=z.offset(t);
        assert.ok(Math.abs(point[0]+u*k)<1e-8);
        assert.ok(Math.abs(point[1]+z.pan.v*k)<1e-8);
      }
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

test("each automatic leg lasts at least 40 doublings and completes its branch",()=>{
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
      if (z.pan!==old) assert.ok(end-at>=40n);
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

test("an old four-turn flight keeps its frame and can extend with long turns",()=>{
  const link="#2Lh2ev-0yBMQJad05h2ZQApN8";
  const z=Position.decode(link).zoom;
  assert.equal(z.skipped,753n);
  assert.equal(z.depth,105n);
  assert.ok(Math.abs(z.ax+.00006325215403100348)<1e-14);
  assert.equal(Position.encode(z,.25,.5,0),link);
  for (let i=0;i<52;i++) z.double();
  const copy=Position.decode(Position.encode(z,.25,.5,0)).zoom;
  assert.deepEqual(copy.offset(.25),z.offset(.25));
  assert.deepEqual(rows(copy),rows(z));
});

test("click preserves centre, pans for 40 doublings, then hands back to the planner",()=>{
  const z=Position.decode("#2ajHFQ1o7BMQJCfHo").zoom;
  z.scout(Infinity);
  const phase=.25, [ox,oy]=z.offset(phase);
  const before=Pilot.shift(Pilot.chart(z),ox*2**-phase,oy*2**-phase);
  assert.ok(z.aim((ox-.5)*2**-phase,oy*2**-phase,phase));
  assert.equal(z.choice,null);
  const [x,y]=z.offset(phase);
  const after=Pilot.shift(Pilot.chart(z),x*2**-phase,y*2**-phase);
  assert.ok(Math.hypot(before.x-after.x,before.y-after.y)<1e-10);
  assert.ok(Math.hypot(x-.5,y)<.001);
  const pan=z.pan;
  for (let i=1;i<=40;i++) {
    z.double();
    assert.equal(z.pan,pan);
    const v=i/40;
    assert.ok(Math.abs(z.offset(phase)[0]-x*(1-v*v*(3-2*v)))<1e-12);
  }
  assert.equal(z.stream.landing.remaining,0);
  z.double();
  assert.ok(z.nextTurn>z.depth);
  assert.equal(z.tour.turns.length,1);
});

test("manual corrections survive a jump, another click and continued sharing",()=>{
  const z=Position.decode("#2ajHFQ1o7BMQJCfHo").zoom;
  const phase=.25;
  for(const n of [0,4096]) {
    if(n) z.jump(n,true);
    const [x,y]=z.offset(phase);
    assert.ok(z.aim((x+(n ? 0 : -.5))*2**-phase,y*2**-phase,phase));
    const code=Position.encode(z,phase,1,1);
    const copy=Position.decode(code).zoom;
    assert.deepEqual(copy.offset(phase),z.offset(phase));
    assert.deepEqual(copy.tour,z.tour);
    assert.deepEqual(rows(copy),rows(z));
    assert.equal(Position.encode(copy,phase,1,1),code);
  }
  for(let i=0;i<55;i++) z.double();
  const copy=Position.decode(Position.encode(z,phase,1,1)).zoom;
  assert.deepEqual(copy.offset(phase),z.offset(phase));
  assert.deepEqual(rows(copy),rows(z));
});

test("Miniature rims approach an attracting cycle beside an escaping region",()=>{
  const sights=require("../src/landmarks");
  let detected=0;
  for (let i=0;i<16;i++) {
    const route=Director.pick(i,"rim"), m=route.landmark;
    const z=new Pilot.Camera(route);
    assert.ok(sights.attracts(...m.inside,m.period));
    assert.ok(Math.hypot(z.initial[0]-m.inside[0],z.initial[1]-m.inside[1])<.18*m.size);
    while(z.depth<BigInt(Math.round(-Math.log2(m.size)))) z.double();
    assert.equal(z.pan,null);
    if(Pilot.rimPeriod(Pilot.chart(z))===m.period) detected++;
    const saved=Position.decode(Position.encode(z,.5,.25,1));
    const frame=Position.share(z,.5,.25,1);
    assert.equal(frame.length,41);
    assert.equal(Position.share(saved.zoom,.5,.25,1),frame);
  }
  assert.ok(detected>=10);
  const plane={x:0,y:0,cx:0,cy:0,ax:0,ay:0,bx:0,by:0,tx:0,ty:0,dc:1};
  assert.equal(Pilot.rimPeriod(plane),0);
  assert.equal(Pilot.rimPeriod({...plane,cx:2}),0);
});

test("Dense branching scenes retain detail, blank interiors do not",()=>{
  for(const id of [
    "#5wV8HWz5SgNZhFzilwXolVguiyKbDKnn8hA1K-0v",
    "#5AU5tyyRlyQsVwkwOwp14xjApKD_T6bizWLmQwjx",
    "#5wF_xGzXTUO_EludgIrw5AOgqiUK6xjn8S_LFz1x"
  ]) {
    const {zoom:z,fraction}=Position.decode(id);
    const q=Pilot.chart(z),scale=2**-fraction;
    const old=Pilot.inspect(q,scale,true,true);
    const current=Pilot.inspect(q,scale,true);
    assert.ok(current.web>.75 && current.score>.8);
    assert.ok(current.score>old.score+.5);
  }
  const inside={cx:0,cy:0,x:0,y:0,ax:1,ay:0,bx:0,by:0,tx:0,ty:0,dc:1};
  assert.equal(Pilot.inspect(inside,.01,true).score,0);
  assert.equal(Pilot.inspect({...inside,x:5},.01,true).web,0);
});

test("New inverse branches can be replayed from a local bookmark",()=>{
  const z=new Pilot.Camera(Director.pick(3,"lace"));
  while(z.depth<155n) z.double();
  assert.ok(z.tour.turns.some(n=>(n&1023)>=1002));
  const r=Position.decode(Position.encode(z,.25,.25,1)).zoom;
  assert.deepEqual(rows(r),rows(z));
  assert.deepEqual(r.memory,z.memory);
});

test("Live starts spend fewer doublings on terminal repetitions",()=>{
  let original=0,live=0;
  for(let seed=0;seed<16;seed++) {
    const route=seed%4 ? Director.pick(seed) : O.choose(seed);
    for(const fresh of [false,true]) {
      const z=new Pilot.Camera(route,Pilot.renderTail,0,fresh);
      const end=z.nextTurn;
      assert.ok(end>=40n);
      while(z.depth+1n<end) {
        if(!z.stream.landing.remaining) {
          if(fresh) live++; else original++;
        }
        z.double();
      }
      if(fresh) assert.deepEqual(rows(Position.decode(Position.encode(z,.25,.25,1)).zoom),rows(z));
    }
  }
  assert.ok(live<original*.8);
});

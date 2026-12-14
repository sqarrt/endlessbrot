"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {FlightHistory,Motion}=require("../src/motion");
const Position=require("../src/position");
const scene=()=>Position.decode("#2ajHFQ1o7BMQJCfHo").zoom;

test("Rewind across a turn and resume on the same course",()=>{
  const z=scene(), log=new FlightHistory(), m=new Motion();
  while(z.depth+1n<z.nextTurn) z.double();
  const expected=Position.share(z,.75,.25,1);
  m.fraction=.75;
  m.rate=2;
  m.step(z,0,log);
  m.step(z,1250,log);
  const after=Position.share(z,.25,.25,1);
  const past=log.back(z,m.fraction,2.5);
  assert.equal(Position.share(past.camera,past.fraction,.25,1),expected);
  for(let i=0;i<3;i++) past.camera.double();
  assert.equal(Position.share(past.camera,.25,.25,1),after);
});

test("Rewind restores a manual turn and undoes a seek in one step",()=>{
  const z=scene(), log=new FlightHistory();
  const initial=Position.share(z,.125,.25,1);
  log.save(log.copy(z),.25,.25);
  assert.ok(z.aim(-.5,0,.25));
  const aimed=Position.share(z,.625,.25,1);
  log.save(log.copy(z),.625,.625,true);
  z.jump(4096,true);
  const back=log.back(z,.75,.5);
  assert.equal(Position.share(back.camera,back.fraction,.25,1),aimed);
  const earlier=log.back(back.camera,back.fraction,.5);
  assert.equal(Position.share(earlier.camera,earlier.fraction,.25,1),initial);
});

test("History is bounded and stops at a freshly opened link",()=>{
  const log=new FlightHistory(), z=scene();
  for(let i=0;i<150;i++) log.save(log.copy(z),1,0);
  assert.equal(log.entries.length,128);
  log.reset(.625);
  assert.equal(log.back(z,.75,4).fraction,.625);
  assert.equal(log.available(.625),false);
});

test("Pacing spreads a late frame over later frames and resets on pause",()=>{
  const z=scene(), m=new Motion();
  m.step(z,0,null,true);
  m.step(z,16,null,true);
  assert.ok(m.step(z,80,null,true)<23);
  for(let i=1;i<=60;i++) m.step(z,80+16*i,null,true);
  assert.ok(Math.abs(m.fraction-1.04*m.rate)<.0001);
  m.previous=null;
  assert.equal(m.step(z,8000,null,true),0);
  assert.equal(m.delay,0);
});

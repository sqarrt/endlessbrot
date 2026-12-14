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

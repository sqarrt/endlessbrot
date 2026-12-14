"use strict";

// Read a common disk of the visible frame so a bookmark sounds alike on
// portrait and landscape screens. Never convert the whole depth to Number.
function soundField(camera,fraction) {
  const scale=2**-fraction, [x,y]=camera.offset(fraction);
  const q=Pilot.shift(Pilot.chart(camera),x*scale,y*scale);
  const phase=Number(camera.depth%24n)+fraction;
  const tau=2*Math.PI;
  const energy=Array(7).fill(0);
  let density=0, edges=0, leftRight=0, topBottom=0;
  for (const r of [.16,.4,.76,1.18]) {
    const ring=[];
    for (let j=0;j<32;j++) {
      const theta=tau*j/32, u=Math.cos(theta), v=Math.sin(theta);
      const distance=Pilot.distance(q,r*u*scale,r*v*scale,320)/scale;
      const a=1/(1+16*distance);
      ring.push(a);
      density+=a;
      leftRight+=a*u;
      topBottom+=a*v;
    }
    // Angular Fourier magnitudes become the relative strengths of the chord.
    for (let k=1;k<=energy.length;k++) {
      let re=0,im=0;
      for (let j=0;j<32;j++) {
        const angle=tau*k*j/32;
        re+=ring[j]*Math.cos(angle);
        im+=ring[j]*Math.sin(angle);
        if (k===1) edges+=Math.abs(ring[j]-ring[(j+1)%32]);
      }
      energy[k-1]+=Math.hypot(re,im)/128;
    }
  }
  // The orbit at the centre controls the stereo drift and overtone colour.
  let a=q.x,b=q.y, real=0,imag=0;
  for (let i=0;i<16 && a*a+b*b<=4;i++) {
    real+=a/16;
    imag+=b/16;
    [a,b]=[a*a-b*b+q.cx,2*a*b+q.cy];
  }
  const depth=density/128, detail=Math.min(1,edges/42);
  const pan=Math.tanh(leftRight/24+imag*.45);
  const colour=Math.tanh(topBottom/25+real*.65);
  const tide=.5+.5*Math.cos(tau*phase/12+colour*2);
  const levels=[.045+.061*depth+.025*tide,.055+.065*(1-depth)+.02*(1-tide)];
  for (let k=0;k<energy.length;k++) {
    const strength=Math.min(1,energy[k]*9);
    const swell=.5+.5*Math.cos(tau*phase*(k+1)/24+2*k+colour);
    const high=k>=4;
    const chord=k===2 ? tide : k===4 ? 1-tide : 1;
    levels.push((high ? .105 : .19)*(.16+.84*strength)*(.25+.75*swell)*
      (high ? .36+.64*detail : 1)*chord);
  }
  // Sparse glass-like blooms tied to the zoom, not to a wall-clock timer.
  const bells=energy.slice(0,5).map((value,k)=>{
    const wave=.5+.5*Math.cos(tau*phase*(5+k)/24+k*2.4+colour+pan*1.6);
    return (.022+.085*Math.min(1,value*10))*wave**8*(.5+.5*detail);
  });
  return {levels:[...levels,...bells],pan,colour,detail,depth};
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

    // Open fifths, suspended chords and a pentatonic upper register.
    const notes=[0,12,19,24,27,34,38,43,48,36,39,43,46,50];
    this.voices=notes.map((note,i)=>{
      const volume=gain(0), stereo=context.createStereoPanner();
      volume.connect(stereo);
      stereo.connect(mix);
      stereo.connect(reverb);
      if (i>=4) stereo.connect(echo);
      const frequency=55*2**(note/12);
      for (const cents of (i===0 || i>=9 ? [0] : [-3,3])) {
        const osc=context.createOscillator();
        osc.frequency.value=frequency;
        osc.detune.value=cents;
        osc.connect(gain(cents ? .54 : 1)).connect(volume);
        osc.start();
      }
      return {gain:volume.gain,pan:stereo.pan};
    });
  }

  update(field,time=this.context.currentTime) {
    this.voices.forEach(({gain,pan},i)=>{
      const spread=i<2 ? .15 : .93;
      const drift=Math.sin(i*2.4+field.colour*1.6);
      pan.setTargetAtTime(spread*(.55*drift+.45*field.pan),time,1.3);
      gain.setTargetAtTime(field.levels[i],time,i>=9 ? .32 : 1.15);
    });
    this.wet.gain.setTargetAtTime(.49+.32*(1-field.depth),time,1.5);
  }

  volume(value,time=this.context.currentTime) {
    this.master.gain.setTargetAtTime(value,time,.055);
  }
}

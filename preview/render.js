"use strict";
const Pilot=require("../src/pilot");
const {encode}=require("jpeg-js");
const {width,height}=require("./links");
const ink=[.009,.014,.030];
function smooth(a,b,t) {
  const f=Math.min(1,Math.max(0,(t-a)/(b-a)));
  return f*f*(3-2*f);
}

// Precompute the same smooth colour cycle as FractalRenderer.palette.
function palette([dark,mid,bright,hot,rust]) {
  const stops=[[.034,.217,mid],[.213,.363,bright],[.355,.426,[1,.972,.846]],
    [.42,.525,hot],[.51,.726,rust],[.71,1,dark]];
  const table=new Float32Array(4096*3);
  for(let i=0;i<4096;i++) {
    table.set(dark,3*i);
    for(const [lo,hi,col] of stops) {
      const f=smooth(lo,hi,i/4096);
      for(let k=0;k<3;k++) table[3*i+k]+=f*(col[k]-table[3*i+k]);
    }
  }
  return table;
}
const palettes=[
  [[.028,.060,.153],[.055,.38,.56],[.61,.962,.94],[1,.719,.315],[.49,.151,.076]],
  [[.095,.036,.168],[.40,.19,.745],[.97,.68,.90],[1,.441,.228],[.534,.076,.236]],
  [[.030,.044,.051],[.22,.403,.477],[.999,.999,.96],[.555,.81,.819],[.072,.229,.279]]
].map(palette);

// CPU equivalent of the WebGL perturbation shader. The decoded orbit stays
// in its local chart even at depths that cannot be represented as a float.
async function render({zoom:z,theme,fraction}) {
  const rgba=new Uint8ClampedArray(width*height*4);
  const colors=palettes[theme], pixel=2*Math.max(1.30/height,1.62/width);
  // Preserve the glow and edge thresholds of the original 1200 px render.
  const referencePixel=pixel*.5;
  const scale=2**-fraction,[ox,oy]=z.offset(fraction);
  const {ax,ay,bx,by,tx,ty,dc,stream}=z;
  const row=2*(stream.tail+1), orbit=new Float32Array(2*row);
  stream.rows(orbit);
  const phase=Number(z.skipped%32n), first=z.skipped===1n;
  const horizon=stream.tail-(z.gained||0)*(1-fraction);
  const mask=Pilot.interiorMask(Pilot.chart(z)), side=Pilot.maskSize;
  const highlight=[1,.96,.91];

  function sample(u,v,p) {
    rgba[p]=255*ink[0]; rgba[p+1]=255*ink[1]; rgba[p+2]=255*ink[2]; rgba[p+3]=255;
    if(mask && Math.abs(u)<2.5 && Math.abs(v)<2.5 &&
      mask[Math.floor((u*.2+.5)*side)+side*Math.floor((v*.2+.5)*side)]) return;
    const r=u*u-v*v,s=2*u*v;
    const b=bx+tx*u-ty*v,c=by+ty*u+tx*v;
    let dx=ax*u-ay*v+b*r-c*s,dy=ax*v+ay*u+b*s+c*r;
    let a=ax+2*(bx*u-by*v)+3*(tx*r-ty*s);
    let h=ay+2*(bx*v+by*u)+3*(tx*s+ty*r);
    let j=0,weight=1;
    if (first) {
      const x=orbit[0]+dx,y=orbit[1]+dy,m=x-.25,q=m*m+y*y;
      if(q*(q+m)<.25*y*y-.000002 || (x+1)**2+y*y<.062498) return;
    }
    for(let i=0;i<horizon;i++) {
      let rx=orbit[j],ry=orbit[j+1];
      const x=rx+dx,y=ry+dy,d=x*x+y*y;
      if(d>256) {
        const log=.5*Math.log(d), mag=Math.max(1e-20,Math.sqrt(a*a+h*h));
        const distance=Math.sqrt(d)*log*weight/(mag*scale);
        const radius=Math.sqrt(distance),span=distance/referencePixel;
        const light=Math.min(1,Math.max(0,.5+(.4*(y*a-x*h)-.3*(x*a+y*h))/(mag*Math.sqrt(d))));
        const index=Math.round((phase+i+1-Math.log2(log))*128)&4095;
        const second=(index+11*128)&4095;
        const spec=.10*light**9, edge=.10*Math.exp(-4*radius);
        const mix=smooth(.03,.65,span), fade=smooth(0,128,horizon-i);
        const rim=.36*smooth(.005,.075,span)*(1-mix);
        const glow=Math.exp(-1.52*radius)*mix;
        for(let k=0;k<3;k++) {
          const col=colors[index*3+k]*(.67+.48*light)+spec*highlight[k]+edge*colors[second*3+k];
          rgba[p+k]=255*(ink[k]+fade*(rim*colors[3072+k]+glow*(col-ink[k])));
        }
        return;
      }
      if(d<dx*dx+dy*dy) {
        dx=x; dy=y; rx=ry=0; j=row;
      }
      const na=2*(x*a-y*h)+dc*weight;
      h=2*(x*h+y*a); a=na;
      if(a*a+h*h>1e24) { a*=2**-24; h*=2**-24; weight*=2**-24; }
      const next=(2*rx+dx)*dx-(2*ry+dy)*dy+dc*u;
      dy=(2*rx+dx)*dy+(2*ry+dy)*dx+dc*v;
      dx=next;
      j+=2;
    }
  }

  // One centre sample per thumbnail pixel, keeping the original view bounds.
  for(let y=0,p=0;y<height;y++) {
    const v=((height/2-y-.5)*pixel+oy)*scale;
    for(let x=0;x<width;x++) {
      const u=((x+.5-width/2)*pixel+ox)*scale;
      sample(u,v,p);
      p+=4;
    }
  }
  return encode({data:rgba,width,height},88).data;
}
module.exports=render;

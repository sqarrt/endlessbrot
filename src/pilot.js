// Live camera. A screen coordinate u is measured in units of 2^-depth.
// A change of course translates the entire local polynomial, including
// derivatives. It never has to add a sub-pixel delta to a global double.
const Pilot = ((orbit) => {
  "use strict";
  const {inverse, generator, blockHash} = orbit;
  const clamp = x => Math.min(1,Math.max(0,x));

  function chart(z) {
    const [x,y] = z.stream.queue[z.stream.head];
    const [cx,cy] = z.stream.center;
    const {ax,ay,bx,by,tx,ty,dc} = z;
    return {x,y,cx,cy,ax,ay,bx,by,tx,ty,dc};
  }

  // Translate z(u)=z0 + Au + Bu² + Tu³ and its Taylor coefficients.
  function shift(q,u,v) {
    const r=u*u-v*v, s=2*u*v;
    const bx=q.bx+q.tx*u-q.ty*v, by=q.by+q.tx*v+q.ty*u;
    return {
      x:q.x+q.ax*u-q.ay*v+bx*r-by*s, y:q.y+q.ax*v+q.ay*u+bx*s+by*r,
      cx:q.cx+q.dc*u, cy:q.cy+q.dc*v,
      ax:q.ax+2*(q.bx*u-q.by*v)+3*(q.tx*r-q.ty*s),
      ay:q.ay+2*(q.bx*v+q.by*u)+3*(q.tx*s+q.ty*r),
      bx:3*bx-2*q.bx, by:3*by-2*q.by, tx:q.tx, ty:q.ty, dc:q.dc
    };
  }

  // An uncoloured distance sample in screen units. A finite iteration
  // budget intentionally treats unresolved detail as dense foreground.
  function distance(q,u,v,limit) {
    const r=u*u-v*v, s=2*u*v;
    const bx=q.bx+q.tx*u-q.ty*v, by=q.by+q.tx*v+q.ty*u;
    let x=q.x+q.ax*u-q.ay*v+bx*r-by*s, y=q.y+q.ax*v+q.ay*u+bx*s+by*r;
    let dx=q.ax+2*(q.bx*u-q.by*v)+3*(q.tx*r-q.ty*s);
    let dy=q.ay+2*(q.bx*v+q.by*u)+3*(q.tx*s+q.ty*r);
    const cx=q.cx+q.dc*u, cy=q.cy+q.dc*v;
    for (let i=0; i<limit; i++) {
      const d=x*x+y*y;
      if (d>=256) return .5*Math.log(d)*Math.sqrt(d/(dx*dx+dy*dy));
      const nx=x*x-y*y+cx, nd=2*(x*dx-y*dy)+q.dc;
      dy=2*(x*dy+y*dx); dx=nd;
      y=2*x*y+cy; x=nx;
    }
    return 0;
  }

  // Pick well-spaced regions that contain detail at more than one scale.
  // This is a geometric scan of the current view, independent of palette.
  function regions(q,random) {
    const nx=31, ny=23, step=.081, grid=new Float32Array(nx*ny);
    const ox=.8*(random()-.5)-15, oy=.8*(random()-.5)-11;
    for (let j=0; j<ny; j++) for (let i=0; i<nx; i++) {
      const d=distance(q,(i+ox)*step,(j+oy)*step,112);
      grid[i+j*nx]=1/(1+18*d);
    }
    const sites=[];
    for (let j=2; j<ny-2; j++) for (let i=2; i<nx-2; i++) {
      const k=i+j*nx, u=(i+ox)*step, v=(j+oy)*step;
      const radius=Math.hypot(u,v);
      if (radius>1.0 || grid[k]<.36) continue;
      let sum=0, sum2=0, fine=0, difference=0;
      for (let l=k-2*nx; l<=k+2*nx; l+=nx) for (let h=l-2; h<=l+2; h++) {
        const value=grid[h];
        sum+=value; sum2+=value*value;
        if (value>.98) fine++;
        if (h>l-2) difference+=Math.abs(value-grid[h-1]);
        if (l>k-2*nx) difference+=Math.abs(value-grid[h-nx]);
      }
      const spread=Math.sqrt(Math.max(0,sum2/25-(sum/25)**2));
      const merit=spread + .02*difference + .10*grid[k] - .012*fine
        - .12*radius + .13*random();
      sites.push({u,v,merit});
    }
    sites.sort((a,b)=>b.merit-a.merit);
    const out=[];
    for (const p of sites) {
      if (out.some(a => (p.u-a.u)**2+(p.v-a.v)**2 < .026)) continue;
      out.push(p);
      if (out.length===22) break;
    }
    // Include the area already approached, even when the scout is sparse.
    out.push({u:0,v:0});
    return out;
  }

  // A parameter whose critical orbit lands on a repelling fixed point can
  // serve as a stable reference. The camera can leave it on the next turn.
  function pole(cx,cy,sign) {
    const [a,b]=inverse(1-4*cx,-4*cy,sign,0);
    return [.5*(1+a),.5*b];
  }

  // Follow the orbit of a promising pixel until neighbouring samples have
  // separated. The recorded directions specify a local inverse branch.
  function trace(q,u,v,reach) {
    let {x,y,cx,cy,ax,ay,dc}=shift(q,u,v);
    const path=[];
    for (let i=0; i<180; i++) {
      const d=x*x+y*y, mag=ax*ax+ay*ay;
      if (mag>=reach*reach || d>4) return mag>6 && i>0 ? path : null;
      if (d<1e-12) return null;
      path.push([x,y]);
      const nx=x*x-y*y+cx, na=2*(x*ax-y*ay)+dc;
      ay=2*(x*ay+y*ax); ax=na;
      y=2*x*y+cy; x=nx;
    }
    return null;
  }

  function pull(cx,cy,sign,path,points) {
    let [x,y]=pole(cx,cy,sign);
    if (!(4*(x*x+y*y)>1.08)) return null;
    const a=1-2*x, b=-2*y, m=a*a+b*b;
    let dx=a/m, dy=-b/m;
    if (points) points[path.length]=[x,y];
    for (let j=path.length-1; j>=0; j--) {
      [x,y]=inverse(x-cx,y-cy,path[j][0],path[j][1]);
      const norm=x*x+y*y;
      if (!(norm>1e-10)) return null;
      const f=.5/norm;
      const nx=((dx-1)*x+dy*y)*f;
      dy=(dy*x-(dx-1)*y)*f; dx=nx;
      if (points) points[j]=[x,y];
    }
    return {x,y,dx,dy};
  }

  // Newton iteration in the *local* coordinate; even at depth 1,000,000
  // the derivative used in the solve is of ordinary floating-point size.
  function target(q,u,v,path,sign) {
    const u0=u, v0=v;
    for (let pass=0; pass<10; pass++) {
      const p=shift(q,u,v);
      const w=pull(p.cx,p.cy,sign,path);
      if (!w) return;
      const a=p.ax-q.dc*w.dx, b=p.ay-q.dc*w.dy;
      const den=a*a+b*b;
      if (den<1e-18) return;
      const x=w.x-p.x, y=w.y-p.y;
      const du=(a*x+b*y)/den, dv=(a*y-b*x)/den;
      if (du*du+dv*dv<1e-20 && x*x+y*y<1e-22) {
        const points=[];
        pull(p.cx,p.cy,sign,path,points);
        p.x=w.x; p.y=w.y;
        return {p,u,v,points,sign};
      }
      u+=du; v+=dv;
      if (!((u-u0)**2+(v-v0)**2<.24 && u*u+v*v<1.1)) break;
    }
  }

  // Inspect a neighbourhood using a low-resolution distance field. Reward
  // structure in several directions, contrast and balanced negative space.
  // No named motif, colour or target order is part of the score.
  function inspect(q,scale) {
    const w=15, h=9;
    const values=new Float32Array(w*h), sectors=new Float32Array(9);
    let sum=0, sum2=0, dark=0, xx=0, yy=0, xy=0, edge=0, bends=0;
    for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
      const d=distance(q,(i-7)*.247*scale,(j-4)*.247*scale,146)/scale;
      const a=1/(1+12*d), k=i+w*j;
      values[k]=a;
      sectors[Math.floor(i/5)+3*Math.floor(j/3)]+=a;
      sum+=a; sum2+=a*a;
      if (d<.0018) dark++;
    }
    for (let j=1; j<h-1; j++) for (let i=1; i<w-1; i++) {
      const k=i+w*j;
      const x=values[k-1]-values[k+1], y=values[k-w]-values[k+w];
      xx+=x*x; yy+=y*y; xy+=x*y;
      const mag=Math.hypot(x,y);
      edge+=mag;
      const lap=4*values[k]-values[k-1]-values[k+1]-values[k+w]-values[k-w];
      bends+=Math.min(mag,Math.abs(lap));
    }
    const mean=sum/(w*h), contrast=Math.sqrt(Math.max(0,sum2/(w*h)-mean*mean));
    const variety=1-Math.hypot(xx-yy,2*xy)/(xx+yy+.00001);
    const balance=1-clamp(Math.abs(mean-.47)*2);
    const clarity=clamp((.59-dark/(w*h))*2.7)*clamp(contrast*4.9);
    const score=clarity*(.28*balance+.24*variety+.22*clamp(edge/43)
      +.15*clamp(bends/27)+.11*clamp(contrast*3.7));
    const signature=Array.from(sectors,s=>Math.round(s*255/15));
    signature.push(Math.round(variety*255),Math.round(255*dark/(w*h)));
    return {score,signature};
  }

  function difference(a,b) {
    let d=0;
    for (let i=0; i<a.length; i++) d+=Math.abs(a[i]-b[i]);
    return clamp(d/(a.length*60));
  }

  // Run a few small previews per animation frame. A candidate is judged by
  // the entire approach, so an intricate speck surrounded by empty space
  // doesn't win on the merit of a single image.
  function* search(q,seed,depth,memory) {
    const random=generator(blockHash(seed,depth));
    const sites=regions(q,random);
    yield;
    let best=null, highest=-Infinity;
    for (const {u,v} of sites) {
      const path=trace(q,u,v,72+random()*260);
      if (!path) continue;
      const sign=random()<.65 ? -1 : 1;
      const view=target(q,u,v,path,sign) || target(q,u,v,path,-sign);
      if (!view) continue;
      const {p}=view;
      const radius=Math.hypot(view.u,view.v);
      if (radius>1.02) continue;
      let total=0, low=1, variation=0, previous=null, novelty=1;
      for (const scale of [.5,.25,.125,.0625,.03125]) {
        const {score,signature}=inspect(p,scale);
        total+=score;
        low=Math.min(low,score);
        if (previous) variation+=difference(previous,signature);
        if (scale===.0625) {
          view.signature=signature;
          for (const past of memory) novelty=Math.min(novelty,difference(signature,past));
        }
        previous=signature;
      }
      const merit=.155*total+.225*low+.055*variation+.19*novelty
        - .12*radius*radius + .044*random();
      if (merit>highest) { highest=merit; best=view; }
      yield;
    }
    return best;
  }

  // Preview a future chart by advancing a shallow copy. No mutable camera
  // data is read by the search after that: pausing or changing speed cannot
  // change which candidates it evaluates.
  function predict(z,steps) {
    const copy=Object.assign(Object.create(orbit.Zoom.prototype),z);
    const s=z.stream;
    copy.stream=Object.assign(Object.create(orbit.Stream.prototype),s,{
      queue:s.queue.slice(s.head), head:0,
      landing:s.landing && {...s.landing}
    });
    for (let i=0; i<steps; i++) copy.double();
    return chart(copy);
  }

  class Camera extends orbit.Zoom {
    constructor(route,tail=512) {
      super(route,tail);
      // Start with a finite preperiodic reference as well. This makes every
      // frame self contained, even if it is shared before the first turn.
      const path=this.stream.origin.slice(1,151);
      const start=target(chart(this),0,0,path,1);
      if (!start) throw new Error("Не удалось построить начальную орбиту");
      this.stream.steer([start.p.cx,start.p.cy],start.points,start.sign,this.skipped);
      this.initial=this.stream.center.slice();
      this.seed=route.seed;
      this.memory=[];
      this.nextTurn=5n;
      this.pan=null;
      this.plan=null;
      this.choice=null;
    }

    // Both ends have zero camera velocity in the parameter plane. Expressing
    // the offset in current screen units avoids huge powers of two.
    offset(fraction) {
      const factor=this.dc*2**-fraction;
      let x=(-.735-this.initial[0])*factor, y=-this.initial[1]*factor;
      if (this.pan) {
        const t=Number(this.depth-this.pan.start)+fraction;
        if (t<4) {
          const v=clamp(t/4);
          const k=(1+1.6*t)*Math.exp((Math.LN2-1.6)*t)*(1-v*v*(3-2*v));
          x-=this.pan.u*k; y-=this.pan.v*k;
        }
      }
      return [x,y];
    }

    scout(budget=1.5) {
      if (this.choice!==null) return;
      const end=performance.now()+budget;
      if (!this.plan) {
        const q=predict(this,Number(this.nextTurn-this.depth));
        this.plan=search(q,this.seed,this.nextTurn,this.memory);
      }
      do {
        const result=this.plan.next();
        if (result.done) {
          this.choice=result.value || false;
          this.plan=null;
          return;
        }
      } while (performance.now()<end);
    }

    turn(view) {
      const {u,v,p,points,sign,signature}=view;
      this.stream.steer([p.cx,p.cy],points,sign,this.skipped);
      this.ax=p.ax; this.ay=p.ay; this.bx=p.bx; this.by=p.by;
      this.pan={start:this.depth,u,v};
      this.memory.push(signature);
      if (this.memory.length>5) this.memory.shift();
    }

    double() {
      super.double();
      if (this.depth<this.nextTurn) return;
      this.scout(Infinity);
      if (this.choice) this.turn(this.choice);
      this.nextTurn=this.depth+(this.choice ? 4n : 1n);
      this.choice=null;
    }

    // A deliberate seek follows the current reference without surveying
    // the hundreds of thousands of invisible frames. Survey the arrival.
    jump(count,last) {
      this.choice=this.plan=null;
      const arrival=last ? Math.min(count,7) : 0;
      for (let i=0; i<count-arrival; i++) super.double();
      this.pan=null;
      this.nextTurn=this.depth+1n;
      for (let i=0; i<arrival; i++) this.double();
    }
  }

  return {Camera,chart,shift,distance,regions,pole,trace,target,inspect};
})(typeof module === "undefined" ? MandelOrbit : require("./orbit"));
if (typeof module !== "undefined") module.exports=Pilot;

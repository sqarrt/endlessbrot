// Live camera. A screen coordinate u is measured in units of 2^-depth.
// A change of course translates the entire local polynomial, including
// derivatives. It never has to add a sub-pixel delta to a global double.
function createPilot(orbit) {
  "use strict";
  const {inverse, generator, blockHash} = orbit;
  const clamp = x => Math.min(1,Math.max(0,x));

  const renderTail=1024;
  const turnLength=40;
  // Screen-space motion keeps the selected point in view across 2^40.
  function panWeight(t,legacy=false) {
    const v=clamp(t/(legacy ? 4 : turnLength));
    const k=1-v*v*(3-2*v);
    return legacy ? (1+1.6*t)*Math.exp((Math.LN2-1.6)*t)*k : k;
  }

  function duration(arrival,stay,legacy=false,initial=false) {
    if (legacy) return stay ? 10 : Math.max(initial ? 18 : 16,arrival+3);
    return stay ? turnLength : Math.max(turnLength,arrival+3);
  }

  // The coordinate of a selected grid cell is all that a bookmark needs
  // for a turn. Reconstruction doesn't depend on re-ranking the other cells.
  function gridOrigin(random) {
    return [.8*(random()-.5)-15,.8*(random()-.5)-11];
  }

  function chart(z) {
    const [x,y] = z.stream.queue[z.stream.head];
    const [cx,cy] = z.stream.center;
    const {ax,ay,bx,by,tx,ty,dc} = z;
    const repeating=z.stream.landing?.remaining===0;
    return {x,y,cx,cy,ax,ay,bx,by,tx,ty,dc,repeating};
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

  // Enclose a whole square in a disk of radius r. Write the orbit as
  // z + D*w + E for |w|<=1. Squaring gives the next remainder bound
  // 2|z||E| + (|D|+|E|)^2. Only skip tiles bounded for the full horizon.
  const maskSize=128;
  function bounded(p,r) {
    let {x,y,cx,cy}=p;
    let dx=r*p.ax,dy=r*p.ay;
    let err=r*r*(Math.hypot(p.bx,p.by)+r*Math.hypot(p.tx,p.ty));
    for (let i=0;i<renderTail;i++) {
      const m=Math.sqrt(x*x+y*y), radius=Math.sqrt(dx*dx+dy*dy)+err;
      if (!(m+radius<2.1)) return false;
      err=2*m*err+radius*radius+1e-14;
      const nx=x*x-y*y+cx, nd=2*(x*dx-y*dy)+r*p.dc;
      dy=2*(x*dy+y*dx); dx=nd;
      y=2*x*y+cy; x=nx;
    }
    return true;
  }

  function interiorMask(q) {
    // A sparse survey can only disable the shortcut, never classify a tile.
    let hits=0;
    for (let y=-4;y<=4;y++) for (let x=-4;x<=4;x++) {
      if (distance(q,x*.4,y*.3,renderTail)===0) hits++;
    }
    if (hits<2) return null;
    const mask=new Uint8Array(maskSize*maskSize);
    const step=5/maskSize;
    for (let j=0;j<maskSize;j++) for (let i=0;i<maskSize;i++) {
      const p=shift(q,(i+.5)*step-2.5,(j+.5)*step-2.5);
      if (bounded(p,.71*step)) mask[i+j*maskSize]=255;
    }
    return mask;
  }

  // Pick well-spaced regions that contain detail at more than one scale.
  // This is a geometric scan of the current view, independent of palette.
  function regions(q,random) {
    const nx=31, ny=23, step=.081, grid=new Float32Array(nx*ny);
    const [ox,oy]=gridOrigin(random);
    for (let j=0; j<ny; j++) for (let i=0; i<nx; i++) {
      const d=distance(q,(i+ox)*step,(j+oy)*step,340);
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
      sites.push({u,v,merit,cell:k});
    }
    sites.sort((a,b)=>b.merit-a.merit);
    const out=[];
    for (const p of sites) {
      if (out.some(a => (p.u-a.u)**2+(p.v-a.v)**2 < .026)) continue;
      out.push(p);
      if (out.length===22) break;
    }
    // Include the area already approached, even when the scout is sparse.
    out.push({u:0,v:0,cell:1});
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
    for (let i=0; i<432; i++) {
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
  function target(q,u,v,path,sign,manual=false) {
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
      if (!((u-u0)**2+(v-v0)**2<.24 && (manual || u*u+v*v<1.1))) break;
    }
  }

  // Inspect a neighbourhood using a low-resolution distance field. Reward
  // structure in several directions, contrast and balanced negative space.
  // No named motif, colour or target order is part of the score.
  function inspect(q,scale,fine=false,legacy=false) {
    const w=fine ? 33 : 15, h=fine ? 21 : 9;
    const dx=3.458/(w-1), dy=1.976/(h-1);
    const values=new Float32Array(w*h), sectors=new Float32Array(9);
    let unresolved=0,ink=0,thread=0,open=0;
    let sum=0, sum2=0, dark=0, xx=0, yy=0, xy=0, edge=0, bends=0;
    for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
      const d=distance(q,(i-(w-1)/2)*dx*scale,(j-(h-1)/2)*dy*scale,legacy ? 360 : renderTail)/scale;
      if (!d) unresolved++;
      else if (d<.0003) ink++;
      else if (d<.01) thread++;
      else open++;
      const a=1/(1+12*d), k=i+w*j;
      values[k]=a;
      sectors[Math.floor(3*i/w)+3*Math.floor(3*j/h)]+=a;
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
    const density=91/((w-2)*(h-2));
    const score=clarity*(.28*balance+.24*variety+.22*clamp(edge*density/43)
      +.15*clamp(bends*density/27)+.11*clamp(contrast*3.7));
    const signature=Array.from(sectors,s=>Math.round(s*255/(w*h/9)));
    signature.push(Math.round(variety*255),Math.round(255*dark/(w*h)));
    // Separate true interiors from thin filaments. A web has dense strands,
    // visible detail between them and gaps wide enough to read at this scale.
    const n=w*h;
    const web=legacy ? 0 : clamp((.32-unresolved/n)*6)*clamp(ink/n*5.5)*
      clamp(thread/n*3.6)*clamp(open/n*8)*clamp((dark/n-.2)*5);
    return {score:Math.max(score,web*(.74+.14*variety+.12*clamp(bends*density/8))),signature,web};
  }

  function difference(a,b) {
    let d=0;
    for (let i=0; i<a.length; i++) d+=Math.abs(a[i]-b[i]);
    return clamp(d/(a.length*60));
  }

  // The target is reached when the common orbit prefix has consumed every
  // branch up to the selected repelling point. Follow the same derivative
  // recurrence as Zoom.advance. After d doublings its values are 2^-d
  // times the values here. An attractive intermediate frame cannot unlock
  // the camera before it has actually reached the end of the branch.
  function arrivalTime(p,points) {
    let {ax,ay,dc}=p, maximum=0;
    for (let j=0; j<points.length-1; j++) {
      maximum=Math.max(maximum,ax*ax+ay*ay);
      const [x,y]=points[j];
      const nx=2*(x*ax-y*ay)+dc;
      ay=2*(x*ay+y*ax); ax=nx;
    }
    return maximum===0 ? 0 : Math.max(0,15+Math.floor(.5*Math.log2(maximum)));
  }

  function preview(view,depth) {
    const {p,points}=view;
    const z=Object.assign(Object.create(orbit.Zoom.prototype),p,{depth,skipped:0n});
    z.stream={queue:points,head:0,center:[p.cx,p.cy],next() {
      const a=points[this.head];
      if (this.head+1<points.length) this.head++;
      return a;
    }};
    return z;
  }

  // Magnitudes of angular harmonics describe the geometry independently
  // of orientation. Compare several rings and several stages of a flight.
  const circle=Array.from({length:24},(_,j)=>{
    const a=2*Math.PI*j/24;
    return [Math.cos(a),Math.sin(a)];
  });
  const historySize=12;
  function describe(q) {
    const features=new Float64Array(11);
    for (const r of [.25,.56,1]) {
      const ring=circle.map(([x,y])=>1/(1+12*distance(q,r*x,r*y,360)));
      const mean=ring.reduce((a,b)=>a+b)/ring.length;
      let spread=0,rough=0;
      for (let j=0;j<ring.length;j++) {
        spread+=(ring[j]-mean)**2;
        rough+=Math.abs(ring[j]-ring[(j+1)%ring.length]);
      }
      features[0]+=mean;
      features[1]+=2*Math.sqrt(spread/ring.length);
      features[2]+=rough*2/ring.length;
      for (let h=1;h<=8;h++) {
        let x=0,y=0;
        for (let j=0;j<ring.length;j++) {
          const [a,b]=circle[j*h%ring.length];
          x+=ring[j]*a; y+=ring[j]*b;
        }
        features[2+h]+=clamp(5*Math.hypot(x,y)/ring.length);
      }
    }
    return features;
  }

  // Keep the 11-byte bookmark representation. Capture the route leading
  // to the pole as well as the final frame, including after link replay.
  function fingerprint(view,depth,hold) {
    const z=preview(view,depth);
    const sum=new Float64Array(11);
    let d=0;
    for (const fraction of [.25,.45,.65,1]) {
      const at=Math.round(hold*fraction);
      while (d<at) { z.double(); d++; }
      const features=describe(chart(z));
      for (let j=0;j<sum.length;j++) sum[j]+=features[j];
    }
    const image=Array.from(sum,x=>Math.round(255*clamp(x/12)));
    // Keep the landing branch in the low bit of the final harmonic.
    const positive=view.sign ? view.sign>0 : view.p.x>.5;
    image[10]=(image[10]&254) | Number(positive);
    return image;
  }

  // A dark neighbourhood alone can be slow to escape. Look for multiple
  // probes converging to the same attracting cycle beside escaping probes.
  // Use local coordinates throughout, including after many doublings.
  function rimPeriod(q) {
    if(!q.dc) return 0;
    const periods=new Uint8Array(65);
    let escaped=0, period=0;
    for(let i=0;i<12;i++) {
      const t=i*Math.PI/6;
      let {x,y,cx,cy}=shift(q,.065*Math.cos(t),.065*Math.sin(t));
      for(let n=0;n<2048 && x*x+y*y<4;n++) {
        const a=x*x-y*y+cx;
        y=2*x*y+cy; x=a;
      }
      if(x*x+y*y>=4) { escaped++; continue; }
      const a=x,b=y;
      let multiplier=1;
      for(let p=1;p<=64;p++) {
        multiplier*=4*(x*x+y*y);
        const u=x*x-y*y+cx;
        y=2*x*y+cy; x=u;
        if(x*x+y*y>=4) break;
        if((x-a)**2+(y-b)**2<1e-18) {
          if(p>=5 && multiplier<.99 && ++periods[p]>=2) period=p;
          break;
        }
      }
    }
    return escaped>=2 ? period : 0;
  }

  // Sample the journey and the destination separately. Accelerate the
  // chart between samples just as the real camera will, so a small feature
  // twenty or thirty doublings ahead can be evaluated at its own scale.
  function approach(view,depth,memory,legacy=false) {
    const z=preview(view,depth);
    const arrival=arrivalTime(view.p,view.points);
    const hold=duration(arrival,view.stay);
    let total=0, low=1, variation=0, previous=null, end=0, peak=0, web=0;
    let shape,change=0;
    const samples=14;
    for (let i=1,d=0; i<=samples; i++) {
      const at=Math.round(i*hold/samples);
      while (d<at) { z.double(); d++; }
      // Check whether structure survives at finer resolution across the
      // destination. No preference for any particular motif or symmetry.
      const k=view.stay ? 0 : panWeight(at);
      const q=k ? shift(chart(z),-view.u*k,-view.v*k) : chart(z);
      const coarse=inspect(q,1,false,legacy);
      const fine=i>samples-5 || coarse.web>.5 ? inspect(q,1,true,legacy) : coarse;
      const detail=Math.min(coarse.web,fine.web);
      peak=Math.max(peak,detail); web+=detail;
      const score=.4*coarse.score+.6*fine.score;
      // Angular magnitudes change little under rotation. A spiral merely
      // spinning in place should not earn the same credit as new geometry.
      if(!legacy) {
        const next=describe(q);
        if(shape) {
          let delta=0;
          for(let j=0;j<next.length;j++) delta+=Math.abs(next[j]-shape[j]);
          change+=clamp((delta-.65)/2.6);
        }
        shape=next;
      }
      const signature=fine.signature;
      total+=score;
      if (i>samples-3) end+=score;
      low=Math.min(low,score);
      if (previous) variation+=difference(previous,signature);
      previous=signature;
    }
    const signature=fingerprint(view,depth,hold);
    let repeat=0;
    for (let i=0;i<memory.length;i++) {
      const age=memory.length-1-i;
      const match=1-clamp(difference(signature,memory[i])*3);
      repeat=Math.max(repeat,match/(1+.08*age));
    }
    const merit=.42*total/samples+.12*low+.30*end/3+.21*variation/(samples-1)
      -.35*repeat-.20*clamp((hold-arrival-4)/18);
    const bonus=legacy ? 0 : .18*peak+.12*clamp(web/4)
      +.32*change/(samples-1)-.17*variation/(samples-1)
      -.16*clamp((hold-arrival-4)/6)-.09*clamp((web-7)/5);
    return {merit:merit+bonus,hold,signature,arrival};
  }

  // The original 31 x 23 grid never uses codes 713..1023. Reuse 289
  // of those codes for deeper paths from the central 17 x 17 cells.
  // This keeps old turn codes and the length of shared links unchanged.
  const extended=31*23;
  function deeper(q,u,v,path,sign,seed,depth,cell) {
    const random=generator(blockHash(seed^cell,depth));
    const extra=[];
    // Extend the inverse itinerary before returning to a fixed point.
    // Aim for an arrival close to the end of the pan, not halfway through.
    let length=15, best, error=Infinity;
    for (let pass=0;pass<5 && length>0;pass++) {
      length=Math.min(length,432-path.length,48);
      while (extra.length<length) extra.push([random()-.5,random()-.5]);
      const view=target(q,u,v,path.concat(extra.slice(0,length)),sign);
      if (!view) break;
      const delta=36-arrivalTime(view.p,view.points);
      if (Math.abs(delta)<error) { best=view; error=Math.abs(delta); }
      if (!Number.isFinite(delta) || Math.abs(delta)<=1) break;
      length+=Math.round(delta*.8);
    }
    return best;
  }

  // Follow the critical orbit for part of the inverse itinerary. Returning
  // near zero folds a branch into finer branches instead of immediately
  // winding around a fixed point. Fit the detour to the current leg.
  const branchStart=extended+17*17;
  function branching(q,u,v,path,sign) {
    const guide=[];
    let x=0,y=0;
    for(let i=path.length;i<432 && x*x+y*y<4;i++) {
      guide.push([x,y]);
      const a=x*x-y*y+q.cx;
      y=2*x*y+q.cy; x=a;
    }
    let lo=6,hi=guide.length,best,error=Infinity;
    for(let i=0;i<7 && lo<=hi;i++) {
      const n=Math.floor((lo+hi)/2);
      const view=target(q,u,v,path.concat(guide.slice(0,n)),sign);
      if(!view) { hi=n-1; continue; }
      const delta=36-arrivalTime(view.p,view.points);
      if(Math.abs(delta)<error) { best=view; error=Math.abs(delta); }
      if(error<=1) break;
      if(delta>0) lo=n+1;
      else hi=n-1;
    }
    return error<=7 ? best : null;
  }

  function replayTurn(q,seed,depth,code,legacy) {
    let view;
    if (code===0) {
      view={p:q,points:[[q.x,q.y]],stay:true};
    } else {
      const cell=code&1023;
      const [ox,oy]=gridOrigin(generator(blockHash(seed,depth)));
      const branch=cell>=branchStart;
      const long=cell>=extended && !branch;
      const grid=long ? 7+(cell-extended)%17+31*(3+Math.floor((cell-extended)/17)) : cell;
      const site=branch && regions(q,generator(blockHash(seed,depth)))[cell-branchStart];
      const u=site ? site.u : grid===1 ? 0 : (grid%31+ox)*.081;
      const v=site ? site.v : grid===1 ? 0 : (Math.floor(grid/31)+oy)*.081;
      const path=trace(q,u,v,4096);
      const sign=code&1024 ? 1 : -1;
      view=path && (branch ? branching(q,u,v,path,sign) : long ? deeper(q,u,v,path,sign,seed,depth,cell) : target(q,u,v,path,sign));
      if (!view) throw new Error("Не удалось восстановить поворот");
      view.cell=cell;
    }
    view.hold=duration(arrivalTime(view.p,view.points),view.stay,legacy);
    view.signature=fingerprint(view,depth,view.hold);
    return view;
  }

  // Penalize completed cycles of any period fitting into the history.
  // A different itinerary may still win on visual merit at the same pole.
  function cycleCost(memory,sign) {
    const branch=memory.map(image=>image[10]&1);
    branch.push(Number(sign>0));
    let cost=0;
    for (let period=1;period*2<=branch.length;period++) {
      let matched=0;
      for (let i=branch.length-1;i>=period && branch[i]===branch[i-period];i--) matched++;
      if (matched>=period) cost=Math.max(cost,.04*Math.min(5,matched));
    }
    return cost;
  }

  // Run a few small previews per animation frame. A candidate is judged by
  // the entire approach, so an intricate speck surrounded by empty space
  // doesn't win on the merit of a single image.
  function* search(q,seed,depth,memory,legacySearch=false) {
    const random=generator(blockHash(seed,depth));
    const straight=approach({p:q,points:[[q.x,q.y]],stay:true},depth,memory,legacySearch);
    const sites=regions(q,random);
    yield;
    let best=null, highest=-Infinity;
    // The remaining 22 bookmark codes identify an alternate path through
    // a reproducible site. Keep the original site order for old seed links.
    if(!legacySearch) sites.push(...sites.slice(0,10).map(({u,v},i)=>({u,v,cell:branchStart+i})));
    for (const {u,v,cell} of sites) {
      const path=trace(q,u,v,4096);
      if (!path) continue;
      const x=cell%31-7,y=Math.floor(cell/31)-3;
      const branch=cell>=branchStart;
      const long=!branch && x>=0 && x<17 && y>=0 && y<17;
      for (const sign of [-1,1]) {
        const key=long ? extended+x+17*y : cell;
        const view=long && deeper(q,u,v,path,sign,seed,depth,key);
        const candidate=branch ? branching(q,u,v,path,sign) : view || target(q,u,v,path,sign);
        if (!candidate) continue;
        const radius=Math.hypot(candidate.u,candidate.v);
        if (radius>1.02 || (q.repeating && radius<.06)) continue;
        const rating=approach(candidate,depth,memory,legacySearch);
        const familiarity=cycleCost(memory,sign);
        // Keep the journey score and the repetition penalty in control.
        const rim=legacySearch ? 0 : rimPeriod(candidate.p);
        const merit=rating.merit+(rim ? .13 : 0)-.19*radius*radius-.06*radius+.012*random()-familiarity;
        if (merit>highest) {
          highest=merit; best={...candidate,...rating,rim,cell:view ? key : cell};
        }
        yield;
      }
    }
    // An already interesting forward view wins close calls. Re-evaluate
    // later without changing the reference or starting a new pan.
    // At the fixed point, going straight only magnifies a rotating
    // self-similar motif forever. Prefer a new composition in that case.
    const repeated=q.repeating ? .31 : 0;
    if (!best || highest<straight.merit+.055-repeated) {
      return {...straight,stay:true};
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

  function initialTarget(z,route) {
    const q=chart(z), origin=z.stream.origin;
    const m=route.landmark;
    if (m?.expansion) {
      // Centre the actual rotating landmark, not a neighbouring filament.
      const direct=target(q,0,0,origin.slice(1,route.prefix),-1);
      if (direct) return direct;
    }
    // Keep an island fly-by close to its selected boundary. Elsewhere use
    // the local derivative to resolve a target inside the starting region.
    const magnification=m?.size ? (m.kind==="rim" ? 512 : 64)/m.size : 8192;
    const limit=m?.kind==="rim" ? 432 : 150;
    let ax=1,ay=0;
    for (let j=1; j<=limit; j++) {
      const [x,y]=origin[j];
      [ax,ay]=[2*(x*ax-y*ay)+1,2*(x*ay+y*ax)];
      if (Math.hypot(ax,ay)<magnification && j<limit) continue;
      const path=origin.slice(1,j+1);
      const view=target(q,0,0,path,-1) || target(q,0,0,path,1);
      if (view) return view;
    }
  }

  // A finite pixel may cover an escaping point or an interior. Search
  // outwards for the closest stable branch, never a distant substitute.
  function resolveAim(q,x,y,sign) {
    const path=trace(q,x,y,65536);
    return path && target(q,x,y,path,sign,true);
  }

  function near(q,x,y,scale) {
    let best, error=.08*scale;
    for (const r of [0,.001,.004,.012,.03,.05,.075]) {
      if (best && r*scale>2*error) break;
      const count=r ? 16 : 1;
      for (let i=0;i<count;i++) {
        const a=i*2*Math.PI/count;
        const u=Math.fround(x+r*scale*Math.cos(a));
        const v=Math.fround(y+r*scale*Math.sin(a));
        for (const sign of [-1,1]) {
          const view=resolveAim(q,u,v,sign);
          if (!view) continue;
          const d=Math.hypot(view.u-x,view.v-y);
          if (!(d<error) || arrivalTime(view.p,view.points)>200) continue;
          best={view,u,v,sign}; error=d;
        }
      }
    }
    return best;
  }

  class Camera extends orbit.Zoom {
    constructor(route,tail=renderTail,legacyLegs=0,liveStart=false) {
      super(route,tail);
      // Start with a finite preperiodic reference as well. This makes every
      // frame self contained, even if it is shared before the first turn.
      let start=initialTarget(this,route);
      if (!start) throw new Error("Не удалось построить начальную орбиту");
      // Fill the first approach with a detour if it would otherwise spend
      // many doublings on the terminal spiral. Old routes retain their start.
      let detour=false;
      if(liveStart && arrivalTime(start.p,start.points)<32) {
        const next=branching(chart(this),0,0,start.points.slice(0,-1),start.sign);
        if(next && arrivalTime(next.p,next.points)>=34 &&
           Math.hypot(next.p.cx-start.p.cx,next.p.cy-start.p.cy)<.0003) {
          start=next;
          detour=true;
        }
      }
      this.nextTurn=BigInt(duration(arrivalTime(start.p,start.points),false,legacyLegs>0,true));
      this.stream.steer([start.p.cx,start.p.cy],start.points,start.sign,this.skipped);
      this.initial=this.stream.center.slice();
      this.seed=route.seed;
      this.gained=0;
      this.memory=[];
      this.pan=null;
      this.plan=null;
      this.choice=null;
      this.tour=detour ? null : {turns:[],jumps:[],aims:[],legacyLegs};
    }

    // A shared view has a finite forward orbit which may escape. Choose
    // a nearby stable branch only once playback or a seek actually starts.
    resume(phase=this.sharedPhase) {
      if(!this.stream.forward)return true;
      if(this.aim(0,0,phase))return true;
      const q=chart(this),random=generator(this.seed);
      for(const {u,v} of regions(q,random)){
        for(const sign of [-1,1])if(this.aim(u,v,phase,sign))return true;
      }
      // At overview scales the centre can be deep inside a component.
      // Look farther out in rings without moving the displayed centre.
      for(const r of [.12,.3,.6,1,1.5,2,3,5,8]){
        for(let i=0;i<48;i++){
          const a=i*2*Math.PI/48,x=r*Math.cos(a),y=r*Math.sin(a);
          for(const sign of [-1,1])if(this.aim(x,y,phase,sign))return true;
        }
      }
      return false;
    }

    offset(fraction) {
      const factor=this.dc*2**-fraction;
      let x=(-.735-this.initial[0])*factor, y=-this.initial[1]*factor;
      if (this.pan) {
        const {start,phase=0,legacy,u,v}=this.pan;
        const t=Number(this.depth-start)+fraction-phase;
        if (t<(legacy ? 4 : turnLength)) {
          const k=panWeight(t,legacy);
          x-=u*k; y-=v*k;
        }
      }
      return [x,y];
    }

    // x,y are local chart coordinates at this integer depth. Retain the
    // old screen centre even when interrupting another fractional pan.
    aim(x,y,phase,sign=0) {
      const q=chart(this);
      const hit=sign ? {view:resolveAim(q,x,y,sign),u:x,v:y,sign}
                     : near(q,x,y,2**-phase);
      if (!hit?.view) return false;
      const {view}=hit;
      const [ox,oy]=this.offset(phase);
      const u=view.u*2**phase-ox, v=view.v*2**phase-oy;
      if (Math.hypot(u,v)>16) return false;
      const arrival=arrivalTime(view.p,view.points);
      if (!(arrival<=200)) return false;
      this.initial=[-.735,0];
      this.turn(view);
      this.pan={start:this.depth,phase,u,v};
      this.plan=this.choice=null;
      this.nextTurn=this.depth+BigInt(Math.max(Math.ceil(turnLength+phase),
        arrival+3));
      if (this.tour) {
        this.tour.aims.push({at:this.depth,u:hit.u,v:hit.v,phase,sign:hit.sign});
        if (this.tour.aims.length>16) this.tour=null;
      }
      return true;
    }

    scout(budget=1.5) {
      if (this.choice!==null) return;
      const end=performance.now()+budget;
      if (!this.plan) {
        const q=predict(this,Number(this.nextTurn-this.depth));
        this.plan=search(q,this.seed,this.nextTurn,this.memory,this.legacySearch);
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
      const {u,v,p,points,sign}=view;
      this.stream.steer([p.cx,p.cy],points,sign,this.skipped);
      this.ax=p.ax; this.ay=p.ay; this.bx=p.bx; this.by=p.by;
      this.pan={start:this.depth,u,v};
    }

    double() {
      if (this.stream.forward && !this.resume()) throw Error('No nearby reference');
      const previous=this.skipped;
      super.double();
      // Keep the absolute escape horizon continuous as the common
      // prefix advances. Only this small local difference goes to WebGL.
      this.gained=Number(this.skipped-previous);
      if (this.depth<this.nextTurn) return;
      if (this.stream.landing.remaining>0) {
        this.plan=this.choice=null;
        this.nextTurn=this.depth+3n;
        return;
      }
      if (this.replay) {
        const code=this.replay.pop();
        if (code===undefined) throw new Error("В ссылке пропущен поворот");
        const legacy=this.tour.turns.length+1<this.tour.legacyLegs;
        this.choice=replayTurn(chart(this),this.seed,this.depth,code,legacy);
      } else {
        this.scout(Infinity);
      }
      if (this.tour) {
        const v=this.choice;
        this.tour.turns.push(v.stay ? 0 : v.cell+(v.sign>0 ? 1024 : 0));
        if (this.tour.turns.length>180) this.tour=null;
      }
      if (!this.choice.stay) {
        this.turn(this.choice);
        if (this.replay && this.tour.turns.length<=this.tour.legacyLegs) this.pan.legacy=true;
      }
      this.memory.push(this.choice.signature);
      if (this.memory.length>historySize) this.memory.shift();
      this.nextTurn=this.depth+BigInt(this.choice.hold);
      this.choice=null;
    }

    // A deliberate seek follows the current reference without surveying
    // the hundreds of thousands of invisible frames. Survey the arrival.
    jump(count,last) {
      if (this.stream.forward && !this.resume()) throw Error('No nearby reference');
      if (this.tour) {
        const log=this.tour;
        log.from ??= this.depth;
        if (last) {
          log.jumps.push({at:log.from,amount:this.depth+BigInt(count)-log.from});
          delete log.from;
          if (log.jumps.length>40) this.tour=null;
        }
      }
      this.choice=this.plan=null;
      const arrival=last ? Math.min(count,7) : 0;
      for (let i=0; i<count-arrival; i++) super.double();
      this.pan=null;
      this.nextTurn=this.depth+1n;
      for (let i=0; i<arrival; i++) this.double();
    }
  }

  function study({q,seed,depth,memory}) {
    const plan=search(q,seed,depth,memory);
    let result;
    do { result=plan.next(); } while (!result.done);
    return result.value;
  }

  return {maskSize,interiorMask,rimPeriod,renderTail,cycleCost,historySize,turnLength,Camera,chart,shift,distance,regions,pole,trace,target,inspect,arrivalTime,predict,study};
}
const Pilot = createPilot(typeof module === "undefined" ? MandelOrbit : require("./orbit"));
if (typeof module !== "undefined") module.exports=Pilot;

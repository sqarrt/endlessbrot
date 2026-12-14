// Public v5 links store a local chart. Legacy routes and bookmarks remain readable.
const Position = ((orbit,pilot,sights,director) => {
  "use strict";
  const legacy="#v1.", prefix="#2";
  const kinds=["spiral","crown","island","lace"];
  const axes=[[1,0],[0,1],[-1,0],[0,-1]];
  const fields=["ax","ay","bx","by","tx","ty"];
  const oldTail=512;

  function check(valid) {
    if (!valid) throw new Error("Ссылка повреждена или устарела");
  }
  function hash(bytes) {
    let h=2166136261;
    for (const byte of bytes) h=Math.imul(h^byte,16777619);
    return h>>>0;
  }
  function direction([x,y]) {
    return Math.abs(x)>Math.abs(y) ? (x>0 ? 0 : 2) : (y>0 ? 1 : 3);
  }

  function base64(data) {
    return btoa(String.fromCharCode(...data))
      .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  }
  function parse(fragment,marker) {
    check(fragment.startsWith(marker) && fragment.length<2048);
    const code=fragment.slice(marker.length);
    check(/^[A-Za-z0-9_-]+$/.test(code));
    const raw=atob(code.replaceAll("-","+").replaceAll("_","/"));
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
  }

  // v2 uses 11 bits per turn (grid position + inverse branch). Speed
  // and palette share space with the origin descriptor. Preserve every
  // bit of the frame time, including in the middle of a camera movement.
  function encode(z,fraction,rate,theme) {
    if (z.stream.local) return share(z,fraction,rate,theme);
    const route=z.stream.route, log=z.tour;
    if (!route || !log || route.landmark?.kind==="rim" || log.from!==undefined) return snapshot(z,fraction,rate,theme);
    const data=[];
    const put16=n=>data.push(n&255,n>>>8&255);
    const variable=n=>{
      do {
        const low=n&127;
        n>>>=7;
        data.push(low+(n ? 128 : 0));
      } while (n);
    };
    const kind=kinds.indexOf(route.landmark?.kind);
    const origin=kind<0 ? 32768 : kind*1024+route.anchor;
    put16(z.seed); put16(z.seed>>>16);
    put16(origin|((4+Math.log2(rate))<<12));
    const exact=Math.round(fraction*10000);
    const format=fraction===0 ? 0 : exact/10000===fraction ? 1 : 2;
    // Old links implicitly use short legs up to the last recorded turn.
    // Carry a single boundary byte only when extending an old flight.
    const timing=log.legacyLegs===log.turns.length ? 0 : log.legacyLegs ? 64 : 32;
    data.push(theme|(format<<2)|(log.jumps.length ? 16 : 0)|timing|(log.aims.length ? 128 : 0));
    if (timing===64) data.push(log.legacyLegs);
    if (format===1) put16(exact);
    if (format===2) {
      const buffer=new ArrayBuffer(8);
      new DataView(buffer).setFloat64(0,fraction,true);
      data.push(...new Uint8Array(buffer));
    }
    // Store only each accepted probe, not the search around the cursor.
    if (log.aims.length) {
      data.push(log.aims.length);
      const record=new DataView(new ArrayBuffer(20));
      for (const {at,u,v,phase,sign} of log.aims) {
        record.setUint32(0,Number(at)*2+(sign===1 ? 1 : 0),true);
        record.setFloat32(4,u,true); record.setFloat32(8,v,true);
        record.setFloat64(12,phase,true);
        data.push(...new Uint8Array(record.buffer));
      }
    }
    let previous=0n;
    if (log.jumps.length) {
      data.push(log.jumps.length);
      for (const {at,amount} of log.jumps) {
        if (amount!==4096n && amount!==1000000n) return snapshot(z,fraction,rate,theme);
        variable(2*Number(at-previous)+(amount===1000000n ? 1 : 0));
        previous=at+amount;
      }
    }
    variable(Number(z.depth-previous));
    let bits=0,n=0;
    for (const code of log.turns) {
      bits|=code<<n; n+=11;
      while (n>=8) { data.push(bits&255); bits>>>=8; n-=8; }
    }
    if (n) data.push(bits);
    put16(hash(data));
    return prefix+base64(data);
  }

  function signature(data,turns) {
    return hash([...data.subarray(0,10),...turns.flatMap(n=>[n&255,n>>8])])&255;
  }

  function start(seed,origin,legacyLegs) {
    let route;
    if(origin&32768) route=orbit.choose(seed);
    else {
      const anchor=origin&1023;
      route=sights.aim(anchor,kinds[(origin>>10)&3]);
      check(route && director.plan(route,anchor,seed));
    }
    return new pilot.Camera(route,pilot.renderTail,legacyLegs);
  }

  function readSeed(fragment) {
    check(fragment.length===17);
    const bytes=parse(fragment,"#4"),view=new DataView(bytes.buffer);
    check(base64(bytes)===fragment.slice(2));
    const seed=view.getUint32(0,true),packed=view.getUint32(4,true);
    const origin=packed&8191,theme=(packed>>13)&3,rate=2**(((packed>>15)&7)-4);
    const fraction=view.getUint16(8,true)/64000,index=packed>>>18;
    check(theme<3 && origin<=4096 && fraction<1);
    const zoom=start(seed,origin===4096?32768:origin,0);
    // Seed-only v4 links replay the original ranking, then use the live pilot.
    zoom.legacySearch=true;
    const pair=index-1025;
    const steps=pair<0?index:Math.floor((Math.sqrt(1+4*pair)-1)/2);
    const at=pair<0?-1:(pair-steps*(steps+1))>>1;
    for(let i=0;i<=steps;i++) {
      if(i===at) zoom.jump(pair&1?1000000:4096,true);
      if(i<steps) zoom.double();
    }
    delete zoom.legacySearch;
    check(signature(bytes,zoom.tour.turns)===bytes[10]);
    return {zoom,theme,rate,fraction};
  }

  // v5 is exactly 30 bytes (40 base64url characters). The first six
  // bits spell "5". The last byte is CRC-8 over the preceding 29 bytes.
  // [depth, fractional depth, c, z, first, second, third, gain]
  const standard=[
    [10,16,31,33,19,9,0,4],
    [22,16,29,32,18,9,0,0],
    [32,14,27,31,17,9,0,0]
  ];
  const extended=[
    [10,14,26,29,17,15,7,0],
    [22,14,25,29,15,13,6,0],
    [32,14,24,28,14,12,5,0],
    [54,14,21,25,12,10,4,0]
  ];
  function checksum(bytes) {
    let crc=0;
    for(const b of bytes) {
      crc^=b;
      for(let i=0;i<8;i++) crc=((crc<<1)^(crc&128?7:0))&255;
    }
    return crc;
  }

  // Keep fine steps around zero. Reserve the outer eighth for the rare
  // larger derivatives that occur near critical returns.
  function compress(x) {
    const a=Math.abs(x);
    return a<=1 ? x*.875 : Math.sign(x)*(.875+Math.log2(a)/160);
  }
  function expand(x) {
    const a=Math.abs(x);
    return a<=.875 ? x/.875 : Math.sign(x)*2**((a-.875)*160);
  }

  function share(z,fraction,rate,theme) {
    const s=z.stream,depth=z.depth;
    const [u,v]=z.offset(fraction).map(x=>x*2**-fraction);
    // Translate the local polynomial so its origin is the visible pixel
    // at the centre, including any unfinished pan. Keep the first three
    // derivatives in local units even when dc has fallen to zero.
    const r=u*u-v*v,t=2*u*v;
    const ax=z.ax+2*(z.bx*u-z.by*v)+3*(z.tx*r-z.ty*t);
    const ay=z.ay+2*(z.bx*v+z.by*u)+3*(z.tx*t+z.ty*r);
    const bx=z.bx+3*(z.tx*u-z.ty*v),by=z.by+3*(z.tx*v+z.ty*u);
    const wide=depth>=2n**32n || (z.skipped!==1n && Math.max(Math.abs(ax),Math.abs(ay))>=2**-12) ||
      Math.max(Math.abs(bx),Math.abs(by))>1.9e-7 || Math.max(Math.abs(z.tx),Math.abs(z.ty))>2**-32;
    const size=depth<1024n?0:depth<4194304n?1:depth<2n**32n?2:3;
    const [D,F,C,Z,A,B,T,G]=wide?extended[size]:standard[size];
    let bits="";
    function put(x,n) {
      const val=BigInt(x);
      check(val>=0n && val<(1n<<BigInt(n)));
      bits+=val.toString(2).padStart(n,"0");
    }
    function fixed(x,n,scale) {
      const unit=2**(n-1);
      const i=Math.min(unit-1,Math.round(x*unit/scale));
      check(Math.abs(x)<=scale);
      put(i+unit,n);
      return i*scale/unit;
    }
    put(57,6); put(wide?3:size,2);
    if(wide) put(size,2);
    put(depth,D); put(Math.min(2**F-1,Math.round(fraction*2**F)),F);
    put(4+Math.log2(rate),3); put(theme,2); put(z.skipped%32n,5);
    if(G) put(Math.min(2**G-1,z.gained||0),G);
    const cx=fixed(s.center[0]+z.dc*u,C,2)-z.dc*u;
    const cy=fixed(s.center[1]+z.dc*v,C,2)-z.dc*v;
    let [x,y]=s.queue[s.head];
    if(z.skipped===1n) { x=cx;y=cy; }
    else if(!s.forward) {
      // Keep the same inverse branches when rounding the parameter.
      [x,y]=pilot.pole(cx,cy,s.landing.sign);
      for(let j=s.landing.remaining-1;j>=0;j--)
        [x,y]=orbit.inverse(x-cx,y-cy,...s.queue[s.head+j]);
    }
    const b=z.bx+z.tx*u-z.ty*v,c=z.by+z.tx*v+z.ty*u;
    fixed(x+z.ax*u-z.ay*v+b*r-c*t,Z,2);
    fixed(y+z.ax*v+z.ay*u+b*t+c*r,Z,2);
    for(const a of [ax,ay]){
      const value=z.skipped===1n?0:a;
      if(wide) fixed(compress(value*2**12),A,1);
      else fixed(value,A,2**-12);
    }
    for(const a of [bx,by])
      fixed(wide?compress(a*2**15):Math.asinh(a*2**27),B,wide?1:4);
    if(T) for(const a of [z.tx,z.ty]) fixed(compress(a*2**27),T,1);
    check(bits.length===232);
    const bytes=bits.match(/.{8}/g).map(x=>parseInt(x,2));
    bytes.push(checksum(bytes));
    return "#"+base64(bytes);
  }

  function readView(fragment) {
    check(fragment.length===41);
    const bytes=parse(fragment,"#");
    check(bytes.length===30 && checksum(bytes.subarray(0,29))===bytes[29]);
    const bits=Array.from(bytes,b=>b.toString(2).padStart(8,"0")).join("");
    let pos=6;
    function take(n){pos+=n;return parseInt(bits.slice(pos-n,pos),2)}
    const fixed=(n,scale)=>(take(n)/2**(n-1)-1)*scale;
    const mode=take(2),wide=mode===3;
    const [D,F,C,Z,A,B,T,G]=wide?extended[take(2)]:standard[mode];
    const depth=BigInt("0b"+bits.slice(pos,pos+D));pos+=D;
    const fraction=take(F)/2**F,rate=2**(take(3)-4),theme=take(2),phase=take(5);
    const gained=G?take(G):0,first=depth<=14n;
    check(theme<3 && (!first || phase===1));
    const center=[fixed(C,2),fixed(C,2)];
    let x=fixed(Z,2),y=fixed(Z,2);
    const dc=depth>96n?0:2**-Number(depth);
    const linear=()=>wide?expand(fixed(A,1))/2**12:fixed(A,2**-12);
    const quadratic=()=>wide?expand(fixed(B,1))/2**15:Math.sinh(fixed(B,4))/2**27;
    const cubic=()=>T?expand(fixed(T,1))/2**27:0;
    const a=linear(),b=linear(),ax=first?dc:a,ay=first?0:b;
    const bx=quadratic(),by=quadratic(),tx=cubic(),ty=cubic();
    check(Math.hypot(...center)<2.01 && Math.hypot(x,y)<2.01 && Math.hypot(ax,ay)>1e-8);
    // This finite orbit is for the paused frame only. Before advancing,
    // attach the camera to a nearby expanding reference (Camera.resume).
    const queue=[],tail=pilot.renderTail;
    for(let j=0;j<=tail;j++){
      queue.push([x,y]);
      if(x*x+y*y<=1024)[x,y]=[x*x-y*y+center[0],2*x*y+center[1]];
    }
    const stream=Object.assign(Object.create(orbit.Stream.prototype),
      {center,queue,head:0,tail,local:true,forward:true});
    stream.rebuildOrigin();
    const zoom=Object.assign(Object.create(pilot.Camera.prototype),{
      depth,skipped:first?1n:BigInt(32+phase),gained,dc,ax,ay,bx,by,tx,ty,stream,
      initial:[-.735,0],memory:[],seed:hash(bytes),tour:null,pan:null,
      choice:null,plan:null,nextTurn:depth+1n,sharedPhase:fraction
    });
    return {zoom,theme,rate,fraction};
  }

  function readFrame(fragment) {
    const bytes=parse(fragment,"#3"),data=new DataView(bytes.buffer);
    const end=bytes.length-2,seed=hash(bytes.subarray(0,end));
    check(end>=24 && end<=130 && (seed&65535)===data.getUint16(end,true));
    let pos=0;
    function uint() {
      let n=0n,shift=0n,b;
      do {
        check(pos<end && shift<70n);
        b=bytes[pos++];
        n|=BigInt(b&127)<<shift;
        shift+=7n;
      } while(b&128);
      return n;
    }
    function number(wide=false) {
      const n=wide?data.getFloat64(pos,true):data.getFloat32(pos,true);
      pos+=wide?8:4;
      check(Number.isFinite(n) && Math.abs(n)<32);
      return n;
    }
    const flags=bytes[pos++],theme=flags&3,rate=2**(((flags>>2)&7)-4);
    const sign=flags&32?1:-1,tail=flags&128?oldTail:pilot.renderTail;
    const depth=uint(),skipped=uint(),gained=Number(uint()),size=Number(uint());
    const wide=size>=512,remaining=size-(wide?512:0);
    check(theme<3 && skipped>=1n && gained<=Number(skipped) && gained<=65535 && remaining<=432);
    const fraction=(bytes[pos++]|bytes[pos++]<<8|bytes[pos++]<<16)/0x1000000;
    const center=[number(wide),number(wide)], [cx,cy]=center;
    check(Math.hypot(cx,cy)<=2.001);
    const z=Object.create(pilot.Camera.prototype);
    const dc=depth>96n?0:2**-Number(depth);
    Object.assign(z,{depth,skipped,gained,seed,dc,initial:[-.735,0],memory:[],
      tour:null,plan:null,choice:null,pan:null});
    if(skipped===1n) {
      check(depth<=14n);
      Object.assign(z,{ax:dc,ay:0,bx:0,by:0,tx:0,ty:0});
    } else {
      for(const name of fields) z[name]=compact();
      check(Math.hypot(z.ax,z.ay)>1e-8 && Math.hypot(z.ax,z.ay)<.005);
    }
    function compact() {
      if(skipped===1n) return number();
      const word=new DataView(new ArrayBuffer(4));
      word.setUint32(0,bytes[pos++]<<8|bytes[pos++]<<16|bytes[pos++]<<24,true);
      const n=word.getFloat32(0,true);
      check(Number.isFinite(n) && Math.abs(n)<32);
      return n;
    }
    if(flags&64) z.pan={start:depth,phase:fraction,u:-compact(),v:-compact()};
    check(pos+Math.ceil(remaining/8)===end);
    const point=pilot.pole(cx,cy,sign);
    check(Math.hypot(...point)>.519);
    const queue=new Array(remaining+1);
    queue[remaining]=point;
    for(let j=remaining-1;j>=0;j--) {
      const branch=bytes[pos+(j>>3)]&(1<<(j%8))?-1:1;
      const x=queue[j+1][0]-cx,y=queue[j+1][1]-cy;
      queue[j]=orbit.inverse(x,y,x>=0?branch:0,x>=0?0:branch);
      check(Math.hypot(...queue[j])>1e-10);
    }
    if(skipped===1n) check(Math.hypot(queue[0][0]-cx,queue[0][1]-cy)<1e-6);
    const stream=z.stream=Object.create(orbit.Stream.prototype);
    Object.assign(stream,{center,tail,head:0,queue,landing:{point,sign,remaining},local:true});
    stream.fill();
    stream.rebuildOrigin();
    z.nextTurn=depth+BigInt(z.pan?pilot.turnLength+1:1);
    return {zoom:z,fraction,theme,rate};
  }

  function decode(fragment) {
    if (fragment.startsWith("#5")) return readView(fragment);
    if (fragment.startsWith("#4")) return readSeed(fragment);
    if (fragment.startsWith("#3")) return readFrame(fragment);
    if (fragment.startsWith(legacy)) return restore(fragment);
    const bytes=parse(fragment,prefix), data=new DataView(bytes.buffer);
    const end=bytes.length-2;
    check(end>=8 && (hash(bytes.subarray(0,end))&65535)===data.getUint16(end,true));
    let pos=0;
    const byte=()=>{check(pos<end); return bytes[pos++];};
    const variable=()=>{
      let n=0,shift=0,b;
      do {
        check(shift<=14);
        b=byte(); n|=(b&127)<<shift; shift+=7;
      } while (b>=128);
      return n;
    };
    const seed=data.getUint32(pos,true); pos+=4;
    const origin=data.getUint16(pos,true); pos+=2;
    const rate=2**(((origin>>12)&7)-4);
    const flags=byte(), theme=flags&3, format=(flags>>2)&3;
    check(theme<3 && format<3 && (flags&96)!==96);
    const legacyLegs=flags&64 ? byte() : flags&32 ? 0 : null;
    const fraction=format===2 ? data.getFloat64(pos,true) :
      format===1 ? data.getUint16(pos,true)/10000 : 0;
    pos+=format===2 ? 8 : format===1 ? 2 : 0;
    check(fraction>=0 && fraction<1);
    const aimCount=flags&128 ? byte() : 0;
    check(aimCount<=16 && pos+20*aimCount<=end);
    const aims=Array.from({length:aimCount},()=>{
      const key=data.getUint32(pos,true);
      const u=data.getFloat32(pos+4,true),v=data.getFloat32(pos+8,true);
      const phase=data.getFloat64(pos+12,true);
      check(Math.hypot(u,v)<=32 && phase>=0 && phase<1);
      pos+=20;
      return {at:BigInt(key>>>1),u,v,phase,sign:key&1 ? 1 : -1};
    });
    const count=flags&16 ? byte() : 0;
    check(count<=40);
    const jumps=Array.from({length:count},variable);
    const last=variable();
    check(last+jumps.reduce((s,j)=>s+(j>>1),0)<65536);
    const turns=[];
    let bits=0,n=0;
    while (pos<end) {
      bits|=byte()<<n; n+=8;
      if (n>=11) { turns.push(bits&2047); bits>>>=11; n-=11; }
    }
    check(n<8 && !bits && turns.length<=180);
    check(legacyLegs===null || legacyLegs<=turns.length);
    const zoom=start(seed,origin,legacyLegs ?? turns.length);
    zoom.replay=turns.reverse();
    function advance(steps) {
      for (let i=0; i<=steps; i++) {
        if (i) zoom.double();
        while (aims.length && aims[0].at===zoom.depth) {
          const {u,v,phase,sign}=aims.shift();
          check(zoom.aim(u,v,phase,sign));
        }
      }
    }
    for (const j of jumps) {
      advance(j>>1);
      zoom.jump(j&1 ? 1000000 : 4096,true);
    }
    advance(last);
    check(!aims.length && zoom.replay.length===0);
    delete zoom.replay;
    return {zoom,fraction,rate,theme};
  }

  function snapshot(z,fraction,rate,theme) {
    const data=[], word=new DataView(new ArrayBuffer(8));
    const uint=n=>{
      do {
        const low=Number(n & 127n);
        n>>=7n;
        data.push(low+(n ? 128 : 0));
      } while (n);
    };
    const number=x=>{
      word.setFloat64(0,x,true);
      data.push(...new Uint8Array(word.buffer));
    };
    // Two bits per inverse branch give a well-conditioned sign test even
    // if the complex square root is nearly horizontal or nearly vertical.
    const pack=(path,start,count)=>{
      for (let j=0; j<count; j+=4) {
        let b=0;
        for (let i=0; i<4 && i+j<count; i++) b|=direction(path[start+i+j])<<(i*2);
        data.push(b);
      }
    };
    const s=z.stream, tail=s.tail;
    uint(z.depth); uint(z.skipped); uint(BigInt(z.seed>>>0));
    // The top two bits describe extended orbit data and the fractional
    // iteration ramp. Keep the original layout for old, shallow snapshots.
    const extended=tail>oldTail && z.skipped>BigInt(oldTail);
    data.push(theme|(extended?128:0)|(z.gained?64:0),4+Math.log2(rate),Number(z.nextTurn-z.depth));
    if (z.gained) uint(BigInt(z.gained));
    number(fraction);
    s.center.forEach(number);
    if (z.depth<=96n) z.initial.forEach(number);
    if (z.skipped!==1n) for (const key of fields) number(z[key]);
    // 0..3 retain the original four-octave movement, 4 means centred.
    const age=z.pan ? Number(z.depth-z.pan.start) : Infinity;
    if (z.pan?.legacy && age<4) {
      data.push(age); number(z.pan.u); number(z.pan.v);
    } else if (z.pan && !z.pan.legacy && age<=pilot.turnLength) {
      data.push(5+age); number(z.pan.u); number(z.pan.v); number(z.pan.phase ?? 0);
    } else data.push(4);
    const {remaining,sign}=s.landing;
    data.push(Math.min(remaining,255),sign===1 ? 1 : 0);
    if (remaining>=255) uint(BigInt(remaining));
    pack(s.queue,s.head,remaining);
    if (z.skipped>BigInt(tail)) s.origin[tail].forEach(number);
    pack(s.origin,1,Math.min(tail,Number(z.skipped))-1);
    data.push(z.memory.length);
    for (const image of z.memory) data.push(...image);
    const checksum=hash(data);
    for (let i=0; i<4; i++) data.push((checksum>>>(i*8))&255);
    return legacy+base64(data);
  }

  function restore(fragment) {
    const bytes=parse(fragment,legacy);
    const data=new DataView(bytes.buffer);
    const end=bytes.length-4;
    check(end>30 && hash(bytes.subarray(0,end))===data.getUint32(end,true));
    let pos=0;
    const byte=()=>{check(pos<end); return bytes[pos++];};
    const uint=()=>{
      let n=0n, shift=0n, b;
      do {
        b=byte();
        n+=BigInt(b&127)<<shift;
        shift+=7n;
      } while (b>=128);
      return n;
    };
    const number=(limit=4)=>{
      const x=data.getFloat64(pos,true);
      pos+=8;
      check(Number.isFinite(x) && Math.abs(x)<=limit);
      return x;
    };
    const pair=()=>[number(),number()];
    const z=Object.create(pilot.Camera.prototype);
    z.depth=uint(); z.skipped=uint(); z.seed=Number(uint());
    check(z.skipped>=1n && z.seed<=0xffffffff);
    const flags=byte(), theme=flags&63, speed=byte(), ahead=byte();
    z.gained=flags&64 ? Number(uint()) : 0;
    check(z.gained<=Number(z.skipped) && Number.isSafeInteger(z.gained));
    const fraction=number();
    // Legacy deep snapshots only contain 512 critical orbit entries.
    const tail=(flags&128) || z.skipped<=BigInt(oldTail) ? pilot.renderTail : oldTail;
    check(theme<3 && speed<=7 && ahead>=1 && fraction>=0 && fraction<1);
    z.nextTurn=z.depth+BigInt(ahead);
    const center=pair();
    z.initial=z.depth<=96n ? pair() : center.slice();
    z.dc=z.depth>96n ? 0 : 2**-Number(z.depth);
    if (z.skipped===1n) {
      check(z.depth<=14n);
      z.ax=z.dc;
      z.ay=z.bx=z.by=z.tx=z.ty=0;
    } else {
      for (const key of fields) z[key]=number();
      check(Math.hypot(z.ax,z.ay)>1e-8 && Math.hypot(z.ax,z.ay)<.005);
    }
    const age=byte();
    check(age<=5+pilot.turnLength);
    z.pan=age<4 ? {start:z.depth-BigInt(age),u:number(),v:number(),legacy:true} : null;
    if (age>=5) {
      z.pan={start:z.depth-BigInt(age-5),u:number(16),v:number(16),phase:number()};
      check(z.pan.phase>=0 && z.pan.phase<1);
    }
    z.choice=z.plan=null;
    const [cx,cy]=center;
    check(Math.hypot(cx,cy)<=2.001);
    function unpack(count,point) {
      const path=new Array(count+1);
      path[count]=point;
      const start=pos;
      pos+=Math.ceil(count/4);
      check(pos<=end);
      for (let j=count-1; j>=0; j--) {
        const b=bytes[start+(j>>2)]>>(2*(j&3));
        const [x,y]=path[j+1];
        path[j]=orbit.inverse(x-cx,y-cy,...axes[b&3]);
        check(Math.hypot(...path[j])>1e-10);
      }
      return path;
    }
    const length=byte(), pole=byte(), sign=pole===1 ? 1 : -1;
    const remaining=length===255 ? Number(uint()) : length;
    const point=pilot.pole(cx,cy,sign);
    check(remaining<=432 && pole<=1 && Math.hypot(...point)>.519);
    const queue=unpack(remaining,point);
    const n=Math.min(Number(z.skipped),tail);
    const terminal=z.skipped>BigInt(tail) ? pair() : queue[0];
    const origin=[[0,0],...unpack(n-1,terminal)];
    check(Math.hypot(origin[1][0]-cx,origin[1][1]-cy)<1e-6);
    const stream=Object.create(orbit.Stream.prototype);
    Object.assign(stream,{center,queue,origin,head:0,tail,landing:{point,sign,remaining}});
    stream.fill();
    for (let i=n+1; i<=tail; i++) origin[i]=queue[i-n];
    z.stream=stream;
    const images=byte();
    check(images<=pilot.historySize && pos+images*11===end);
    z.memory=Array.from({length:images},()=>Array.from({length:11},byte));
    return {zoom:z,fraction,rate:2**(speed-4),theme};
  }

  return {encode,decode,share,prefix,legacy};
})(typeof module==="undefined" ? MandelOrbit : require("./orbit"),
   typeof module==="undefined" ? Pilot : require("./pilot"),
   typeof module==="undefined" ? Landmarks : require("./landmarks"),
   typeof module==="undefined" ? Director : require("./director"));
if (typeof module!=="undefined") module.exports=Position;

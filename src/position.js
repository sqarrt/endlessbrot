// Compact links store the start and the actual turns chosen on this flight.
// The original self-contained snapshots also work, including in offline files.
const Position = ((orbit,pilot,sights,director) => {
  "use strict";
  const legacy="#v1.", prefix="#2";
  const kinds=["spiral","crown","island","lace"];
  const axes=[[1,0],[0,1],[-1,0],[0,-1]];
  const fields=["ax","ay","bx","by","tx","ty"];
  const tail=512;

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
    const route=z.stream.route, log=z.tour;
    if (!route || !log || log.from!==undefined) return snapshot(z,fraction,rate,theme);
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
    data.push(theme|(format<<2)|(log.jumps.length ? 16 : 0));
    if (format===1) put16(exact);
    if (format===2) {
      const buffer=new ArrayBuffer(8);
      new DataView(buffer).setFloat64(0,fraction,true);
      data.push(...new Uint8Array(buffer));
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

  function decode(fragment) {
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
    check(theme<3 && format<3 && flags<32);
    const fraction=format===2 ? data.getFloat64(pos,true) :
      format===1 ? data.getUint16(pos,true)/10000 : 0;
    pos+=format===2 ? 8 : format===1 ? 2 : 0;
    check(fraction>=0 && fraction<1);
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
    let route;
    if (origin&32768) {
      route=orbit.choose(seed);
    } else {
      const anchor=origin&1023;
      route=sights.aim(anchor,kinds[(origin>>10)&3]);
      check(route && director.plan(route,anchor,seed));
    }
    const zoom=new pilot.Camera(route,tail);
    zoom.replay=turns.reverse();
    for (const j of jumps) {
      for (let i=0; i<(j>>1); i++) zoom.double();
      zoom.jump(j&1 ? 1000000 : 4096,true);
    }
    for (let i=0; i<last; i++) zoom.double();
    check(zoom.replay.length===0);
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
    const s=z.stream;
    uint(z.depth); uint(z.skipped); uint(BigInt(z.seed>>>0));
    data.push(theme,4+Math.log2(rate),Number(z.nextTurn-z.depth));
    number(fraction);
    s.center.forEach(number);
    if (z.depth<=96n) z.initial.forEach(number);
    if (z.skipped!==1n) for (const key of fields) number(z[key]);
    const age=z.pan ? Number(z.depth-z.pan.start) : 4;
    data.push(Math.min(age,4));
    if (age<4) { number(z.pan.u); number(z.pan.v); }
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
    const number=()=>{
      const x=data.getFloat64(pos,true);
      pos+=8;
      check(Number.isFinite(x) && Math.abs(x)<=4);
      return x;
    };
    const pair=()=>[number(),number()];
    const z=Object.create(pilot.Camera.prototype);
    z.depth=uint(); z.skipped=uint(); z.seed=Number(uint());
    check(z.skipped>=1n && z.seed<=0xffffffff);
    const theme=byte(), speed=byte(), ahead=byte(), fraction=number();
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
    check(age<=4);
    z.pan=age<4 ? {start:z.depth-BigInt(age),u:number(),v:number()} : null;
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
    check(images<=5 && pos+images*11===end);
    z.memory=Array.from({length:images},()=>Array.from({length:11},byte));
    return {zoom:z,fraction,rate:2**(speed-4),theme};
  }

  return {encode,decode,prefix,legacy};
})(typeof module==="undefined" ? MandelOrbit : require("./orbit"),
   typeof module==="undefined" ? Pilot : require("./pilot"),
   typeof module==="undefined" ? Landmarks : require("./landmarks"),
   typeof module==="undefined" ? Director : require("./director"));
if (typeof module!=="undefined") module.exports=Position;

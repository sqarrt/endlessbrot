// Share the actual numerical state of the current view, without a server,
// a screenshot or replaying camera choices from the start of the flight.
const Position = ((orbit,pilot) => {
  "use strict";
  const prefix="#v1.";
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

  function encode(z,fraction,rate,theme) {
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
    data.push(remaining,sign===1 ? 1 : 0);
    pack(s.queue,s.head,remaining);
    if (z.skipped>BigInt(tail)) s.origin[tail].forEach(number);
    pack(s.origin,1,Math.min(tail,Number(z.skipped))-1);
    data.push(z.memory.length);
    for (const image of z.memory) data.push(...image);
    const checksum=hash(data);
    for (let i=0; i<4; i++) data.push((checksum>>>(i*8))&255);
    return prefix+btoa(String.fromCharCode(...data))
      .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  }

  function decode(fragment) {
    check(fragment.startsWith(prefix) && fragment.length<2048);
    const code=fragment.slice(prefix.length);
    check(/^[A-Za-z0-9_-]+$/.test(code));
    const raw=atob(code.replaceAll("-","+").replaceAll("_","/"));
    const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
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
    check(theme<3 && speed<=7 && ahead>=1 && ahead<=24 && fraction>=0 && fraction<1);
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
    const remaining=byte(), pole=byte(), sign=pole===1 ? 1 : -1;
    const point=pilot.pole(cx,cy,sign);
    check(remaining<=180 && pole<=1 && Math.hypot(...point)>.519);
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

  return {encode,decode,prefix};
})(typeof module==="undefined" ? MandelOrbit : require("./orbit"),
   typeof module==="undefined" ? Pilot : require("./pilot"));
if (typeof module!=="undefined") module.exports=Position;

"use strict";
// Run scan.cjs first. Keep distinct centres, not just small perturbations
// of the best one, and balance appearance across many zoom depths.
const fs = require("node:fs");
const cap = x => Math.max(0, Math.min(1,x));
const mean = a => a.reduce((x,y) => x+y,0)/a.length;
const fit = (x,m,w) => Math.exp(-(((x-m)/w)**2));

// Compare the silhouette near a nucleus with the main cardioid and period-2
// bulb. Sampling in units of 1/(L*D) removes rotation and scale from the test.
function exterior(cx, cy, limit) {
  let x=0, y=0, dx=0, dy=0;
  for (let i=0; i<limit; i++) {
    const tx = x*x-y*y+cx, du = 2*(x*dx-y*dy)+1;
    dy = 2*(x*dy+y*dx); dx = du;
    y = 2*x*y+cy; x = tx;
    const d = x*x+y*y;
    if (d>=256) return .5*Math.log(d)*Math.sqrt(d/(dx*dx+dy*dy));
  }
  return 0;
}
const rim = [];
for (let i=-29; i<=14; i++) {
  for (let j=-18; j<=18; j++) {
    const u=i/20, v=j/20, d=exterior(u,v,60);
    if (d > .018 && d < .19) rim.push([u,v]);
  }
}

function profile({period, x:cx, y:cy, size}, center) {
  let x=0,y=0, dx=0,dy=0, ex=0,ey=0, lx=1,ly=0, kx=0,ky=0;
  for (let i=0; i<period; i++) {
    if (i) {
      [kx,ky] = [2*(dx*lx-dy*ly+x*kx-y*ky), 2*(dx*ly+dy*lx+x*ky+y*kx)];
      [lx,ly] = [2*(x*lx-y*ly),2*(x*ly+y*lx)];
    }
    [ex,ey] = [dx*dx-dy*dy+2*(x*ex-y*ey),2*(dx*dy+x*ey+y*ex)];
    [dx,dy] = [2*(x*dx-y*dy)+1,2*(x*dy+y*dx)];
    [x,y] = [x*x-y*y+cx,2*x*y+cy];
  }
  // The normalized quadratic correction is near zero for a small copy
  // and near one for the circular satellite of another component.
  const distortion = Math.hypot(lx*ex-ly*ey+kx*dx-ky*dy,lx*ey+ly*ex+kx*dy+ky*dx)
    / ((lx*lx+ly*ly)*(dx*dx+dy*dy));
  if (distortion > .35) return null;
  const sx=(dx*lx-dy*ly)*size*size, sy=-(dx*ly+dy*lx)*size*size;
  let total=0;
  for (const [u,v] of rim) {
    const d=exterior(cx+sx*u-sy*v, cy+sx*v+sy*u, 420)/size;
    total += cap(Math.log1p(4000*d)/4.5);
  }
  const offset = Math.hypot(cx-.44*sx-center[0], cy-.44*sy-center[1])/size;
  return {distortion, clarity:total/rim.length, offset};
}

function rank({sums:s, landmark:m, flyby, center}) {
  const deep = list => list.slice(19);
  const near = list => list.slice(0,19);
  const fullness = mean(deep(s.density)), dark = mean(deep(s.black));
  const texture = fit(dark, .113, .081);
  const nonempty = mean(deep(s.density).map(x => cap((x-.19)*7)));
  const varied = mean(s.density.slice(1).map((x,i) => cap(
    1.7*Math.abs(x-s.density[i]) + Math.abs(s.twist[i+1]-s.twist[i])
    + 1.5*Math.abs(s.black[i+1]-s.black[i]) + .12*(s.arms[i+1] !== s.arms[i]))));
  const general = .36*mean(deep(s.score)) + .18*mean(near(s.score)) +
    .21*texture + .20*fit(fullness,.545,.14) + .4*varied + .21*nonempty;
  const spokes = s.arms.map((n,i) => cap((n-2)/2)*cap(s.symmetry[i]*3));
  if (m.kind === "spiral") return general + .16*cap(mean(s.twist)*9)
    + .12*cap(Math.max(...near(s.twist))*4) + .50*fit(m.twist,1.67,.62)
    + .16*fit(m.arms,3.8,1.35);
  if (m.kind === "crown") return general + .4*mean(spokes) +
    .24*mean(near(spokes)) + .1*fit(m.arms,5,3);
  if (m.kind === "island") {
    if (flyby > 1.3 || m.period > 18) return -1;
    const shape = profile(m, center);
    if (!shape) return -1;
    return general + .1*fit(-Math.log2(m.size),11,6) + .22*fit(shape.offset,.56,.47)
      - .4*shape.distortion + .92*shape.clarity;
  }
  return general + .44*fit(dark,.161,.07) + .15*mean(s.contrast);
}

const catalog = {};
for (const kind of ["spiral","crown","island","lace"]) {
  const {rows} = JSON.parse(fs.readFileSync(".build/" + kind + ".json", "utf8"));
  for (const row of rows) row.rank = rank(row);
  rows.sort((a,b) => b.rank - a.rank);
  const best = [];
  for (const row of rows) {
    if (row.rank <= 0 || best.length >= 96) break;
    if (best.some(({center:[x,y]}) => Math.hypot(x-row.center[0],
        Math.abs(y)-Math.abs(row.center[1])) < .0025)) continue;
    best.push(row);
  }
  catalog[kind] = best.map(r => r.seed);
  console.log(kind, rows.length, '->', best.length, catalog[kind].slice(0,10).join(","));
}
// Validate the actual camera centre against both sides of the miniature.
// Sample close enough to distinguish its rim from a general island fly-by.
function rimSeeds() {
  const sights=require("../src/landmarks");
  const director=require("../src/director");
  const pilot=require("../src/pilot");
  const picked=[];
  for(let seed=0;seed<1024 && picked.length<96;seed++) {
    const route=sights.aim(seed,"rim");
    if(!route || route.prefix>380 || !director.plan(route,seed)) continue;
    let z;
    try { z=new pilot.Camera(route); } catch { continue; }
    const m=route.landmark, [x,y]=z.initial;
    if(!profile(m,z.initial) || picked.some(p=>Math.hypot(x-p.x,Math.abs(y)-Math.abs(p.y))<.0025)) continue;
    let inside=0,outside=0;
    for(let i=0;i<24;i++) {
      const a=Math.PI*i/12,r=.045*m.size;
      const cx=x+r*Math.cos(a),cy=y+r*Math.sin(a);
      if(sights.attracts(cx,cy,m.period)) inside++;
      if(exterior(cx,cy,1024)>0) outside++;
    }
    if(inside>=2 && outside>=2) picked.push({seed,x,y});
  }
  if(picked.length<96) throw Error("Insufficient distinct miniature rims");
  return picked.map(p=>p.seed);
}
catalog.rim=rimSeeds();
const output = "// Search seeds only. Regenerate with tools/scan.cjs and tools/catalog.cjs.\n" +
  "const Catalog = {\n" + Object.entries(catalog).map(([key,ids]) =>
    "  " + key + ": [" + ids.join(", ") + "]").join(",\n") + "\n};\n" +
  'if (typeof module !== "undefined") module.exports = Catalog;\n';
fs.writeFileSync("src/catalog.js", output);

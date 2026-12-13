"use strict";
// Offline preselection keeps the startup path short. Only integer seeds,
// never images or video, are shipped with the application.
const fs = require("node:fs");
const sights = require("../src/landmarks");
const director = require("../src/director");
const trials = Number(process.argv[2] || 1024);
const depths = [4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,24,27,30,
                34,38,43,48,53,60,67,75,84,93,105,117,129,148,171,199,
                224,249,284,311,360,411,474,545,623,703,812,965,1150,1441,
                1840,2120,2844,3431,4096,5188,6105,7202,8208,9156,10000];
fs.mkdirSync(".build", {recursive:true});
const kinds = ["spiral","crown","island","lace"];
for (const kind of kinds) {
  if (process.argv[3] && process.argv[3] !== kind) continue;
  const rows = [], begin = performance.now();
  for (let seed=0; seed<trials; seed++) {
    const r = sights.aim(seed,kind);
    if (!r || !director.plan(r, seed)) continue;
    const m = r.landmark;
    const flyby = m.size ? Math.hypot(m.x-r.center[0],m.y-r.center[1])/m.size : 0;
    if (flyby > 1.5) continue;
    const frames = director.survey(r, depths);
    const sums = {};
    for (const key of Object.keys(frames[0])) {
      sums[key] = frames.map(f => +f[key].toFixed(4));
    }
    rows.push({seed, center:r.center, landmark:m, flyby, sums});
  }
  fs.writeFileSync(".build/" + kind + ".json", JSON.stringify({depths, rows}));
  console.log(kind, rows.length, Math.round(performance.now()-begin) + "ms");
}

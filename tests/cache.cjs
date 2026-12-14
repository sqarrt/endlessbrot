// Run with Playwright and Chrome / WebKit. A phone-sized viewport exercises
// the mobile budget, but timings still describe the host machine's GPU.
const assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const {chromium,webkit}=require("playwright");
const site=process.argv[2] || pathToFileURL("docs/index.html").href;

async function run(browser,mobile) {
  const errors=[];
  const page=await browser.newPage(mobile ?
    {viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true} :
    {viewport:{width:1024,height:576}});
  page.on("pageerror",e=>errors.push(String(e)));
  await page.goto(site+"?p=2AsZJ0zwgBcQJGM2e");
  await page.waitForFunction(()=>!!renderer && !preparing);
  const state=await page.evaluate(()=>[renderer instanceof ZoomCache,renderer.mobile,
    canvas.width,canvas.height,playing,Number(zoom.depth),motion.fraction]);
  assert.deepEqual(state,[true,mobile,...(mobile?[1170,2532]:[1024,576]),false,24,.25]);
  await page.locator("#play").click();
  await page.waitForFunction(()=>motion.fraction>.51);
  await page.locator("#play").click();
  await page.setViewportSize({width:mobile?280:800,height:mobile?390:480});
  await page.waitForFunction(()=>canvas.width===innerWidth*devicePixelRatio);
  const result=await page.evaluate(()=>{
    const {gl}=renderer;
    const w=canvas.width,h=canvas.height;
    function read() {
      const p=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
      return p;
    }
    let grids=0,partial=0,worst=0,minDetail=Infinity,checked=0;
    const strip=renderer.strip.bind(renderer);
    renderer.strip=(layer,z,f,theme,lines)=>{
      if(!layer.line) grids++;
      if(lines<renderer.th) partial++;
      strip(layer,z,f,theme,lines);
    };
    function check(z,f,palette) {
      const cached=read();
      renderer.drawForExport(z,f,palette);
      const direct=read();
      let error=0,contrast=0,reference=0;
      for(let i=4;i<cached.length;i+=4) {
        for(let k=0;k<3;k++) error+=Math.abs(cached[i+k]-direct[i+k]);
        contrast+=Math.abs(cached[i]-cached[i-4]);
        reference+=Math.abs(direct[i]-direct[i-4]);
      }
      worst=Math.max(worst,error/(3*w*h));
      minDetail=Math.min(minDetail,contrast/reference);
      checked++;
    }
    for(const i of [0,6,19]) {
      const {zoom:z,theme:palette}=Position.decode(places[i].id);
      for(let n=0;n<=120;n++) {
        if(n===60) z.double();
        const f=n<60 ? .75+n/240 : (n-60)/240;
        renderer.draw(z,f,palette);
        if([0,35,47,59,60,70,115].includes(n)) check(z,f,palette);
      }
    }
    const {zoom:z}=Position.decode("#2ajHFQ1o7BMQJCfHo");
    renderer.draw(z,.25,1);
    const aimed=z.aim(-.5,0,.25);
    for(let n=0;n<=80;n++) {
      const f=.25+n/240;
      renderer.draw(z,f,1);
      if(n%20===0) check(z,f,1);
    }
    renderer.draw(z,.6,2);
    check(z,.6,2);
    const error=gl.getError();
    renderer.strip=strip;
    return {error,aimed,worst,minDetail,grids,partial,checked};
  });
  console.log(mobile?"touch":"desktop",result);
  assert.equal(result.error,0);
  assert.ok(result.aimed);
  assert.ok(result.worst<6 && result.minDetail>.88);
  assert.ok(result.grids<30 && result.partial>50);
  const fallback=await page.evaluate(()=>{
    renderer.limit=1;
    renderer.width=0;
    paint();
    return [renderer.constructor.name,renderer.gl.getError()];
  });
  assert.deepEqual(fallback,["FractalRenderer",0]);
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  for(const engine of [chromium,webkit]) {
    console.log(engine.name());
    const browser=await engine.launch(engine===webkit?{}:{channel:"chrome",args:["--enable-gpu"]});
    try {
      await run(browser,true);
      await run(browser,false);
    } finally { await browser.close(); }
  }
})().catch(e=>{console.error(e);process.exitCode=1;});

"use strict";
// Optional end-to-end test. Run with Playwright and a local Chrome install.
const {chromium}=require("playwright");
const {createServer}=require("node:http");
const {readFileSync}=require("node:fs");
const assert=require("node:assert/strict");

async function pixels(page) {
  return page.evaluate(()=>{
    paint();
    const gl=renderer.gl, data=new Uint8Array(canvas.width*canvas.height*4);
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,data);
    let hash=0, bright=0;
    for (let i=0; i<data.length; i++) {
      hash=Math.imul(hash^data[i],16777619);
      if (i%4!==3 && data[i]>90) bright++;
    }
    let sample="";
    for(let i=0;i<data.length;i+=4*23)sample+=String.fromCharCode(data[i],data[i+1],data[i+2]);
    return {sample:btoa(sample),hash,bright,error:gl.getError(),playing,depth:String(zoom.depth),
      fraction:motion.fraction,speed:motion.rate,theme};
  });
}

function sameFrame(actual,expected) {
  for (const key of ["depth","playing","theme","speed","error"]) assert.equal(actual[key],expected[key],key);
  assert.ok(Math.abs(actual.fraction-expected.fraction)<.00007);
  const a=Buffer.from(actual.sample,"base64"),b=Buffer.from(expected.sample,"base64");
  assert.equal(a.length,b.length);
  const error=a.reduce((sum,x,i)=>sum+Math.abs(x-b[i]),0)/a.length;
  assert.ok(error<.5,"mean sampled channel error "+error);
}

async function run() {
  let url=process.argv[2], server;
  if (!url) {
    server=createServer((req,res)=>{
      const file=new URL(req.url,"http://localhost").pathname.slice("/endlessbrot/".length);
      const path=file.endsWith("/") || !file ? file+"index.html" : file;
      if (!/^(?:(?:[a-z]{2}|places)\/)?[\w.-]+\.(html|js|jpg|svg|png|webp|xml)$/.test(path)) {
        res.writeHead(404).end();
        return;
      }
      const types={webp:"image/webp",xml:"application/xml",html:"text/html",js:"text/javascript",jpg:"image/jpeg",svg:"image/svg+xml",png:"image/png"};
      res.setHeader("Content-Type",types[path.split(".").pop()]);
      try { res.end(readFileSync("docs/"+path)); }
      catch { res.writeHead(404).end(); }
    });
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    url="http://127.0.0.1:"+server.address().port+"/endlessbrot/";
  }
  const browser=await chromium.launch({channel:process.env.BROWSER || "chrome",
    headless:true,args:["--enable-gpu"]});
  try {
    const ctx=await browser.newContext({viewport:{width:896,height:504}});
    const prefix=require("../src/share-url");
    if (server) {
      // Exercise the actual share HTML locally, targeting the test viewer.
      await ctx.route(u=>u.href.startsWith(prefix),async route=>{
        const id=route.request().url().slice(prefix.length);
        if (prefix.startsWith("https://functions.yandexcloud.net/") || prefix==="https://endlessbrot.watooh.ru/") {
          const functionName=new URL(prefix).pathname.slice(1);
          const event=functionName ? {queryStringParameters:{p:id}} : {pathParameters:{frame:id}};
          const {headers,body}=await require("../index").handler(event,{functionName});
          return route.fulfill({headers,body:body.replaceAll("https://sqarrt.github.io/endlessbrot/",url).replaceAll("https://endlessbrot.watooh.ru/",url)});
        }
        require("../api/share")({query:{id}},{
          setHeader(){},
          end:body=>route.fulfill({contentType:"text/html",body:body.replaceAll("https://sqarrt.github.io/endlessbrot/",url)})
        });
      });
    }
    async function openShare(page,link) {
      const target=url===prefix ? link : url+(prefix==="https://endlessbrot.watooh.ru/" ? "index.html" : "")+"?p="+link.slice(prefix.length);
      await page.goto(link,{waitUntil:"commit"});
      if (url===prefix) await page.waitForFunction(()=>typeof zoom!=="undefined" && !!history.state?.frame);
      await page.waitForURL(target,{waitUntil:"load"});
    }
    const errors=[];
    ctx.on("weberror",e=>errors.push(String(e.error())));
    // Capture the exact clipboard payload without changing the user's clipboard.
    await ctx.addInitScript(()=>{
      Object.defineProperty(navigator,"clipboard",{value:{
        async writeText(s) { window.copied=s; }
      }});
      window.drawCount=0;
      const gl=WebGL2RenderingContext.prototype;
      const draw=gl.drawArrays;
      gl.drawArrays=function(...args) {
        if (!window.drawCount++) {
          window.firstFrame=[String(zoom.depth),motion.fraction,playing];
        }
        return draw.apply(this,args);
      };
    });
    const source=await ctx.newPage();
    const response=await source.goto(url);
    assert.ok(response.ok());
    await source.waitForFunction(()=>typeof zoom!=="undefined" && playing && zoom && motion.fraction>0);
    await source.keyboard.press("Space");
    await source.waitForFunction(()=>!!zoom.choice);
    assert.equal(await source.locator("#speed").textContent(),"×2 in 4 s");
    assert.equal(await source.evaluate(()=>theme),1);
    assert.equal(await source.locator(".brand").textContent().then(s=>s.trim()),"Endlessbrot by watooh");
    const check=await source.evaluate(()=>{
      const expected=Pilot.study({
        q:Pilot.predict(zoom,Number(zoom.nextTurn-zoom.depth)),
        seed:zoom.seed,depth:zoom.nextTurn,memory:zoom.memory
      });
      return [canvas.width,canvas.height,!!scoutWorker,
        JSON.stringify(expected)===JSON.stringify(zoom.choice)];
    });
    assert.deepEqual(check,[896,504,true,true]);
    await source.waitForFunction(()=>renderer.forecast?.depth===zoom.depth+1n);
    // Same view on either side of the doubling which used to reveal a
    // patch of late escapes. Check the optimized image against a full pass.
    const transition=await source.evaluate(()=>{
      const z=new Pilot.Camera(Director.pick(51,"island"));
      while (z.depth<15n) z.double();
      const surface=document.createElement("canvas");
      surface.width=canvas.width; surface.height=canvas.height;
      const direct=new FractalRenderer(surface,tail);
      const {gl}=direct;
      function read(f,complete=false) {
        if (complete) gl.uniform1i(direct.u.masked,0);
        direct.draw(z,f,1);
        const pixels=new Uint8Array(canvas.width*canvas.height*4);
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return pixels;
      }
      const a=read(1);
      z.double();
      const b=read(0), c=read(0,true);
      let jumps=0, mismatch=0;
      for (let i=0;i<a.length;i+=4) {
        if (Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>24) jumps++;
        if (b[i]!==c[i] || b[i+1]!==c[i+1] || b[i+2]!==c[i+2]) mismatch++;
      }
      return [z.gained,jumps,mismatch,gl.getError()];
    });
    assert.deepEqual(transition,[2,0,0,0]);
    const paused=await pixels(source);
    await source.evaluate(()=>{playing=true;});
    const moving=await pixels(source);
    assert.deepEqual(moving,{...paused,playing:true});
    await source.evaluate(()=>{playing=false;});
    const language=source.locator("#language");
    assert.equal(await language.getAttribute("value"),"en");
    assert.equal(await source.locator("#languages button").count(),10);
    await language.click();
    await source.mouse.click(448,252);
    await source.waitForTimeout(300);
    assert.equal(await source.evaluate(()=>zoom.pan),null);
    assert.equal(await language.getAttribute("aria-expanded"),"false");
    await language.click();
    await source.locator('#languages button[value="fr"]').click();
    assert.equal(await language.getAttribute("value"),"fr");
    await language.click();
    await source.keyboard.press("Home");
    await source.keyboard.press("ArrowDown");
    await source.keyboard.press("Enter");
    await source.keyboard.press("Space");
    await source.keyboard.press("Escape");
    assert.equal(await language.getAttribute("aria-expanded"),"false");
    await language.blur();
    assert.equal(await source.locator("#speed").textContent(),"×2 за 4 с");
    assert.equal(await source.locator("#play").getAttribute("aria-label"),"Продолжить");
    assert.equal(await source.locator("#random").textContent().then(s=>s.trim()),"Начать заново");
    await source.keyboard.press("ArrowUp");
    await source.keyboard.press("c");
    await source.evaluate(()=>{
      zoom=new Pilot.Camera(Director.pick(41));
      for (let i=0;i<42;i++) zoom.double();
      motion.fraction=.362;
      paint();
    });
    const friend=await ctx.newPage();
    await friend.goto(url);
    assert.equal(await friend.locator("#language").getAttribute("value"),"ru");
    for (const skip of [false,true]) {
      if (skip) {
        await source.keyboard.press("Shift+ArrowRight");
        assert.ok(await source.evaluate(()=>!!jumpWorker && !loader.hidden));
        await source.waitForFunction(()=>jumping===0 && zoom.depth===1000042n);
        assert.ok(await source.evaluate(()=>loader.hidden && zoom instanceof Pilot.Camera));
      }
      const a=await pixels(source);
      assert.equal(a.error,0);
      assert.ok(a.bright>500);
      await source.locator("#share").click();
      const link=await source.evaluate(()=>window.copied);
      assert.ok(link.startsWith(prefix+"5"));
      assert.equal(link.length,prefix.length+40);
      await friend.goto("about:blank");
      await openShare(friend,link);
      const b=await pixels(friend);
      sameFrame(b,a);
      assert.deepEqual(await friend.evaluate(()=>window.firstFrame),[a.depth,b.fraction,false]);
      assert.equal(b.playing,false);
      assert.equal(await friend.locator("#error").textContent(),"");
      console.log("Compared paused GPU frames",a.depth,"URL characters",link.length,"hash",b.hash);
      await friend.keyboard.press("Space");
      await friend.waitForFunction(()=>playing && motion.fraction>.38);
      await friend.keyboard.press("Space");
      await friend.locator("#random").click();
      await friend.waitForFunction(()=>!tasks);
      assert.deepEqual(await friend.evaluate(()=>[location.hash,location.search,playing,String(zoom.depth)]),["","",true,"0"]);
    }
    // Cancel a seek by opening another scene and exercise the no-worker path.
    await friend.evaluate(()=>{
      playback(false);
      skip(true);
      sharedView("#2ajHFQ1o7BMQJCfHo");
      if(jumpWorker || jumping || !loader.hidden) throw Error("Stale seek");
      const WorkerClass=window.Worker;
      try {
        window.Worker=class { constructor(){throw Error("Worker unavailable");} };
        skip(false);
      } finally { window.Worker=WorkerClass; }
    });
    await friend.waitForFunction(()=>jumping===0 && loader.hidden);
    await friend.keyboard.press("ArrowLeft");
    assert.equal(await friend.evaluate(()=>zoom.depth),9n);
    for (const width of [320,355,360,393,394,467,470,601,610,701,770,841,1280]) {
      await source.setViewportSize({width,height:640});
      const failures=await source.evaluate(()=>{
        const failures=[];
        motion.rate=8;
        for(const code of Object.keys(languages)) {
          localize(code);
          const r=document.querySelector("nav").getBoundingClientRect();
          const brand=document.querySelector(".brand").getBoundingClientRect();
          const audio=document.querySelector(".audio");
          const menu=language.getBoundingClientRect();
          const slider=audio.getBoundingClientRect();
          element("mantissa").textContent="9.99 × 10";
          element("exponent").textContent="301030";
          const scale=element("scale").getBoundingClientRect();
          const shifted=[audio,language].some((node,i)=>{
            const before=[slider,menu][i], after=node.getBoundingClientRect();
            return before.left!==after.left || before.top!==after.top;
          });
          label();
          if (r.left<0 || r.right>innerWidth || r.bottom>innerHeight || controls.scrollWidth>controls.clientWidth+1 ||
              shifted || brand.right>=slider.left || slider.right>=menu.left ||
              scale.left<0 || scale.right>=slider.left || (scale.top<brand.bottom && scale.left<=brand.right) ||
              document.documentElement.lang!==code || document.dir!==(code==="ar"?"rtl":"ltr") ||
              !element("play").title || element("speed").textContent.includes("{")) failures.push(code);
        }
        return failures;
      });
      assert.deepEqual(failures,[],"controls fit at "+width+" "+failures);
    }
    // Both the original reported link and the new query form must start
    // on the saved frame. Observe the first GPU draw before capturing it.
    const mini="2ajHFQ1o7BMQJCfHo";
    await friend.goto("about:blank");
    await friend.goto(url+"#"+mini);
    assert.deepEqual(await friend.evaluate(()=>window.firstFrame),["9",.25,false]);
    const saved=await pixels(friend);
    assert.equal(saved.playing,false);
    await friend.locator("#share").click();
    const permalink=await friend.evaluate(()=>window.copied);
    assert.equal(permalink.length,prefix.length+40);
    await openShare(friend,permalink);
    assert.deepEqual(await friend.evaluate(()=>window.firstFrame),["9",.25,false]);
    await friend.waitForTimeout(300);
    sameFrame(await pixels(friend),saved);
    await friend.keyboard.press("Space");
    await friend.waitForFunction(()=>playing && motion.fraction>.26);
    await friend.goto(url+"?p=broken");
    assert.ok(await friend.locator("#invalid").isVisible());
    assert.deepEqual(await friend.evaluate(()=>[playing,window.drawCount,!!zoom]),[false,0,false]);
    await friend.locator("#recover").click();
    await friend.waitForFunction(()=>playing && !!zoom);
    assert.equal(friend.url(),url);
    await friend.goto(url+"#v1.broken");
    await friend.locator("#invalid").waitFor();
    assert.equal(await friend.evaluate(()=>playing),false);
    await friend.goto(url+"#"+mini);
    await friend.waitForFunction(()=>!playing && zoom.depth===9n && motion.fraction===.25);
    sameFrame(await pixels(friend),saved);
    console.log("First frame paused at 2^9.25, query and fragment match. Invalid links stay stopped.");
    await friend.mouse.click(351,252);
    await friend.waitForFunction(()=>zoom.pan?.phase===.25,null,{timeout:3000});
    assert.equal(await friend.evaluate(()=>playing),false);
    assert.ok(await friend.evaluate(()=>Math.abs(zoom.pan.u+.5)<.004));
    const manual=await pixels(friend);
    await friend.evaluate(text=>{
      const data=new DataTransfer();
      data.setData("text/plain",text);
      document.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data}));
    },permalink);
    sameFrame(await pixels(friend),saved);
    await friend.mouse.click(351,252);
    await friend.waitForFunction(()=>zoom.pan?.phase===.25);
    await friend.locator("#share").click();
    const clicked=await friend.evaluate(()=>window.copied);
    await openShare(friend,clicked);
    sameFrame(await pixels(friend),manual);
    assert.equal(await friend.evaluate(()=>!!ambience),false);
    assert.equal(await friend.locator("#volume").inputValue(),"0");
    await friend.locator("#volume").fill("45");
    await friend.locator("#volume").press("ArrowRight");
    assert.equal(await friend.locator("#volume").inputValue(),"46");
    await friend.locator("#volume").blur();
    await friend.keyboard.press("Space");
    await friend.waitForFunction(()=>zoom.choice && motion.fraction>.26);
    await friend.waitForFunction(()=>ambience.context.state==="running" && ambience.master.gain.value>.1);
    const audio=await friend.evaluate(async()=>{
      const z=Position.decode("#2ajHFQ1o7BMQJCfHo").zoom;
      const field=soundField(z,.25);
      const ctx=new OfflineAudioContext(2,44100*3,44100);
      const synth=new Ambience(ctx);
      synth.volume(1,0);
      synth.update(field,0);
      synth.volume(0,2);
      const result=await ctx.startRendering();
      const l=result.getChannelData(0), r=result.getChannelData(1);
      let peak=0,stereo=0;
      for (let i=0;i<l.length;i++) {
        peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
        stereo+=Math.abs(l[i]-r[i]);
      }
      z.jump(4096,true);
      const deep=soundField(z,.375);
      const copy=Position.decode(Position.encode(z,.375,.5,1)).zoom;
      return {peak,stereo,last:l.at(-1),deep,saved:soundField(copy,.375),field};
    });
    assert.ok(audio.peak>.01 && audio.peak<1 && audio.stereo>1 && Math.abs(audio.last)<.001);
    assert.deepEqual(audio.deep,audio.saved);
    assert.notDeepEqual(audio.field,audio.deep);
    await friend.keyboard.press("Space");
    await friend.waitForFunction(()=>ambience.context.state==="suspended");
    const harmony=await friend.evaluate(()=>{
      const before=soundField(zoom,motion.fraction);
      element("palette").click();
      const after=soundField(zoom,motion.fraction);
      const roots=new Set();
      for (const seed of [0,1,2,9,11,41,51,101]) {
        const camera=new Pilot.Camera(Director.pick(seed));
        while (camera.depth<13n) camera.double();
        const bass=soundField(camera,.25).levels.slice(0,5);
        roots.add(bass.indexOf(Math.max(...bass)));
      }
      return [JSON.stringify(before)===JSON.stringify(after),roots.size];
    });
    assert.ok(harmony[0] && harmony[1]>=3,"palette-independent, geometry-driven harmony");
    await friend.keyboard.press("m");
    assert.equal(await friend.locator("#volume").inputValue(),"0");
    await friend.keyboard.press("m");
    assert.equal(await friend.locator("#volume").inputValue(),"46");
    await friend.locator("#volume").press("Home");
    assert.equal(await friend.locator("#volume").inputValue(),"0");
    await friend.waitForFunction(()=>ambience.context.state==="suspended");
    const priorPan=await friend.evaluate(()=>zoom.pan?.u);
    await friend.mouse.dblclick(351,252);
    await friend.waitForTimeout(360);
    assert.equal(await friend.evaluate(()=>zoom.pan?.u),priorPan);
    await friend.goto(url+"ru/?p="+mini);
    await friend.locator("#book").click();
    assert.equal(await friend.locator("#guide h1").textContent(),"Путешествие по множеству Мандельброта");
    await friend.locator(".scenes img").evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
    await friend.keyboard.press("Escape");
    const beforeSave=await pixels(friend);
    await friend.locator("nav #save-pin").click();
    await friend.waitForFunction(()=>!tasks);
    await friend.locator("#save-pin").click();
    assert.equal(await friend.locator("#library").isVisible(),false);
    await friend.keyboard.press("b");
    const pins=friend.locator("#picks .place");
    assert.equal(await pins.count(),20);
    assert.equal(await friend.locator("#mine .place").count(),1);
    await friend.locator(".rename").click();
    await friend.locator(".pin-name").fill("Тест <b> & 🌀");
    await friend.locator(".pin-name").press("Enter");
    const distances=await friend.evaluate(async()=>{
      const diff=[];
      const t=document.createElement("canvas");
      t.width=224;
      t.height=126;
      const ctx=t.getContext("2d",{willReadFrequently:true});
      function sample(image) {
        ctx.drawImage(image,0,0,t.width,t.height);
        return ctx.getImageData(0,0,t.width,t.height).data;
      }
      for (const card of document.querySelectorAll("#picks .place")) {
        const img=card.querySelector("img");
        img.loading="eager";
        await img.decode();
        const a=sample(img);
        card.click();
        while (tasks) await new Promise(requestAnimationFrame);
        if (playing || !element("invalid").hidden) throw Error("Invalid bookmark");
        paint();
        const b=sample(canvas);
        diff.push(Math.round(b.reduce((sum,n,i)=>sum+Math.abs(n-a[i]),0)/a.length));
      }
      return diff;
    });
    const address=new URL(friend.url());
    assert.match(url===prefix ? address.pathname.slice(1) : address.searchParams.get("p"),/^5[\w-]{39}$/);
    console.log("Bookmark preview mean channel errors",distances);
    assert.ok(Math.max(...distances)<22);
    await friend.reload();
    await friend.locator("#pins").click();
    assert.equal(await friend.locator("#mine .place").textContent(),"Тест <b> & 🌀");
    await friend.locator("#mine .place").click();
    await friend.waitForFunction(()=>!tasks);
    assert.deepEqual(await pixels(friend),beforeSave);
    await friend.locator(".erase").click();
    await friend.locator(".erase").click();
    assert.equal(await friend.locator("#mine .place").count(),0);
    await friend.keyboard.press("Escape");
    await friend.setViewportSize({width:320,height:590});
    await friend.locator("#pins").click();
    await pins.first().click();
    await friend.waitForFunction(()=>!tasks);
    assert.equal(await friend.locator("#library").isVisible(),false);
    assert.equal(await friend.evaluate(()=>playing),false);
    await friend.keyboard.press("Space");
    await friend.waitForFunction(()=>playing && motion.fraction>.3);
    await friend.locator("nav #save-pin").click();
    await friend.waitForFunction(()=>!tasks);
    assert.ok(await friend.evaluate(()=>playing && !element("library").open));
    await friend.locator("#pins").click();
    assert.equal(await friend.locator("#mine .place").count(),1);
    await friend.keyboard.press("Escape");
    await friend.locator("#rewind").click();
    assert.equal(await friend.evaluate(()=>playing),false);
    assert.ok(await friend.evaluate(()=>Array.from(controls.querySelectorAll("button")).every(b=>{
      const r=b.getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth;
    })));
    await friend.keyboard.press("Space");
    await friend.waitForFunction(()=>playing && flight.available(motion.fraction));
    await friend.keyboard.press("Shift+ArrowLeft");
    assert.ok(await friend.evaluate(()=>!playing && element("rewind").disabled));
    const noJS=await browser.newPage({javaScriptEnabled:false});
    await noJS.goto(url+"ru/");
    assert.ok(await noJS.locator("#guide h1").isVisible());
    await noJS.close();
    const noGPU=await browser.newPage();
    await noGPU.addInitScript(()=>{ HTMLCanvasElement.prototype.getContext=()=>null; });
    await noGPU.goto(url+"de/");
    assert.ok(await noGPU.locator("#guide h1").isVisible());
    assert.ok(await noGPU.locator("#error").isVisible());
    await noGPU.close();
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    if (server) server.close();
  }
}
run().catch(e=>{ console.error(e);process.exit(1); });

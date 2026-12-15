"use strict";
const element = id => document.getElementById(id);
const canvas = document.querySelector("canvas");
const controls = document.querySelector("nav");
const routeHistory = [];
const motion = new Motion();
const flight = new FlightHistory();
const tail = Pilot.renderTail;
let renderer, zoom, timer, maxSize, noticeTimer;
let request = 0, theme = Number(document.body.dataset.theme), playing = false, lost = false, jumping = 0;
let screenWidth = 0, screenHeight = 0, preparing = false;

const loader=element("loader");
let jumpWorker=null, jumpTotal=0, tasks=0;
function loading() {
  const busy=!!(jumping || preparing || tasks) && !lost;
  if (loader.hidden===busy) {
    loader.hidden=!busy;
    canvas.setAttribute("aria-busy",String(busy));
  }
  if (!busy) return;
  const percent=jumping ? " "+Math.floor(100*(1-jumping/jumpTotal))+"%" : "…";
  const message=words.loading+percent;
  if (loader.firstElementChild.textContent!==message) loader.firstElementChild.textContent=message;
}

// Give the browser a chance to composite the indicator before a synchronous
// operation such as a WebGL readback. Keep the camera still until it returns.
async function withLoader(action) {
  tasks++;
  loading();
  try {
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    if (!lost) await action();
  } finally {
    tasks--;
    motion.previous=null;
    loading();
  }
}

const volume=element("volume");
let ambience, suspendTimer, nextSound=0, lastVolume=45;
function updateLevel() {
  const level=volume.value+"%";
  volume.parentElement.dataset.muted=String(!volume.valueAsNumber);
  volume.style.setProperty("--level",level);
  volume.setAttribute("aria-valuetext",level);
  element("level").textContent=level;
}
volume.value=0;
updateLevel();
function audioLevel() { return (volume.valueAsNumber/100)**1.5; }

function soundFailed() {
  volume.value=0;
  updateLevel();
  ambience?.context.close().catch(()=>{});
  ambience=null;
  notice("silent");
}

function syncSound() {
  if (!ambience) return;
  clearTimeout(suspendTimer);
  const audible=volume.valueAsNumber && playing && !document.hidden && !jumping && !lost;
  if (audible) {
    ambience.context.resume().catch(soundFailed);
    nextSound=0;
  } else {
    ambience.volume(0);
    suspendTimer=setTimeout(()=>ambience?.context.suspend().catch(()=>{}),450);
  }
}

function applyVolume() {
  const wasMuted=volume.parentElement.dataset.muted==="true";
  updateLevel();
  try {
    if (volume.valueAsNumber) {
      lastVolume=volume.valueAsNumber;
      ambience ??= new Ambience(new AudioContext());
      if (wasMuted) {
        syncSound();
        if (!playing) notice("listen");
      } else if (playing && !jumping && !lost && !document.hidden) {
        ambience.volume(audioLevel());
      }
    } else {
      syncSound();
      if (noticeKey==="listen") { noticeKey=null; element("notice").textContent=""; }
    }
    show();
  } catch { soundFailed(); }
}
volume.oninput=applyVolume;
volume.onfocus=volume.onblur=show;
volume.onchange=()=>{ if (volume.matches(":focus") && !volume.matches(":focus-visible")) volume.blur(); };

function show() {
  clearTimeout(timer);
  document.body.classList.remove("idle");
  if (playing) timer = setTimeout(() => {
    if (!languageMenu.hidden || document.activeElement===volume) return;
    if (!document.hasFocus() || !controls.matches(":hover, :focus-within") && document.activeElement!==language) {
      document.body.classList.add("idle");
    }
  }, 3500);
}

function label() {
  const back=element("rewind"), disabled=!!jumping || !flight.available(motion.fraction);
  if (back.disabled!==disabled) back.disabled=disabled;
  if (document.body.classList.contains("idle")) return;
  const [mantissa, exponent] = motion.label(zoom.depth);
  const m = element("mantissa"), e = element("exponent");
  if (m.textContent !== mantissa) m.textContent = mantissa;
  if (e.textContent !== exponent) e.textContent = exponent;
}

function paint(progressive=false) {
  if (!zoom || !renderer || lost) return;
  const w = Math.max(1, Math.round(screenWidth));
  const h = Math.max(1, Math.round(screenHeight));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  try {
    preparing=renderer.draw(zoom, motion.fraction, theme,progressive)===false;
    loading();
    if (preparing) return;
  } catch (error) {
    if (!(renderer instanceof ZoomCache) || !(error instanceof GridUnavailable)) throw error;
    preparing=false;
    loading();
    renderer.dispose();
    renderer=new FractalRenderer(canvas,tail);
    renderer.draw(zoom,motion.fraction,theme);
  }
  if (!marker.hidden) placeMarker();
  label();
}

function resize(progressive=false) {
  if (!renderer || lost) return;
  const dpi = Math.min(devicePixelRatio, maxSize[0] / Math.max(1, innerWidth),
                       maxSize[1] / Math.max(1, innerHeight));
  screenWidth = innerWidth * dpi;
  screenHeight = innerHeight * dpi;
  paint(progressive===true);
}

function newRoute() {
  // Keep the current view until a new target has passed all numeric checks.
  for (let attempt = 0; attempt < 4; attempt++) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    try {
      const route = seed%4 ? Director.pick(seed, "auto", routeHistory) : MandelOrbit.choose(seed);
      zoom = new Pilot.Camera(route, tail, 0, true);
      routeHistory.push({kind:route.landmark?.kind, anchor:route.anchor, center:route.center});
      if (routeHistory.length > 16) routeHistory.shift();
      cancelJump();
      flight.reset(0);
      motion.fraction = 0;
      motion.previous = null;
      return;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

// The same planner runs in a blob worker even in the standalone file.
// A seek, restart or synchronous turn invalidates the outstanding prediction.
let scoutWorker, pending, forecast, serial = 0;
function disableWorker() {
  scoutWorker?.terminate();
  scoutWorker = null;
  pending = null;
}

function scoutAhead() {
  if (zoom.choice !== null) return;
  if (scoutWorker === undefined) {
    const code = [
      createOrbit.toString(), createPilot.toString(),
      "const pilot=createPilot(createOrbit());",
      "onmessage=({data})=>postMessage(data.predictMask ?",
      "  {id:data.id,mask:pilot.interiorMask(data.q)} : {id:data.id,choice:pilot.study(data)});"
    ].join("\n");
    const url = URL.createObjectURL(new Blob([code], {type:"text/javascript"}));
    try {
      scoutWorker = new Worker(url);
      scoutWorker.onerror = disableWorker;
      scoutWorker.onmessage = ({data}) => {
        if ("mask" in data) {
          if (forecast?.id===data.id && forecast.camera===zoom && !jumping) {
            renderer.forecast={...forecast,mask:data.mask};
          }
          return;
        }
        if (pending?.id !== data.id) return;
        if (pending.camera === zoom && pending.depth === zoom.nextTurn && !jumping) {
          zoom.choice = data.choice;
        }
        pending = null;
      };
    } catch {
      disableWorker();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (!scoutWorker) return zoom.scout();
  const depth = zoom.nextTurn;
  if (pending?.camera === zoom && pending.depth === depth) return;
  const q = Pilot.predict(zoom, Number(depth - zoom.depth));
  pending = {camera:zoom, depth, id:++serial};
  scoutWorker.postMessage({id:serial, q, seed:zoom.seed, depth, memory:zoom.memory});
}

// Project one doubling ahead only while the same reference is valid.
// The renderer computes the same mask locally after seeks or late replies.
function forecastMask() {
  const depth=zoom.depth+1n, revision=zoom.stream.revision;
  // The cached view can cross a doubling before the first new grid starts.
  // Keep the worker's mask until the renderer has consumed it.
  if (!scoutWorker || renderer.depth!==zoom.depth || depth>=zoom.nextTurn) return;
  if (forecast?.camera===zoom && forecast.depth===depth && forecast.revision===revision) return;
  forecast={camera:zoom,depth,revision,id:++serial};
  scoutWorker.postMessage({id:serial,predictMask:true,q:Pilot.predict(zoom,1)});
}

function frame(now) {
  request = 0;
  if (document.hidden || lost) return;
  if (jumpWorker) return;
  if (tasks || renderer.busy?.(now)) {
    request=requestAnimationFrame(frame);
    return;
  }
  if (preparing) {
    paint(true);
    if (preparing || playing || jumping) request=requestAnimationFrame(frame);
    return;
  }
  if (jumping) {
    // Keep input responsive during long, explicitly requested seeks.
    const until = performance.now() + 5;
    do {
      const count = Math.min(256, jumping);
      zoom.jump(count, count===jumping);
      jumping -= count;
    } while (jumping && performance.now() < until);
    loading();
    if (jumping) {
      request = requestAnimationFrame(frame);
      return;
    }
    syncSound();
    if (!playing) { paint(); return; }
  }
  if (!playing) return;
  motion.step(zoom, now, flight, true);
  if (ambience && volume.valueAsNumber && now>=nextSound) {
    try {
      ambience.update(soundField(zoom,motion.fraction));
      if (!nextSound) ambience.volume(audioLevel());
      nextSound=now+100;
    } catch { soundFailed(); }
  }
  scoutAhead();
  paint();
  forecastMask();
  request = requestAnimationFrame(frame);
}

function syncAnimation() {
  syncSound();
  if (request) cancelAnimationFrame(request);
  request = 0;
  motion.previous = null;
  if (!zoom || !renderer || document.hidden || lost) return;
  if (preparing || playing || jumping) request = requestAnimationFrame(frame);
  else paint();
}

function changeSpeed(factor) {
  motion.rate = Math.max(.0625, Math.min(8, motion.rate * factor));
  element("slower").disabled = motion.rate <= .0625;
  element("faster").disabled = motion.rate >= 8;
  element("speed").textContent = words.speed.replace("{n}", (1 / motion.rate).toLocaleString(language.value));
}

function resumeView() {
  if (!zoom?.stream.forward) return true;
  const before=flight.copy(zoom);
  if (zoom.resume(motion.fraction)) {
    flight.save(before,motion.fraction,motion.fraction);
    return true;
  }
  notice("miss");
  return false;
}

function rewind(fast) {
  if (jumping || lost || !flight.available(motion.fraction)) return;
  clearTimeout(clickTimer);
  marker.hidden=true;
  pending=forecast=null;
  const past=flight.back(zoom,motion.fraction,fast ? 4 : .5);
  zoom=past.camera;
  motion.fraction=past.fraction;
  playback(false);
}

function cancelJump() {
  jumpWorker?.terminate();
  jumpWorker=null;
  jumping=0;
  loading();
}

// Run on a private camera. No intermediate depth is ever presented.
function computeJump() {
  const orbit=createOrbit(), pilot=createPilot(orbit);
  onmessage=({data:{camera,total}})=>{
    Object.setPrototypeOf(camera,pilot.Camera.prototype);
    Object.setPrototypeOf(camera.stream,orbit.Stream.prototype);
    let remaining=total, reported=performance.now();
    while (remaining) {
      const count=Math.min(4096,remaining);
      camera.jump(count,count===remaining);
      remaining-=count;
      if (remaining && performance.now()-reported>=80) {
        postMessage({remaining});
        reported=performance.now();
      }
    }
    postMessage({camera});
  };
}

function startJump() {
  const source=[createOrbit.toString(),createPilot.toString(),"("+computeJump.toString()+")()"];
  const url=URL.createObjectURL(new Blob([source.join("\n")],{type:"text/javascript"}));
  function fallback() {
    jumpWorker?.terminate();
    jumpWorker=null;
    jumping=jumpTotal;
    syncAnimation();
  }
  try {
    const worker=jumpWorker=new Worker(url);
    worker.onerror=worker.onmessageerror=()=>{ if (jumpWorker===worker) fallback(); };
    worker.onmessage=({data})=>{
      if (worker!==jumpWorker) return;
      if (data.remaining) {
        jumping=data.remaining;
        loading();
        return;
      }
      data.camera.stream.route=zoom.stream.route;
      zoom=Object.setPrototypeOf(data.camera,Pilot.Camera.prototype);
      Object.setPrototypeOf(zoom.stream,MandelOrbit.Stream.prototype);
      cancelJump();
      syncAnimation();
    };
    // Landing orbits no longer consult the procedural route. Its generators
    // cannot be cloned into a worker, so leave them on the original camera.
    const stream={...zoom.stream,route:null};
    worker.postMessage({camera:{...zoom,stream,plan:null,choice:null},total:jumpTotal});
  } catch {
    fallback();
  } finally { URL.revokeObjectURL(url); }
}

function skip(million) {
  if (jumping || lost || !resumeView()) return;
  pending = null;
  flight.save(flight.copy(zoom),motion.fraction,motion.fraction,true);
  jumping = jumpTotal = million ? 1_000_000 : 4096;
  loading();
  startJump();
  syncAnimation();
}

function setAction(id, name, key) {
  element(id).setAttribute("aria-label", name);
  element(id).title = name + " (" + key + ")";
}

const language=element("language"), languageMenu=element("languages");
let words, noticeKey, errorKey;
for (const [code,dict] of Object.entries(languages)) {
  const option=document.createElement("button");
  option.setAttribute("role","menuitemradio");
  option.tabIndex=-1;
  option.value=code;
  const name=document.createElement("bdi");
  name.lang=code;
  name.textContent=dict.name;
  option.append(name);
  languageMenu.append(option);
}

function localize(code) {
  if (!Object.hasOwn(languages,code)) code="en";
  words=languages[code];
  bookmarks.localize(code);
  guideLanguage(code);
  language.value=code;
  for (const option of languageMenu.children) option.setAttribute("aria-checked",String(option.value===code));
  document.documentElement.lang=code;
  document.documentElement.dir=code==="ar" ? "rtl" : "ltr";
  element("locale-code").textContent=code.toUpperCase();
  setAction("rewind",words.rewind,"← / Shift + ←");
  setAction("volume",words.sound,"M");
  volume.setAttribute("aria-label",words.volume);
  language.title=words.language;
  for (const [node,key] of [[language,"language"],[canvas,"canvas"],[controls,"controls"],
    [element("scale"),"scale"],[element("skip"),"skip"],[element("share"),"share"]]) {
    node.setAttribute("aria-label",words[key]);
  }
  element("skip").title=words.skip;
  element("share").title=words.copy;
  for (const id of ["random","share"]) element(id).querySelector("span").textContent=words[id];
  for (const [id,key] of Object.entries({random:"R",slower:"↓",faster:"↑",palette:"C",photo:"S"})) {
    setAction(id,words[id],key);
  }
  setAction("play",playing ? words.pause : words.resume,words.space);
  setAction("full",document.fullscreenElement ? words.exit : words.full,"F");
  element("recover").textContent=words.random;
  element("invalid").querySelector("h2").textContent=words.invalid;
  element("invalid").querySelector("p").textContent=words.help;
  motion.setLocale(code);
  changeSpeed(1);
  if (zoom) label();
  if (noticeKey) element("notice").textContent=words[noticeKey];
  if (errorKey) element("error").textContent=words[errorKey];
}

function toggleLanguages(open,restoreFocus=true) {
  languageMenu.hidden=!open;
  language.setAttribute("aria-expanded",String(open));
  if (open) languageMenu.querySelector('[aria-checked="true"]').focus();
  else if (restoreFocus) language.focus({preventScroll:true});
  show();
}
language.onclick=()=>toggleLanguages(languageMenu.hidden);
languageMenu.onclick=event=>{
  const option=event.target.closest("button");
  if (!option) return;
  localize(option.value);
  try { localStorage.setItem("endlessbrot.language",option.value); } catch {}
  toggleLanguages(false,!event.detail);
};
document.addEventListener("click",event=>{
  if (languageMenu.hidden || language.contains(event.target) || languageMenu.contains(event.target)) return;
  toggleLanguages(false,false);
  // Dismissing the menu over the fractal must not steer the camera.
  if (event.target===canvas) event.stopPropagation();
},true);
language.onfocus=show;
language.onblur=show;

function playback(on) {
  if (on && !resumeView()) return;
  playing = on;
  if (playing && noticeKey==="listen") { noticeKey=null; element("notice").textContent=""; }
  document.body.classList.toggle("paused", !playing);
  setAction("play", playing ? words.pause : words.resume, words.space);
  show();
  syncAnimation();
}

function pause() {
  if (!playing && zoom?.stream.forward) {
    const camera=zoom;
    return withLoader(()=>{ if (zoom===camera && !playing) playback(true); });
  }
  playback(!playing);
}

function notice(key) {
  noticeKey=key;
  clearTimeout(noticeTimer);
  element("notice").textContent=words[key];
  noticeTimer=setTimeout(()=>{ noticeKey=null; element("notice").textContent=""; },3200);
}

// A query identifies a separate page to the browser cache. Opening a
// bookmark therefore fetches a compatible viewer even when an older
// build is open in another tab. Preserve all old fragment links as well.
function frameAddress(frame) {
  const id=frame.slice(1);
  if (location.origin+"/"===sharePrefix && /^5[\w-]{39}$/.test(id)) {
    history.replaceState({frame},"",sharePrefix+id);
  } else {
    history.replaceState(null,"","?p="+id);
  }
}

function savedPosition() {
  const url = new URL(location.href);
  if (url.hash) return url.hash;
  return url.searchParams.has("p") ? "#"+url.searchParams.get("p") : (history.state?.frame || "");
}

function linkError(visible) {
  element("invalid").hidden = !visible;
  controls.hidden = visible;
  element("scale").hidden = visible;
}

function sharedView(fragment) {
  let saved;
  try {
    saved=Position.decode(fragment);
  } catch {
    cancelJump();
    playback(false);
    linkError(true);
    return false;
  }
  linkError(false);
  zoom=saved.zoom;
  cancelJump();
  flight.reset(saved.fraction);
  motion.fraction=saved.fraction;
  motion.rate=saved.rate;
  motion.previous=null;
  document.body.dataset.theme=theme=saved.theme;
  changeSpeed(1);
  playback(false);
  return true;
}

async function share() {
  if (jumping) { notice("wait"); return; }
  if (!zoom || lost) return;
  let id;
  try { id=Position.share(zoom,motion.fraction,motion.rate,theme); }
  catch { notice("shareError"); return; }
  const url=sharePrefix+id.slice(1);
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // Some browsers don't expose the async API.
    const field=document.createElement("textarea");
    field.value=url;
    field.readOnly=true;
    field.style.cssText="position:fixed;left:0;top:0;opacity:0";
    document.body.append(field);
    field.select();
    let copied=false;
    try { copied=document.execCommand("copy"); } catch {}
    field.remove();
    if (!copied) { window.prompt(words.prompt,url); return; }
  }
  notice("copied");
}

function snapshot() {
  if (!zoom || lost || jumping) return;
  if (renderer.drawForExport) renderer.drawForExport(zoom,motion.fraction,theme);
  else paint();
  const name = "Mandelbrot-" + zoom.seed.toString(16) +
    "-2pow" + zoom.depth + "-" + Math.floor(motion.fraction * 1000) + ".png";
  const image=new Promise(resolve=>canvas.toBlob(resolve));
  if (renderer.drawForExport) paint();
  return image.then(blob=>{
    if (!blob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 15000);
  });
}

function initGraphics() {
  try {
    renderer = new ZoomCache(canvas,tail,matchMedia("(pointer: coarse)").matches);
  } catch (error) {
    if (!canvas.getContext("webgl2") || canvas.getContext("webgl2").isContextLost()) throw error;
    renderer = new FractalRenderer(canvas,tail);
  }
  maxSize = renderer.gl.getParameter(renderer.gl.MAX_VIEWPORT_DIMS);
  errorKey=null;
  element("error").textContent = "";
  lost = false;
  preparing=false;
  loading();
  resize(renderer.mobile);
  if (preparing || playing || jumping) syncAnimation();
}

element("play").onclick = pause;
element("rewind").onclick = event => rewind(event.shiftKey);
element("random").onclick = () => withLoader(()=>{
  newRoute();
  linkError(false);
  changeSpeed(1);
  if (savedPosition()) {
    const url=new URL(location.href);
    if (url.origin+"/"===sharePrefix && (/^\/5[\w-]{39}$/.test(url.pathname) || url.pathname==="/index.html"))
      url.pathname="/";
    url.searchParams.delete("p");
    url.hash="";
    history.replaceState(null,"",url);
  }
  playback(true);
});
element("recover").onclick = () => element("random").click();
element("share").onclick = share;
element("skip").onclick = event => skip(event.shiftKey);
element("faster").onclick = () => changeSpeed(2);
element("slower").onclick = () => changeSpeed(.5);
element("photo").onclick = () => withLoader(snapshot);
element("palette").onclick = () => {
  theme = (theme + 1) % 3;
  document.body.dataset.theme = theme;
  paint();
};
element("full").onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
};
document.onfullscreenchange = () => {
  setAction("full", document.fullscreenElement ? words.exit : words.full, "F");
  resize();
};
document.onkeydown = event => {
  if (event.target.closest?.(".extras") && event.code==="Space") return;
  if (event.target===volume && event.code!=="KeyM") return;
  if (!languageMenu.hidden) {
    const items=Array.from(languageMenu.children);
    const i=items.indexOf(document.activeElement);
    const next={ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length,
      Home:0,End:items.length-1}[event.key];
    if (event.key==="Tab") { toggleLanguages(false); return; }
    if (next!==undefined) items[next].focus();
    else if (event.key==="Escape") toggleLanguages(false);
    else return;
    event.preventDefault();
    return;
  }
  if (event.target===language && ["ArrowUp","ArrowDown","Space","Enter"].includes(event.code)) {
    if (event.code.startsWith("Arrow")) { event.preventDefault(); toggleLanguages(true); }
    return;
  }
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (!element("invalid").hidden && event.code!=="KeyR") return;
  if (event.code==="KeyB") {
    event.preventDefault();
    if (!event.repeat) element("pins").click();
    return;
  }
  if (event.code==="KeyM") {
    event.preventDefault();
    if (!event.repeat) {
      volume.value=volume.valueAsNumber ? 0 : lastVolume;
      applyVolume();
    }
    return;
  }
  const id = {
    Space:"play", KeyR:"random", KeyF:"full", KeyC:"palette", KeyS:"photo",
    Equal:"faster", Minus:"slower", ArrowUp:"faster", ArrowDown:"slower",
    NumpadAdd:"faster", NumpadSubtract:"slower"
  }[event.code];
  if (event.code === "ArrowLeft") {
    event.preventDefault();
    rewind(event.shiftKey);
    show();
  } else if (event.code === "ArrowRight") {
    event.preventDefault();
    if (!event.repeat) skip(event.shiftKey);
    show();
  } else if (id) {
    event.preventDefault();
    if (!event.repeat || id === "slower" || id === "faster") element(id).click();
    show();
  } else if (event.code === "KeyH") {
    clearTimeout(timer);
    document.body.classList.toggle("idle");
    label();
  } else if (event.code === "Tab") show();
};
document.querySelector(".extras").addEventListener("click",event=>{
  if (event.detail) event.target.closest("button")?.blur();
},true);
controls.addEventListener("click", e => {
  if (e.detail && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  show();
});
controls.addEventListener("pointerleave", show);
// Use the very same units and bottom-up Y axis as the fragment shader.
function pixelSize() {
  return 2*Math.max(1.30/canvas.height,1.62/canvas.width);
}

let clickTimer;
const marker=element("target");
marker.onanimationend=()=>{marker.hidden=true;};
function placeMarker() {
  if (!zoom.pan || zoom.pan.phase===undefined || jumping) {
    marker.hidden=true;
    return;
  }
  const [x,y]=zoom.offset(motion.fraction);
  const pixel=pixelSize();
  marker.style.left=(50-100*x/(canvas.width*pixel))+"%";
  marker.style.top=(50+100*y/(canvas.height*pixel))+"%";
}

canvas.addEventListener("click", event => {
  clearTimeout(clickTimer);
  if (event.detail>1 || !zoom || lost || jumping || !element("invalid").hidden) return;
  const camera=zoom, depth=zoom.depth, pan=zoom.pan, f=motion.fraction;
  const rect=canvas.getBoundingClientRect();
  const [ox,oy]=zoom.offset(f);
  const x=((event.clientX-rect.left)/rect.width-.5)*canvas.width*pixelSize();
  const y=(.5-(event.clientY-rect.top)/rect.height)*canvas.height*pixelSize();
  // Save the point under the cursor now. While waiting for a possible
  // double-click the view can cross a doubling or an automatic turn.
  clickTimer=setTimeout(()=>withLoader(()=>{
    if (camera!==zoom || jumping || lost || zoom.depth-depth>4n) return;
    const scale=2**(Number(zoom.depth-depth)-f);
    let u=(x+ox)*scale, v=(y+oy)*scale;
    if (pan!==zoom.pan && zoom.pan) {
      const shift=2**Number(zoom.depth-zoom.pan.start);
      u-=zoom.pan.u*shift;
      v-=zoom.pan.v*shift;
    }
    const before=flight.copy(zoom);
    if (!zoom.aim(u,v,motion.fraction)) {
      notice("miss");
      return;
    }
    flight.save(before,motion.fraction,motion.fraction);
    pending=null;
    clearTimeout(noticeTimer);
    noticeKey=null; element("notice").textContent="";
    marker.hidden=false;
    for (const animation of marker.getAnimations()) animation.currentTime=0;
    paint();
    if (!playing) notice("aimed");
  }),250);
});
canvas.addEventListener("dblclick", () => {
  clearTimeout(clickTimer);
  element("full").click();
});
canvas.addEventListener("webglcontextlost", e => {
  e.preventDefault();
  lost = true;
  loading();
  errorKey="restoring";
  element("error").textContent = words[errorKey];
  syncAnimation();
});
canvas.addEventListener("webglcontextrestored", initGraphics);
document.onvisibilitychange = syncAnimation;
document.onpointermove = document.onpointerdown = show;
document.onpaste = event => {
  const text=event.clipboardData?.getData("text/plain").trim() || "";
  const match=text.match(/(?:#|[?&]p=|https:\/\/endlessbrot\.(?:vercel\.app\/s|watooh\.ru)\/)((?:[2345]|v1\.)[A-Za-z0-9_-]+)/);
  if (match && renderer) sharedView("#"+match[1]);
};
function reopenPosition() {
  const saved=savedPosition();
  if (saved) sharedView(saved);
}
window.onhashchange = reopenPosition;
window.onpageshow = event => {
  if (event.persisted) reopenPosition();
};
window.onresize = resize;
let preferred=document.body.dataset.language;
try { preferred ||= localStorage.getItem("endlessbrot.language"); } catch {}
localize(preferred);
try {
  const saved=savedPosition();
  if (saved) {
    if (sharedView(saved) && location.pathname==="/index.html" && location.origin+"/"===sharePrefix && !location.hash)
      frameAddress(saved);
  } else {
    newRoute();
    playing=true;
    setAction("play",words.pause,words.space);
  }
  initGraphics();
  show();
} catch (error) {
  lost = true;
  controls.hidden = true;
  errorKey=renderer ? "failure" : "graphics";
  element("error").textContent = words[errorKey];
  if (element("guide")) document.body.classList.add("fallback");
  console.error(error);
}

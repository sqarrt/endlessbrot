"use strict";
const element = id => document.getElementById(id);
const canvas = document.querySelector("canvas");
const controls = document.querySelector("nav");
const routeHistory = [];
const motion = new Motion();
const tail = 512;
let renderer, zoom, timer, quality, maxSize, noticeTimer;
let request = 0, theme = 0, playing = true, lost = false, jumping = 0;
let screenWidth = 0, screenHeight = 0;

function show() {
  clearTimeout(timer);
  document.body.classList.remove("idle");
  if (playing) timer = setTimeout(() => {
    if (!document.hasFocus() || !controls.matches(":hover, :focus-within")) {
      document.body.classList.add("idle");
    }
  }, 3500);
}

function label() {
  if (document.body.classList.contains("idle")) return;
  const [mantissa, exponent] = motion.label(zoom.depth);
  element("mantissa").textContent = mantissa;
  element("exponent").textContent = exponent;
}

function paint(highQuality = !playing) {
  if (!zoom || !renderer || lost) return;
  const [res, samples] = highQuality ? [1, 4] : quality.setting;
  const w = Math.max(1, Math.round(screenWidth * res));
  const h = Math.max(1, Math.round(screenHeight * res));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  renderer.draw(zoom, motion.fraction, theme, samples);
  label();
}

function resize() {
  if (!renderer || lost) return;
  const dpi = Math.min(devicePixelRatio, maxSize[0] / Math.max(1, innerWidth),
                       maxSize[1] / Math.max(1, innerHeight));
  screenWidth = innerWidth * dpi;
  screenHeight = innerHeight * dpi;
  paint();
}

function newRoute() {
  // Keep the current view until a new target has passed all numeric checks.
  for (let attempt = 0; attempt < 4; attempt++) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    try {
      const route = seed%4 ? Director.pick(seed, "auto", routeHistory) : MandelOrbit.choose(seed);
      zoom = new Pilot.Camera(route, tail);
      routeHistory.push({kind:route.landmark?.kind, anchor:route.anchor, center:route.center});
      if (routeHistory.length > 16) routeHistory.shift();
      jumping = 0;
      motion.fraction = 0;
      motion.previous = null;
      return;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

function frame(now) {
  request = 0;
  if (document.hidden || lost) return;
  if (jumping) {
    // Keep input responsive during long, explicitly requested seeks.
    const until = performance.now() + 10;
    do {
      const count = Math.min(4096, jumping);
      zoom.jump(count, count===jumping);
      jumping -= count;
    } while (jumping && performance.now() < until);
    if (jumping) {
      label();
      request = requestAnimationFrame(frame);
      return;
    }
    if (!playing) { paint(true); return; }
  }
  if (!playing) return;
  const elapsed = motion.step(zoom, now);
  zoom.scout();
  const measuring = quality.begin(now, elapsed);
  paint(false);
  if (measuring) quality.end();
  request = requestAnimationFrame(frame);
}

function syncAnimation() {
  if (request) cancelAnimationFrame(request);
  request = 0;
  motion.previous = null;
  if (document.hidden || lost) return;
  if (playing || jumping) request = requestAnimationFrame(frame);
  else paint(true);
}

function changeSpeed(factor) {
  motion.rate = Math.max(.0625, Math.min(8, motion.rate * factor));
  element("slower").disabled = motion.rate <= .0625;
  element("faster").disabled = motion.rate >= 8;
  element("speed").textContent = "×2 за " + (1 / motion.rate).toLocaleString("ru-RU") + " с";
}

function skip(million) {
  if (jumping || lost) return;
  jumping = million ? 1_000_000 : 4096;
  syncAnimation();
}

function setAction(id, name, key) {
  element(id).setAttribute("aria-label", name);
  element(id).title = name + " (" + key + ")";
}

function playback(on) {
  playing = on;
  document.body.classList.toggle("paused", !playing);
  setAction("play", playing ? "Пауза" : "Продолжить", "пробел");
  show();
  syncAnimation();
}

function pause() { playback(!playing); }

function notice(text) {
  clearTimeout(noticeTimer);
  element("notice").textContent=text;
  noticeTimer=setTimeout(()=>{ element("notice").textContent=""; },3200);
}

function sharedView(fragment) {
  try {
    const saved=Position.decode(fragment);
    zoom=saved.zoom;
    jumping=0;
    motion.fraction=saved.fraction;
    motion.rate=saved.rate;
    motion.previous=null;
    document.body.dataset.theme=theme=saved.theme;
    changeSpeed(1);
    playback(false);
    return true;
  } catch {
    notice("Не удалось прочитать ссылку. Проверьте, что она скопирована целиком.");
    return false;
  }
}

async function share() {
  if (jumping) { notice("Дождитесь окончания перемотки"); return; }
  const site=/^https?:$/.test(location.protocol)
    ? location.origin+location.pathname : "https://sqarrt.github.io/endlessbrot/";
  const url=site+Position.encode(zoom,motion.fraction,motion.rate,theme);
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // The local WebView and some browsers don't expose the async API.
    const field=document.createElement("textarea");
    field.value=url;
    field.readOnly=true;
    field.style.cssText="position:fixed;left:0;top:0;opacity:0";
    document.body.append(field);
    field.select();
    let copied=false;
    try { copied=document.execCommand("copy"); } catch {}
    field.remove();
    if (!copied) { window.prompt("Скопируйте ссылку на кадр",url); return; }
  }
  notice("Ссылка на кадр скопирована");
}

function snapshot() {
  paint(true);
  const name = "Mandelbrot-" + zoom.seed.toString(16) +
    "-2pow" + zoom.depth + "-" + Math.floor(motion.fraction * 1000) + ".png";
  canvas.toBlob(blob => {
    if (!blob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 15000);
  });
}

function initGraphics() {
  renderer = new FractalRenderer(canvas, tail);
  quality = new Quality(renderer.gl);
  maxSize = renderer.gl.getParameter(renderer.gl.MAX_VIEWPORT_DIMS);
  element("error").textContent = "";
  lost = false;
  resize();
  syncAnimation();
}

element("play").onclick = pause;
element("random").onclick = () => {
  newRoute();
  if (location.hash) history.replaceState(null,"",location.href.split("#")[0]);
  playback(true);
};
element("share").onclick = share;
element("skip").onclick = event => skip(event.shiftKey);
element("faster").onclick = () => changeSpeed(2);
element("slower").onclick = () => changeSpeed(.5);
element("photo").onclick = snapshot;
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
  setAction("full", document.fullscreenElement ? "Выйти из полноэкранного режима" : "На весь экран", "F");
  resize();
};
document.onkeydown = event => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const id = {
    Space:"play", KeyR:"random", KeyF:"full", KeyC:"palette", KeyS:"photo",
    Equal:"faster", Minus:"slower", ArrowUp:"faster", ArrowDown:"slower",
    NumpadAdd:"faster", NumpadSubtract:"slower"
  }[event.code];
  if (event.code === "ArrowRight") {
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
controls.addEventListener("click", e => {
  if (e.detail && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  show();
});
controls.addEventListener("pointerleave", show);
canvas.addEventListener("dblclick", () => element("full").click());
canvas.addEventListener("webglcontextlost", e => {
  e.preventDefault();
  lost = true;
  element("error").textContent = "Восстанавливаю отрисовку…";
  syncAnimation();
});
canvas.addEventListener("webglcontextrestored", initGraphics);
document.onvisibilitychange = syncAnimation;
document.onpointermove = document.onpointerdown = show;
document.onpaste = event => {
  const text=event.clipboardData?.getData("text/plain").trim() || "";
  const i=text.indexOf(Position.prefix);
  if (i>=0 && renderer) sharedView(text.slice(i));
};
window.onhashchange = () => {
  if (location.hash) sharedView(location.hash);
};
window.onresize = resize;
try {
  if (!location.hash || !sharedView(location.hash)) newRoute();
  changeSpeed(1);
  initGraphics();
  show();
} catch (error) {
  lost = true;
  controls.hidden = true;
  element("error").textContent = error.message;
}

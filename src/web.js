const guide=document.getElementById("guide");
const book=document.getElementById("book");
const pathToRoot=document.body.dataset.root || "./";
let resumeFlight=false;

function guideLanguage(code) {
  const [title,,,label]=guides[code];
  document.title=title+" | Endlessbrot by watooh";
  book.title=label;
  book.setAttribute("aria-label",label);
  if (guide.lang!==code) {
    guide.innerHTML=article(code,pathToRoot);
    guide.lang=code;
  }
}
book.onclick=()=>{
  if (jumping) { notice("wait"); return; }
  clearTimeout(clickTimer);
  resumeFlight=playing;
  if (playing) playback(false);
  guide.showModal();
  guide.scrollTop=0;
};
guide.onclose=()=>{
  if (resumeFlight && !lost) playback(true);
};
guide.onclick=event=>{
  if (event.target!==guide) return;
  const r=guide.getBoundingClientRect();
  if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)
    guide.close();
};
guide.onkeydown=event=>event.stopPropagation();

guide.addEventListener("click",event=>{
  const link=event.target.closest("footer a");
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    try { localStorage.setItem("endlessbrot.language",link.lang); } catch {}
  }
});

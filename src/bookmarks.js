const bookmarks=(()=>{
  const translations={
    en:"Bookmarks|Save frame|Name (optional)|My places|Editor's picks|Remove|Remove?|Close|Already saved|Could not save. Check browser storage.",
    ru:"Закладки|Сохранить кадр|Название (необязательно)|Мои места|Подборка|Удалить|Удалить?|Закрыть|Уже сохранено|Не удалось сохранить. Проверьте хранилище браузера.",
    es:"Marcadores|Guardar vista|Nombre (opcional)|Mis lugares|Selección|Eliminar|¿Eliminar?|Cerrar|Ya guardado|No se pudo guardar. Revisa el almacenamiento del navegador.",
    fr:"Favoris|Enregistrer la vue|Nom (facultatif)|Mes lieux|Sélection|Supprimer|Supprimer ?|Fermer|Déjà enregistré|Échec de l’enregistrement. Vérifiez le stockage du navigateur.",
    de:"Lesezeichen|Ansicht speichern|Name (optional)|Meine Orte|Auswahl|Entfernen|Entfernen?|Schließen|Schon gespeichert|Speichern fehlgeschlagen. Prüfe den Browserspeicher.",
    pt:"Favoritos|Salvar imagem|Nome (opcional)|Meus lugares|Seleção|Excluir|Excluir?|Fechar|Já salvo|Não foi possível salvar. Verifique o armazenamento do navegador.",
    zh:"书签|保存画面|名称（可选）|我的收藏|精选|删除|确认删除？|关闭|已保存|无法保存，请检查浏览器存储空间。",
    ja:"ブックマーク|画面を保存|名前（任意）|お気に入り|おすすめ|削除|削除しますか？|閉じる|保存済み|保存できません。ブラウザのストレージを確認してください。",
    hi:"बुकमार्क|दृश्य सहेजें|नाम (वैकल्पिक)|मेरी जगहें|चुनिंदा जगहें|हटाएँ|हटाएँ?|बंद करें|पहले से सहेजा है|सहेजा नहीं जा सका। ब्राउज़र का स्टोरेज जाँचें।",
    ar:"الإشارات المرجعية|حفظ المشهد|الاسم (اختياري)|أماكني|مختارات|حذف|حذف؟|إغلاق|محفوظ بالفعل|تعذر الحفظ. تحقق من مساحة التخزين في المتصفح."
  };
  const key="endlessbrot.bookmarks.v1";
  const get=id=>document.getElementById(id);
  const panel=get("library"), input=get("pin-name"), status=get("pin-status");
  const collection=panel.querySelector(".collection");
  let labels, resume=false, active=null;

  function localize(code) {
    labels=translations[code].split("|");
    const [title,save,placeholder,mine,picks,,,close]=labels;
    get("library-title").textContent=title;
    get("personal").textContent=mine;
    get("featured").textContent=picks;
    input.placeholder=placeholder;
    input.setAttribute("aria-label",placeholder);
    for(const [id,text] of [["pins",title+" (B)"],["dismiss",close],["save-pin",save]]) {
      get(id).title=text;
      get(id).setAttribute("aria-label",text);
    }
    get("save-pin").textContent="+ "+save;
  }

  function read() {
    const rows=JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(rows) || !rows.every(row=>row && typeof row.id==="string" &&
        typeof row.name==="string" && typeof row.preview==="string" &&
        /^data:image\/(webp|png|jpeg);base64,/.test(row.preview))) throw Error("Bookmarks");
    return rows;
  }
  function change(update) {
    try {
      const rows=update(read());
      if (!rows) return;
      localStorage.setItem(key,JSON.stringify(rows));
      status.textContent="";
      personal(rows);
    } catch { status.textContent=labels[9]; }
  }
  function select(id) {
    active=id;
    for(const card of panel.querySelectorAll(".place")) {
      card.setAttribute("aria-current",String(card.dataset.position===active));
    }
  }
  function open(id) {
    if (!sharedView(id)) { panel.close(); return; }
    resume=false;
    marker.hidden=true;
    input.value="";
    status.textContent="";
    select(id);
    // Keep the address in sync even when a visitor arrived via another frame.
    if (document.body.dataset.root && /^https?:$/.test(location.protocol)) {
      history.replaceState(null,"","?p="+id.slice(1));
    }
    if (innerWidth<760) panel.close();
  }
  function tile(row,index,own) {
    const box=document.createElement("div");
    const card=document.createElement("button");
    const img=new Image();
    const label=document.createElement("span");
    card.className="place";
    card.dataset.position=row.id;
    card.setAttribute("aria-current",String(active===row.id));
    img.alt="";
    img.loading="lazy";
    img.src=own ? row.preview : (document.body.dataset.root || "")+row.file;
    label.dir="auto";
    if (own) {
      label.textContent=row.name;
    } else {
      const power=document.createElement("sup");
      power.textContent=row.depth.toLocaleString(language.value,{useGrouping:false});
      label.dir="ltr";
      label.append("2",power,"×");
    }
    card.title=label.textContent;
    card.onclick=()=>open(row.id);
    card.append(img,label);
    box.append(card);
    if (own) {
      const remove=document.createElement("button");
      remove.className="erase";
      remove.title=labels[5];
      remove.setAttribute("aria-label",labels[5]+" · "+label.textContent);
      remove.textContent="×";
      remove.onblur=()=>{ remove.textContent="×"; };
      remove.onclick=()=>{
        if (remove.textContent==="×") {
          remove.focus();
          remove.textContent=labels[6];
          return;
        }
        change(rows=>rows.filter(item=>item.id!==row.id));
      };
      box.append(remove);
    } else {
      const number=document.createElement("small");
      number.textContent=String(index+1).padStart(2,"0");
      card.prepend(number);
    }
    return box;
  }
  function personal(rows) {
    get("personal").hidden=!rows.length;
    get("mine").replaceChildren(...rows.map((row,i)=>tile(row,i,true)));
  }
  function refresh() {
    try { personal(read()); }
    catch { personal([]); status.textContent=labels[9]; }
  }
  window.addEventListener("storage",event=>{
    if (panel.open && (!event.key || event.key===key)) refresh();
  });
  get("pin-form").onsubmit=event=>{
    event.preventDefault();
    const id=Position.encode(zoom,motion.fraction,motion.rate,theme);
    change(rows=>{
      if (rows.some(row=>row.id===id)) { status.textContent=labels[8]; return; }
      // WebGL's default drawing buffer is only valid during the draw task.
      const thumb=document.createElement("canvas");
      thumb.width=224;
      thumb.height=126;
      const ctx=thumb.getContext("2d");
      paint();
      const scale=Math.max(thumb.width/canvas.width,thumb.height/canvas.height);
      const w=canvas.width*scale,h=canvas.height*scale;
      ctx.drawImage(canvas,(thumb.width-w)/2,(thumb.height-h)/2,w,h);
      const [m,e]=motion.label(zoom.depth);
      const name=input.value.trim() || (e ? m+"^"+e+"×" : m);
      return [{id,name,preview:thumb.toDataURL("image/webp",.78)},...rows];
    });
    if (!status.textContent) {
      collection.scrollTop=0;
      input.value="";
      select(id);
    }
  };
  get("pins").onclick=()=>{
    if (jumping) { notice("wait"); return; }
    if (!zoom || lost || !get("invalid").hidden) return;
    clearTimeout(clickTimer);
    resume=playing;
    if (playing) playback(false);
    input.value="";
    status.textContent="";
    active=Position.encode(zoom,motion.fraction,motion.rate,theme);
    refresh();
    get("picks").replaceChildren(...places.map((row,i)=>tile(row,i,false)));
    panel.showModal();
    if (resume) collection.scrollTop=0;
  };
  get("dismiss").onclick=()=>panel.close();
  panel.onclick=event=>{
    if (event.target!==panel) return;
    const r=panel.getBoundingClientRect();
    if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)
      panel.close();
  };
  panel.onkeydown=event=>{
    event.stopPropagation();
    if (event.code==="KeyB" && event.target!==input && !event.repeat) panel.close();
  };
  panel.onclose=()=>{ if (resume && !lost) playback(true); };
  return {localize};
})();

// Each row contains the language name, control labels and feedback messages.
// Keep keyboard shortcuts, the brand and numerical values outside the translations.
const languages = (() => {
  const keys = ("name language canvas scale controls pause resume space random skip slower faster speed " +
    "palette photo share copy full exit invalid help wait prompt copied miss aimed restoring graphics failure").split(" ");
  const rows = {
    en: [
      "English|Language|Automatic zoom into the Mandelbrot set|Magnification|Zoom controls",
      "Pause|Resume|Space|Start over|Skip 4,096 doublings (→) or one million (Shift + →)|Slower|Faster|×2 in {n} s",
      "Change palette|Save frame as PNG|Share|Copy link to this frame|Full screen|Exit full screen",
      "Could not open this frame|Check that you copied the whole link. You can paste it directly into the app.",
      "Wait for the jump to finish|Copy the link to this frame|Frame link copied",
      "No target nearby. Click closer to the edge of the pattern.|Target selected. Press ▶ to continue.",
      "Restoring graphics…|WebGL 2 is required. Enable hardware acceleration in your browser.|Could not start the flight. Reload the app."
    ],
    ru: [
      "Русский|Язык|Автоматическое приближение к множеству Мандельброта|Масштаб|Управление приближением",
      "Пауза|Продолжить|Пробел|Начать заново|Вперёд на 4 096 удвоений (→) или на миллион (Shift + →)|Медленнее|Быстрее|×2 за {n} с",
      "Сменить палитру|Сохранить кадр в PNG|Поделиться|Скопировать ссылку на кадр|На весь экран|Выйти из полноэкранного режима",
      "Не удалось открыть кадр|Проверьте, что ссылка скопирована целиком. Её можно вставить прямо в окно приложения.",
      "Дождитесь окончания перемотки|Скопируйте ссылку на кадр|Ссылка на кадр скопирована",
      "Рядом нет цели. Нажмите ближе к границе узора.|Цель выбрана. Нажмите ▶ для продолжения.",
      "Восстанавливаю отрисовку…|Нужен WebGL 2. Включите аппаратное ускорение в браузере.|Не удалось начать полёт. Перезапустите приложение."
    ],
    es: [
      "Español|Idioma|Acercamiento automático al conjunto de Mandelbrot|Aumento|Controles de zoom",
      "Pausar|Continuar|Espacio|Reiniciar|Avanzar 4096 duplicaciones de escala (→) o un millón (Shift + →)|Más lento|Más rápido|×2 en {n} s",
      "Cambiar paleta|Guardar imagen en PNG|Compartir|Copiar enlace a esta imagen|Pantalla completa|Salir de pantalla completa",
      "No se pudo abrir la imagen|Comprueba que has copiado el enlace completo. Puedes pegarlo directamente en la aplicación.",
      "Espera a que termine el salto|Copia el enlace a esta imagen|Enlace copiado",
      "No hay un destino cercano. Pulsa más cerca del borde del patrón.|Destino seleccionado. Pulsa ▶ para continuar.",
      "Restaurando gráficos…|Se necesita WebGL 2. Activa la aceleración por hardware en el navegador.|No se pudo iniciar el recorrido. Vuelve a cargar la aplicación."
    ],
    fr: [
      "Français|Langue|Zoom automatique dans l’ensemble de Mandelbrot|Grossissement|Commandes de zoom",
      "Pause|Reprendre|Espace|Recommencer|Avancer de 4 096 doublements (→) ou d’un million (Shift + →)|Ralentir|Accélérer|×2 en {n} s",
      "Changer de palette|Enregistrer l’image en PNG|Partager|Copier le lien vers cette image|Plein écran|Quitter le plein écran",
      "Impossible d’ouvrir cette image|Vérifiez que le lien est complet. Vous pouvez le coller directement dans l’application.",
      "Attendez la fin du saut|Copiez le lien vers cette image|Lien copié",
      "Aucune cible à proximité. Cliquez plus près du bord du motif.|Cible choisie. Appuyez sur ▶ pour continuer.",
      "Restauration de l’affichage…|WebGL 2 est requis. Activez l’accélération matérielle du navigateur.|Impossible de démarrer le voyage. Rechargez l’application."
    ],
    de: [
      "Deutsch|Sprache|Automatischer Zoom in die Mandelbrot-Menge|Vergrößerung|Zoomsteuerung",
      "Pause|Fortsetzen|Leertaste|Neu starten|4.096 Verdopplungen (→) oder eine Million (Shift + →) vorspringen|Langsamer|Schneller|×2 in {n} s",
      "Farbpalette wechseln|Bild als PNG speichern|Teilen|Link zu diesem Bild kopieren|Vollbild|Vollbild beenden",
      "Bild konnte nicht geöffnet werden|Prüfe, ob der Link vollständig ist. Du kannst ihn direkt in die App einfügen.",
      "Warte, bis der Sprung abgeschlossen ist|Kopiere den Link zu diesem Bild|Link kopiert",
      "Kein Ziel in der Nähe. Klicke näher an den Rand des Musters.|Ziel gewählt. Mit ▶ fortsetzen.",
      "Grafik wird wiederhergestellt…|WebGL 2 wird benötigt. Aktiviere die Hardwarebeschleunigung im Browser.|Start fehlgeschlagen. Lade die App neu."
    ],
    pt: [
      "Português|Idioma|Zoom automático no conjunto de Mandelbrot|Ampliação|Controles de zoom",
      "Pausar|Continuar|Espaço|Recomeçar|Avançar 4.096 duplicações de escala (→) ou um milhão (Shift + →)|Mais devagar|Mais rápido|×2 em {n} s",
      "Trocar paleta|Salvar imagem em PNG|Compartilhar|Copiar link desta imagem|Tela cheia|Sair da tela cheia",
      "Não foi possível abrir a imagem|Verifique se o link foi copiado por inteiro. Você pode colá-lo diretamente no aplicativo.",
      "Aguarde a conclusão do salto|Copie o link desta imagem|Link copiado",
      "Nenhum alvo próximo. Toque mais perto da borda do padrão.|Alvo selecionado. Pressione ▶ para continuar.",
      "Restaurando gráficos…|É necessário usar WebGL 2. Ative a aceleração de hardware no navegador.|Não foi possível iniciar a viagem. Recarregue o aplicativo."
    ],
    zh: [
      "简体中文|语言|自动放大曼德博集合|放大倍数|缩放控制",
      "暂停|继续|空格键|重新开始|前进 4096 次倍增（→）或 100 万次倍增（Shift + →）|减速|加速|{n} 秒放大 2 倍",
      "切换配色|将画面保存为 PNG|分享|复制当前画面的链接|全屏|退出全屏",
      "无法打开此画面|请检查链接是否完整。你可以直接将链接粘贴到应用中。",
      "请等待跳转完成|请复制当前画面的链接|画面链接已复制",
      "附近没有目标，请点击更靠近图案边缘的位置。|已选择目标，按 ▶ 继续。",
      "正在恢复画面…|需要 WebGL 2。请在浏览器中启用硬件加速。|无法开始，请重新加载应用。"
    ],
    ja: [
      "日本語|言語|マンデルブロ集合を自動で拡大|倍率|ズーム操作",
      "一時停止|再開|スペース|最初から|倍率の倍増を4,096回分（→）または100万回分（Shift + →）進める|遅くする|速くする|{n}秒で2倍",
      "配色を変更|画像をPNGで保存|共有|この画像のリンクをコピー|全画面表示|全画面表示を終了",
      "画像を開けませんでした|リンクがすべてコピーされているか確認してください。アプリに直接貼り付けることもできます。",
      "移動が終わるまでお待ちください|この画像のリンクをコピーしてください|リンクをコピーしました",
      "近くに目標がありません。模様の縁に近い場所を選んでください。|目標を選択しました。▶で再開します。",
      "描画を復元中…|WebGL 2が必要です。ブラウザのハードウェアアクセラレーションを有効にしてください。|開始できませんでした。アプリを再読み込みしてください。"
    ],
    hi: [
      "हिन्दी|भाषा|मैंडेलब्रॉट समुच्चय में अपने आप ज़ूम करें|आवर्धन|ज़ूम नियंत्रण",
      "रोकें|जारी रखें|स्पेस|फिर शुरू करें|4,096 बार (→) या दस लाख बार (Shift + →) ज़ूम दोगुना करें|धीमा करें|तेज़ करें|{n} सेकंड में ×2",
      "रंग बदलें|चित्र PNG में सहेजें|साझा करें|इस चित्र का लिंक कॉपी करें|पूरी स्क्रीन|पूरी स्क्रीन से बाहर निकलें",
      "चित्र नहीं खुल सका|जाँचें कि पूरा लिंक कॉपी हुआ है। आप इसे सीधे ऐप में पेस्ट कर सकते हैं।",
      "आगे बढ़ने की प्रक्रिया पूरी होने दें|इस चित्र का लिंक कॉपी करें|चित्र का लिंक कॉपी हो गया",
      "आसपास कोई लक्ष्य नहीं मिला। पैटर्न के किनारे के करीब टैप करें।|लक्ष्य चुना गया। जारी रखने के लिए ▶ दबाएँ।",
      "चित्र बहाल हो रहा है…|WebGL 2 की ज़रूरत है। ब्राउज़र में हार्डवेयर एक्सेलरेशन चालू करें।|शुरू नहीं हो सका। ऐप फिर से लोड करें।"
    ],
    ar: [
      "العربية|اللغة|تكبير تلقائي لمجموعة ماندلبروت|درجة التكبير|أدوات التكبير",
      "إيقاف مؤقت|متابعة|المسافة|البدء من جديد|تقدّم ٤٠٩٦ مضاعفة (→) أو مليون مضاعفة (Shift + →)|أبطأ|أسرع|×٢ في {n} ث",
      "تغيير الألوان|حفظ الصورة بصيغة PNG|مشاركة|نسخ رابط هذه الصورة|ملء الشاشة|الخروج من ملء الشاشة",
      "تعذّر فتح الصورة|تأكد من نسخ الرابط بالكامل. يمكنك لصقه مباشرة في التطبيق.",
      "انتظر حتى يكتمل الانتقال|انسخ رابط هذه الصورة|تم نسخ رابط الصورة",
      "لا يوجد هدف قريب. اضغط بالقرب من حافة النمط.|تم اختيار الهدف. اضغط على ▶ للمتابعة.",
      "جارٍ استعادة العرض…|يلزم WebGL 2. فعّل تسريع الأجهزة في المتصفح.|تعذّر بدء الرحلة. أعد تحميل التطبيق."
    ]
  };
  const shareErrors={
    en:"This frame could not be encoded. Try again a little farther along.",
    ru:"Не удалось закодировать кадр. Попробуйте чуть дальше по ходу полёта.",
    es:"No se pudo codificar esta vista. Inténtalo un poco más adelante.",
    fr:"Impossible de coder cette vue. Réessayez un peu plus loin.",
    de:"Diese Ansicht konnte nicht kodiert werden. Versuche es etwas weiter im Flug erneut.",
    pt:"Não foi possível codificar esta vista. Tente um pouco mais adiante.",
    zh:"无法编码此画面，请继续放大后重试。",
    ja:"この画面を保存できませんでした。もう少し進んでからお試しください。",
    hi:"यह दृश्य एन्कोड नहीं हो सका। थोड़ा आगे बढ़कर फिर कोशिश करें।",
    ar:"تعذر ترميز المشهد. حاول مجددًا بعد التقدم قليلًا."
  };
  const audio = {
    en:["Ambient sound","Volume","Press ▶ to hear the sound","Audio is unavailable"],
    ru:["Космический эмбиент","Громкость","Нажмите ▶, чтобы услышать звук","Звук недоступен"],
    es:["Sonido ambiental","Volumen","Pulsa ▶ para escuchar","Audio no disponible"],
    fr:["Ambiance sonore","Volume","Appuyez sur ▶ pour écouter","Son indisponible"],
    de:["Klanglandschaft","Lautstärke","Zum Anhören ▶ drücken","Ton nicht verfügbar"],
    pt:["Som ambiente","Volume","Pressione ▶ para ouvir","Áudio indisponível"],
    zh:["环境音乐","音量","按 ▶ 播放声音","音频不可用"],
    ja:["アンビエント音楽","音量","▶を押すと音が流れます","音声を利用できません"],
    hi:["परिवेश संगीत","आवाज़","सुनने के लिए ▶ दबाएँ","ऑडियो उपलब्ध नहीं है"],
    ar:["موسيقى محيطية","مستوى الصوت","اضغط على ▶ للاستماع","الصوت غير متاح"]
  };
  const loading={
    en:"Loading",ru:"Загрузка",es:"Cargando",fr:"Chargement",de:"Laden",pt:"Carregando",
    zh:"加载中",ja:"読み込み中",hi:"लोड हो रहा है",ar:"جارٍ التحميل"
  };
  const rewind={
    en:"Rewind and pause",ru:"Перемотать назад и остановить",es:"Retroceder y pausar",
    fr:"Reculer et mettre en pause",de:"Zurückspulen und pausieren",pt:"Voltar e pausar",
    zh:"后退并暂停",ja:"巻き戻して一時停止",hi:"पीछे जाएँ और रोकें",ar:"رجوع وإيقاف مؤقت"
  };
  return Object.fromEntries(Object.entries(rows).map(([code,groups])=>{
    const values=groups.join("|").split("|");
    if (values.length!==keys.length) throw new Error(code);
    const [sound,volume,listen,silent]=audio[code];
    return [code,{...Object.fromEntries(keys.map((key,i)=>[key,values[i]])),sound,volume,listen,silent,loading:loading[code],rewind:rewind[code],shareError:shareErrors[code]}];
  }));
})();

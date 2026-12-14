// The static site and live language switch use the same copy.
const guides = {
  en: [
    "Mandelbrot Set Explorer – Interactive Fractal Zoom",
    "Explore the Mandelbrot set online. Steer a continuous deep zoom, hear the patterns as ambient music and share an exact frame. No installation required.",
    "Explore the Mandelbrot set", "Guide", "Close",
    "Pick a frame below and press ▶. Click near a bright edge to steer, then watch the autopilot take over. Space pauses the zoom. Share copies a link that opens at the same magnification, on pause.",
    "Spiral", "Branching filaments", "Edge of a miniature",
    "What is the Mandelbrot set?",
    "Each pixel represents a complex number c. Start at zero, square the result and add c. Repeat. If the sequence stays bounded forever, c belongs to the set.",
    "Try c = −1. The orbit alternates between 0 and −1. For c = 1 it goes 0, 1, 2, 5, 26… Once the distance from zero exceeds 2, escape is certain.",
    "Where do the colours and music come from?",
    "Two neighbouring points can take very different numbers of steps to escape. These differences trace the coloured bands. Raise the volume to hear the same escape times shape the chords. Change the palette to see the bands in new colours while the harmony stays the same.",
    "How deep can you zoom?",
    "After 1,000 doublings, the view is about 10³⁰¹ times narrower. Endlessbrot tracks small offsets from a reference orbit and updates the reference as the camera moves. This lets the flight continue beyond ordinary floating-point precision. It follows a changing path along the boundary."
  ],
  ru: [
    "Множество Мандельброта онлайн — бесконечный зум",
    "Исследуйте фрактал Мандельброта в браузере. Направляйте полёт кликом, слушайте музыку узоров и делитесь ссылкой на точный кадр без установки приложения.",
    "Путешествие по множеству Мандельброта", "Как это работает", "Закрыть",
    "Выберите кадр и нажмите ▶. Кликните рядом со светлой границей, чтобы направить камеру. Дальше курс подхватит автопилот. Пробел ставит полёт на паузу. Кнопка «Поделиться» копирует ссылку на этот кадр с тем же масштабом.",
    "Спираль", "Ветвящиеся нити", "Край миниатюры",
    "Что такое множество Мандельброта?",
    "Каждому пикселю соответствует комплексное число c. Начните с нуля, возведите его в квадрат и прибавьте c. Повторяйте с полученным числом. Если последовательность навсегда остаётся ограниченной, точка c входит в множество.",
    "Попробуйте c = −1. Получится чередование 0 и −1. При c = 1 ряд другой — 0, 1, 2, 5, 26… Как только расстояние от нуля превысит 2, последовательность точно уйдёт в бесконечность.",
    "Откуда берутся цвет и музыка?",
    "Даже соседним точкам для выхода за границу радиуса 2 может потребоваться разное число шагов. Эти различия и рисуют цветные полосы. Прибавьте громкость, чтобы услышать, как от времени выхода зависят аккорды. Смените палитру — цвета изменятся, а гармония сохранится.",
    "Как работает бесконечное приближение?",
    "Через 1000 удвоений видимый участок сужается примерно в 10³⁰¹ раз. Endlessbrot вычисляет малые отклонения от опорной орбиты и обновляет её по мере движения камеры. Так можно продолжать полёт за пределами обычной точности чисел с плавающей запятой. Камера по пути меняет курс вдоль границы."
  ],
  es: [
    "Conjunto de Mandelbrot en línea – Zoom fractal interactivo",
    "Explora el conjunto de Mandelbrot en el navegador. Dirige el zoom, escucha la música de los patrones y comparte un enlace a la vista exacta.",
    "Explora el conjunto de Mandelbrot", "Guía", "Cerrar",
    "Elige una imagen y pulsa ▶. Haz clic cerca de un borde brillante para orientar la cámara. Luego el piloto automático retomará el control. Usa la barra espaciadora para pausar y Compartir para copiar un enlace a la vista en pausa.",
    "Espiral", "Filamentos ramificados", "Borde de una miniatura",
    "¿Qué es el conjunto de Mandelbrot?",
    "Cada píxel representa un número complejo c. Empieza en cero, eleva al cuadrado y suma c. Repite con el resultado. Si la sucesión permanece acotada para siempre, c pertenece al conjunto.",
    "Con c = −1 la órbita alterna entre 0 y −1. Con c = 1 obtenemos 0, 1, 2, 5, 26… Si la distancia al origen supera 2, la órbita escapará al infinito.",
    "¿De dónde salen los colores y la música?",
    "Dos puntos vecinos pueden tardar tiempos muy distintos en escapar. Esas diferencias dibujan las bandas de color. Sube el volumen para oír cómo esos tiempos determinan los acordes. La paleta cambia los colores y conserva la armonía.",
    "¿Hasta dónde llega el zoom?",
    "Tras duplicar el aumento 1000 veces, el campo visible es unas 10³⁰¹ veces más estrecho. Endlessbrot calcula pequeñas desviaciones de una órbita de referencia que se actualiza al avanzar por el borde. Así supera la precisión habitual de la coma flotante."
  ],
  fr: [
    "Ensemble de Mandelbrot – Zoom fractal interactif en ligne",
    "Explorez l’ensemble de Mandelbrot dans votre navigateur. Pilotez le zoom, écoutez les motifs et partagez un lien vers une vue précise.",
    "Explorer l’ensemble de Mandelbrot", "Guide", "Fermer",
    "Choisissez une image et appuyez sur ▶. Cliquez près d’un contour lumineux pour orienter la caméra. Le pilote automatique prendra le relais. La barre d’espace met le vol en pause. Le bouton de partage copie le lien vers cette vue en pause.",
    "Spirale", "Filaments ramifiés", "Bord d’une miniature",
    "Qu’est-ce que l’ensemble de Mandelbrot ?",
    "Chaque pixel représente un nombre complexe c. Partez de zéro, élevez au carré et ajoutez c. Recommencez avec le résultat. Si la suite reste bornée indéfiniment, c appartient à l’ensemble.",
    "Avec c = −1, l’orbite alterne entre 0 et −1. Avec c = 1, on obtient 0, 1, 2, 5, 26… Dès que la distance à l’origine dépasse 2, l’orbite s’échappe vers l’infini.",
    "D’où viennent les couleurs et la musique ?",
    "Deux points voisins peuvent mettre des temps très différents à s’échapper. Ces écarts dessinent les bandes colorées. Montez le volume pour entendre les accords issus de ces mêmes durées. La palette change les couleurs sans modifier l’harmonie.",
    "Jusqu’où peut-on zoomer ?",
    "Après 1 000 doublements, le champ visible est environ 10³⁰¹ fois plus étroit. Endlessbrot calcule de petits écarts par rapport à une orbite de référence renouvelée au fil du trajet le long du contour. Le zoom dépasse ainsi la précision habituelle des nombres à virgule flottante."
  ],
  de: [
    "Mandelbrot-Menge erkunden – Interaktiver Fraktal-Zoom",
    "Erkunde die Mandelbrot-Menge im Browser. Steuere den Zoom, höre die Muster als Musik und teile einen Link zum genauen Bildausschnitt.",
    "Die Mandelbrot-Menge erkunden", "Anleitung", "Schließen",
    "Wähle ein Bild und drücke ▶. Klicke nahe einer hellen Kante, um die Kamera zu lenken. Danach übernimmt der Autopilot. Die Leertaste pausiert den Flug. Mit Teilen kopierst du einen Link zur pausierten Ansicht.",
    "Spirale", "Verzweigte Fäden", "Rand einer Miniatur",
    "Was ist die Mandelbrot-Menge?",
    "Jeder Bildpunkt steht für eine komplexe Zahl c. Beginne bei null, quadriere den Wert und addiere c. Wiederhole das mit dem Ergebnis. Bleibt die Folge für immer beschränkt, gehört c zur Menge.",
    "Bei c = −1 wechselt die Folge zwischen 0 und −1. Bei c = 1 ergibt sich 0, 1, 2, 5, 26… Sobald der Abstand vom Ursprung größer als 2 ist, wächst er ins Unendliche.",
    "Wie entstehen Farben und Musik?",
    "Benachbarte Punkte brauchen oft sehr unterschiedlich viele Schritte, um zu entkommen. Daraus entstehen Farbbänder. Erhöhe die Lautstärke, um die daraus gebildeten Akkorde zu hören. Die Palette ändert die Farben und lässt die Harmonie bestehen.",
    "Wie tief geht der Zoom?",
    "Nach 1000 Verdopplungen ist der Ausschnitt etwa 10³⁰¹ Mal schmaler. Endlessbrot berechnet kleine Abweichungen von einer Referenzbahn und erneuert diese auf dem Weg am Rand entlang. So geht der Zoom über die übliche Gleitkommagenauigkeit hinaus."
  ],
  pt: [
    "Conjunto de Mandelbrot online – Zoom fractal interativo",
    "Explore o conjunto de Mandelbrot no navegador. Controle o zoom, ouça os padrões em forma de música e compartilhe um link para a imagem exata.",
    "Explore o conjunto de Mandelbrot", "Guia", "Fechar",
    "Escolha uma imagem e pressione ▶. Clique perto de uma borda iluminada para guiar a câmera. Depois o piloto automático assume. A barra de espaço pausa o voo. Compartilhar copia o link para a imagem em pausa.",
    "Espiral", "Filamentos ramificados", "Borda de uma miniatura",
    "O que é o conjunto de Mandelbrot?",
    "Cada pixel representa um número complexo c. Comece em zero, eleve ao quadrado e some c. Repita com o resultado. Se a sequência permanecer limitada para sempre, c pertence ao conjunto.",
    "Para c = −1, a órbita alterna entre 0 e −1. Para c = 1, temos 0, 1, 2, 5, 26… Se a distância até a origem ultrapassar 2, a órbita escapará para o infinito.",
    "De onde vêm as cores e a música?",
    "Pontos vizinhos podem levar tempos muito diferentes para escapar. Essas diferenças formam faixas coloridas. Aumente o volume para ouvir como os mesmos tempos definem os acordes. Trocar a paleta mantém a harmonia.",
    "Qual é o alcance do zoom?",
    "Após 1000 duplicações, a área visível fica cerca de 10³⁰¹ vezes mais estreita. Endlessbrot calcula pequenos desvios de uma órbita de referência que se renova ao longo da borda. Assim, o zoom supera a precisão habitual dos números de ponto flutuante."
  ],
  zh: [
    "曼德博集合在线探索器 – 交互式分形无限放大",
    "在浏览器中探索曼德博集合。点击分形边缘引导镜头，聆听图案生成的音乐，用链接分享当前画面和放大倍数。",
    "探索曼德博集合", "使用指南", "关闭",
    "选择下方画面并按 ▶。点击明亮的边缘附近即可改变方向，随后镜头会继续自动导航。按空格键暂停。点击分享即可复制链接，对方打开时会看到相同的暂停画面。",
    "螺旋", "分叉的细丝", "微缩副本的边缘",
    "什么是曼德博集合？",
    "每个像素对应一个复数 c。从零开始，将当前值平方再加上 c，反复进行。如果这个序列始终有界，c 就属于曼德博集合。",
    "当 c = −1 时，数值在 0 和 −1 之间交替。当 c = 1 时，序列为 0、1、2、5、26……一旦到原点的距离超过 2，轨道就一定会逃向无穷远。",
    "颜色和音乐是怎么产生的？",
    "即使是相邻的点，逃逸所需的迭代次数也可能相差很大。这些差异形成了彩色条带。调高音量，就能听到由逃逸时间决定的和弦。切换调色板会改变颜色，和声则保持不变。",
    "能放大多少倍？",
    "连续放大一千次，每次放大两倍，视野宽度将缩小到原来的约 10³⁰¹ 分之一。Endlessbrot 计算相对于参考轨道的微小偏差，并沿着边界移动时更新参考轨道，从而突破普通浮点数的精度限制。"
  ],
  ja: [
    "マンデルブロ集合を探索 – フラクタルの無限ズーム",
    "ブラウザでマンデルブロ集合を拡大。クリックで進路を変え、模様から生まれる音楽を聴きながら、好きな場所を同じ倍率で共有できます。",
    "マンデルブロ集合を旅する", "使い方", "閉じる",
    "下の画像を選び、▶ を押してください。明るい輪郭の近くをクリックすると進路が変わり、その後は自動操縦に戻ります。スペースキーで一時停止できます。共有リンクを開くと同じ画面が停止した状態で表示されます。",
    "らせん", "枝分かれする糸", "小さな複製の縁",
    "マンデルブロ集合とは？",
    "各ピクセルは複素数 c を表します。ゼロから始めて、値を二乗して c を加える操作を繰り返します。この数列がいつまでも有界なら、c は集合に属します。",
    "c = −1 なら 0 と −1 が交互に現れます。c = 1 なら 0、1、2、5、26… と続きます。原点からの距離が一度でも 2 を超えると、無限遠に発散します。",
    "色や音楽の仕組みは？",
    "隣り合う点でも発散が判明するまでの回数は大きく異なります。その差が色の帯を描きます。音量を上げると、同じ脱出時間から生まれた和音が聞こえます。配色を変えても和音は変わりません。",
    "どこまで拡大できる？",
    "倍率を 1,000 回倍にすると、視野の幅は元のおよそ 10³⁰¹ 分の 1 になります。Endlessbrot は基準軌道からの微小なずれを計算し、境界に沿って進むたびに基準を更新します。これにより通常の浮動小数点精度を超えて拡大できます。"
  ],
  hi: [
    "मैंडलब्रॉट समुच्चय – ऑनलाइन फ़्रैक्टल ज़ूम",
    "ब्राउज़र में मैंडलब्रॉट समुच्चय देखें। क्लिक से ज़ूम की दिशा चुनें, आकृतियों से बना संगीत सुनें और उसी दृश्य का लिंक साझा करें।",
    "मैंडलब्रॉट समुच्चय की सैर", "गाइड", "बंद करें",
    "नीचे कोई चित्र चुनें और ▶ दबाएँ। दिशा बदलने के लिए चमकते किनारे के पास क्लिक करें। आगे की राह ऑटोपायलट चुनेगा। स्पेस दबाकर रुकें। साझा किया गया लिंक उसी दृश्य पर रुका हुआ खुलेगा।",
    "सर्पिल", "शाखाओं जैसे तंतु", "छोटी प्रतिकृति का किनारा",
    "मैंडलब्रॉट समुच्चय क्या है?",
    "हर पिक्सेल एक सम्मिश्र संख्या c को दर्शाता है। शून्य से शुरू करें, संख्या का वर्ग करें और उसमें c जोड़ें। मिले हुए मान के साथ यही दोहराएँ। अगर अनुक्रम हमेशा परिबद्ध रहता है, तो c इस समुच्चय में है।",
    "c = −1 पर मान बारी-बारी से 0 और −1 होते हैं। c = 1 पर क्रम है 0, 1, 2, 5, 26… मूल बिंदु से दूरी 2 से ज़्यादा होते ही तय हो जाता है कि अनुक्रम अनंत की ओर जाएगा।",
    "रंग और संगीत कैसे बनते हैं?",
    "पास के दो बिंदुओं को बाहर निकलने में अलग-अलग संख्या में कदम लग सकते हैं। यही अंतर रंगीन पट्टियाँ बनाता है। आवाज़ बढ़ाकर सुनें कि इसी समय से सुरों के समूह कैसे बनते हैं। पैलेट बदलने पर रंग बदलते हैं और सुर वही रहते हैं।",
    "कितना ज़ूम कर सकते हैं?",
    "एक हज़ार बार ज़ूम दोगुना करने पर दृश्य की चौड़ाई लगभग 10³⁰¹ गुना कम हो जाती है। Endlessbrot एक संदर्भ कक्षा से छोटे अंतर गिनता है और सीमा पर आगे बढ़ते हुए संदर्भ को बदलता है। इससे सामान्य फ़्लोटिंग-पॉइंट की सटीकता से आगे भी ज़ूम चलता रहता है।"
  ],
  ar: [
    "مجموعة ماندلبروت – تكبير تفاعلي للفراكتال",
    "استكشف مجموعة ماندلبروت في المتصفح. وجّه التكبير بنقرة واستمع إلى موسيقى الأشكال وشارك رابطًا يفتح المشهد نفسه.",
    "رحلة في مجموعة ماندلبروت", "الدليل", "إغلاق",
    "اختر صورة واضغط على ▶. انقر قرب حافة مضيئة لتوجيه الكاميرا ثم يتولى الطيار الآلي القيادة. يوقف مفتاح المسافة الرحلة مؤقتًا. ينسخ زر المشاركة رابطًا يفتح المشهد نفسه في وضع التوقف.",
    "لولب", "خيوط متفرعة", "حافة نسخة مصغرة",
    "ما مجموعة ماندلبروت؟",
    "تمثل كل نقطة عددًا مركبًا c. ابدأ بالصفر ثم ربّع القيمة وأضف c وكرر العملية. إذا بقيت المتتالية محدودة إلى الأبد فإن c ينتمي إلى المجموعة.",
    "عندما يكون c = −1 تتناوب القيم بين الصفر وسالب واحد. وعندما يكون c = 1 نحصل على 0، 1، 2، 5، 26… ما إن تتجاوز المسافة عن نقطة الأصل 2 حتى يصبح التباعد إلى ما لا نهاية مؤكدًا.",
    "من أين تأتي الألوان والموسيقى؟",
    "قد تحتاج نقطتان متجاورتان إلى عدد مختلف جدًا من الخطوات للإفلات. ترسم هذه الفروق أشرطة الألوان. ارفع الصوت لتسمع كيف تحدد أزمنة الإفلات التآلفات الموسيقية. تتغير الألوان عند تبديل لوحة الألوان ويبقى التناغم كما هو.",
    "إلى أي مدى يمكن التكبير؟",
    "بعد مضاعفة التكبير ألف مرة يصغر عرض المشهد بنحو 10³⁰¹ مرة. يحسب Endlessbrot فروقًا صغيرة عن مدار مرجعي يتجدد مع حركة الكاميرا على طول الحافة. يسمح ذلك بتجاوز حدود دقة الفاصلة العائمة المعتادة."
  ]
};

const scenes=[
  ["spiral","2YHIjjE8jBcQJFAYj"],
  ["branches","2KAOiqhUlBcQJFLKj"],
  ["boundary","2whzjXRYrBcQJFHQv"]
];
function article(code,root) {
  const [, ,heading, ,close,how,spiral,branches,edge,what,definition,example,
    colour,music,depth,precision]=guides[code];
  const cards=scenes.map(([name,id],i)=>{
    const label=[spiral,branches,edge][i];
    return `<a href="?p=${id}"><img width="1200" height="630" loading="lazy"
      src="${root}${name}.jpg" alt="${label}"><span>${label} ↗</span></a>`;
  });
  const links=Object.entries(languages).map(([lang,dict])=>
    `<a lang="${lang}" dir="auto" href="${root}${lang==="en"?"":lang+"/"}">${dict.name}</a>`);
  return `<form method="dialog"><button aria-label="${close}">×</button></form>
    <h1 id="guide-title">${heading}</h1>
    <p>${how}</p><div class="scenes">${cards.join("")}</div>
    <h2>${what}</h2><p>${definition}</p>
    <div class="formula" dir="ltr">z₀ = 0 &nbsp; · &nbsp; zₙ₊₁ = zₙ² + c</div>
    <p>${example}</p><h2>${colour}</h2><p>${music}</p>
    <h2>${depth}</h2><p>${precision}</p><footer>${links.join(" ")}</footer>`;
}

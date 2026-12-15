import {readFileSync, writeFileSync, mkdirSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {createHash} from "node:crypto";

const read = file => readFileSync(new URL("./src/" + file, import.meta.url), "utf8").replace(/\r\n/g,"\n");
const template=read("index.html");
const script=/<script src="([\w.-]+)"><\/script>/g;
const css='<link rel="stylesheet" href="style.css">';
const site=new URL("./docs/", import.meta.url);
const base="https://endlessbrot.watooh.ru/";
const path=code=>code==="en" ? "" : code+"/";
const url=code=>base+path(code);
const write=(file,data)=>writeFileSync(new URL(file,site),data);
mkdirSync(site,{recursive:true});
write(".nojekyll","");

// Use the same article renderer at build time and on in-flight language changes.
const {languages,guides,article}=runInNewContext(
  read("languages.js")+"\n"+read("guide.js")+"\n({languages,guides,article})");
const codes=Object.keys(languages);
const alternates=[...codes,"x-default"].map(lang=>
  `<link rel="alternate" hreflang="${lang}" href="${url(lang==="x-default"?"en":lang)}">`).join("\n");

const files=Array.from(template.matchAll(script),m=>m[1]);
const js=files.map(read).join("\n;\n");
const version=createHash("sha256").update(js).digest("hex").slice(0,12);
write("viewer.js",js);

function metadata(code,root) {
  const [name,description,,,,,alt]=guides[code];
  const title=name+" | Endlessbrot by watooh";
  const image=base+"spiral.jpg";
  const app={
    "@context":"https://schema.org","@type":"WebApplication",
    name:"Endlessbrot",url:url(code),description,inLanguage:code,
    applicationCategory:"EducationalApplication",operatingSystem:"Any",
    browserRequirements:"WebGL 2, JavaScript",isAccessibleForFree:true,
    author:{"@type":"Person",name:"watooh"},image,screenshot:image
  };
  return `<title>${title}</title>
<meta name="description" content="${description}">
<meta name="robots" content="max-image-preview:large">
<link rel="canonical" href="${url(code)}">
${alternates}
<link rel="icon" type="image/png" sizes="32x32" href="${root}icon-32.png">
<link rel="icon" type="image/svg+xml" sizes="any" href="${root}favicon.svg">
<link rel="apple-touch-icon" sizes="180x180" href="${root}icon-180.png">
<meta name="theme-color" content="#100c24">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Endlessbrot">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url(code)}">
<meta property="og:image" content="${image}">
<meta property="og:image:alt" content="${alt}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(app)}</script>`;
}

for (const code of codes) {
  const root=code==="en"?"./":"../";
  const lang=languages[code];
  const guide=`<dialog id="guide" lang="${code}" aria-labelledby="guide-title">${article(code,root)}</dialog>`;
  const page=template.replace('aria-label="Guide"','aria-label="'+guides[code][3]+'"')
    .replace(/<dialog id="guide".*?<\/dialog>/,()=>guide)
    .replace('<html lang="en">',`<html lang="${code}" dir="${code==="ar"?"rtl":"ltr"}">`)
    .replace(/<title>.*<\/title>/,()=>metadata(code,root))
    .replace(css,()=>"<style>\n"+read("style.css")+"\n"+read("web.css")+"\n</style>")
    .replace("<body ",`<body data-root="${root}" ${code==="en"?"":'data-language="'+code+'" '}`)
    .replace("<canvas>",`<canvas aria-label="${lang.canvas}">`)
    .replace("Could not open this frame",lang.invalid)
    .replace("Check that you copied the whole link. You can paste it directly into the app.",lang.help)
    .replaceAll("Start over",lang.random)
    .replace("<span>Share</span>",`<span>${lang.share}</span>`)
    .replace(">EN</span>",`>${code.toUpperCase()}</span>`)
    .replace(/<script src="orbit.js">[\s\S]*?<\/body>/,()=>
      `<script src="${root}viewer.js?v=${version}"></script>\n</body>`);
  mkdirSync(new URL(path(code),site),{recursive:true});
  write(path(code)+"index.html",page);
}
write("sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${codes.map(code=>"  <url><loc>"+url(code)+"</loc></url>").join("\n")}
</urlset>
`);

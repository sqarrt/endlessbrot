"use strict";
const {site,width,height}=require("./links");
module.exports=function page(id,url,image,viewer=site){
  const target=viewer+"?p="+id;
  return `<!doctype html>
<html lang="en" prefix="og: https://ogp.me/ns#"><head>
<meta charset="utf-8">
<title>Endlessbrot by watooh · Mandelbrot zoom</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Endlessbrot">
<meta property="og:title" content="Endlessbrot by watooh">
<meta property="og:description" content="Explore this view of the Mandelbrot set and continue the zoom.">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:secure_url" content="${image}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="${width}">
<meta property="og:image:height" content="${height}">
<meta property="og:image:alt" content="A shared view of the Mandelbrot set">
<link rel="image_src" href="${image}">
<meta name="description" content="Explore this view of the Mandelbrot set and continue the zoom.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Endlessbrot by watooh">
<meta name="twitter:description" content="Explore this view of the Mandelbrot set and continue the zoom.">
<meta name="twitter:image" content="${image}">
<meta name="theme-color" content="#100c24">
</head><body style="background:#100c24;color:#f8bce6;text-align:center;font:18px system-ui">
<a style="color:inherit" href="${target}">Open in Endlessbrot</a>
<script>location.replace("${target}")</script>
</body></html>`;
};

// Both public entry points must describe the same frame, regardless of Host.
module.exports.shared=function shared(id){
  const domain="https://endlessbrot.watooh.ru";
  return module.exports(id,domain+"/"+id,"https://endlessbrot.vercel.app/i/"+id+".jpg",domain+"/index.html");
};

"use strict";
const {site,frameId,cache}=require("../preview/links");
module.exports=(req,res)=>{
  const id=frameId(req);
  if (!id) return res.redirect(302,site);
  const base="https://"+(process.env.VERCEL_PROJECT_PRODUCTION_URL || "endlessbrot.vercel.app");
  const image=base+"/i/"+id+".jpg";
  const target=site+"?p="+id;
  cache(res);
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.end(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<title>Endlessbrot · Mandelbrot zoom</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Endlessbrot">
<meta property="og:title" content="Endlessbrot by sqarrt">
<meta property="og:description" content="Explore this view of the Mandelbrot set and continue the zoom.">
<meta property="og:url" content="${base}/s/${id}">
<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${image}">
<meta name="theme-color" content="#100c24">
<script>location.replace("${target}")</script>
</head><body style="background:#100c24;color:#f8bce6;text-align:center;font:18px system-ui">
<a style="color:inherit" href="${target}">Open in Endlessbrot</a>
</body></html>`);
};

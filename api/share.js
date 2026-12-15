"use strict";
const page=require("../preview/page");
const {site,frameId,cache}=require("../preview/links");
module.exports=(req,res)=>{
  const id=frameId(req);
  if (!id) return res.redirect(302,site);
  const base="https://"+(process.env.VERCEL_PROJECT_PRODUCTION_URL || "endlessbrot.vercel.app");
  const image=base+"/i/"+id+".jpg";
  cache(res);
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.end(page(id,base+"/s/"+id,image));
};

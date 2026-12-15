"use strict";
const page=require("../preview/page");
const {site,frameId,cache}=require("../preview/links");
module.exports=(req,res)=>{
  const id=frameId(req);
  if (!id) return res.redirect(302,site);
  cache(res);
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.end(page.shared(id));
};

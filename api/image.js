"use strict";
const Position=require("../src/position");
const render=require("../preview/render");
const {cache,frameId}=require("../preview/links");
module.exports=async(req,res)=>{
  const id=frameId(req);
  if(!id) return res.status(400).end();
  let frame;
  try { frame=Position.decode("#"+id); }
  catch { return res.status(400).end(); }
  const jpeg=await render(frame);
  cache(res);
  res.setHeader("Content-Type","image/jpeg");
  res.end(jpeg);
};

"use strict";
// Yandex Cloud Functions HTTP entry point. The invocation context supplies
// the public function ID, independent of request headers and query parameters.
const {site,frameId,headers}=require("./preview/links");
const page=require("./preview/page");
const domain="https://endlessbrot.watooh.ru";

exports.handler=async (event,context)=>{
  const method=event.httpMethod || "GET";
  if (!["GET","HEAD"].includes(method))
    return {statusCode:405,headers:{Allow:"GET, HEAD"},body:""};
  const params=event.queryStringParameters || {};
  const path=event.pathParameters || {};
  const custom=path.frame!==undefined || path.image!==undefined;
  const image=custom ? path.image!==undefined : params.i!==undefined;
  const value=custom ? (image ? path.image : path.frame) : (image ? params.i : params.p);
  const raw=custom && image && typeof value==="string" ? value.replace(/\.jpg$/,"") : value;
  const id=frameId({query:{id:raw}});
  const bad={statusCode:400,body:"Invalid frame"};
  if (!id) return image ? bad : {statusCode:302,headers:{Location:site},body:""};
  const type=image ? "image/jpeg" : "text/html; charset=utf-8";
  const result={statusCode:200,headers:{...headers,"Content-Type":type},body:""};
  if (method==="HEAD") return result;
  if (!image) {
    const base="https://functions.yandexcloud.net/"+context.functionName;
    result.body=custom
      ? page(id,domain+"/"+id,domain+"/i/"+id+".jpg",domain+"/")
      : page(id,base+"?p="+id,base+"?i="+id);
    return result;
  }
  const Position=require("./src/position");
  let frame;
  try { frame=Position.decode("#"+id); }
  catch { return bad; }
  const jpeg=await require("./preview/render")(frame);
  return {...result,body:jpeg.toString("base64"),isBase64Encoded:true};
};

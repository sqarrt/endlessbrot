"use strict";
// Yandex Cloud Functions HTTP entry point. The invocation context supplies
// the public function ID, independent of request headers and query parameters.
const {site,frameId,headers}=require("./preview/links");
const page=require("./preview/page");
const domain="https://endlessbrot.watooh.ru";
const previewOrigin="https://endlessbrot.vercel.app";
// The independently deployed Vercel renderer still serves full-size cards.
const previewSize={width:1200,height:630};
let home,refreshAt=0;

// Keep the homepage on GitHub Pages. A gateway route matches the path
// alone, so "/" has to handle both the homepage and legacy ?p= shares.
async function homepage(method){
  const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"public, max-age=60"};
  if(method==="HEAD") return {statusCode:200,headers,body:""};
  if(Date.now()>=refreshAt){
    try {
      const response=await fetch(site,{signal:AbortSignal.timeout(1800)});
      if(!response.ok) throw Error("GitHub Pages "+response.status);
      const html=await response.text();
      if(!html.includes("viewer.js?v=")) throw Error("Missing viewer");
      home=html;
      refreshAt=Date.now()+60000;
    } catch {
      home??=require("node:fs").readFileSync(__dirname+"/docs/index.html","utf8");
      refreshAt=Date.now()+10000;
    }
  }
  return {statusCode:200,headers,body:home};
}

exports.handler=async (event,context)=>{
  const method=event.httpMethod || "GET";
  if (!["GET","HEAD"].includes(method))
    return {statusCode:405,headers:{Allow:"GET, HEAD"},body:""};
  const params=event.queryStringParameters || {};
  const path=event.pathParameters || {};
  const root=event.requestContext?.apiGateway?.operationContext?.route==="home";
  if(root && !frameId({query:{id:params.p}})) return homepage(method);
  const custom=root || path.frame!==undefined || path.image!==undefined;
  const image=custom ? path.image!==undefined : params.i!==undefined;
  const value=root ? params.p : custom ? (image ? path.image : path.frame) : (image ? params.i : params.p);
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
      ? page(id,domain+"/"+id,previewOrigin+"/i/"+id+".jpg",domain+"/index.html",previewSize)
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

import {setTimeout as wait} from "node:timers/promises";
import assert from "node:assert/strict";
import page from "../preview/page.js";

const frame="5QCBXwdRopSgNYMIucQgrrCDV4exRiM6Cd-CLPzK";
const vercel="https://endlessbrot.vercel.app";
// A GitHub runner outside Russia can reach Vercel on the public GeoDNS name.
const yandex="https://d5dj3kbqt8hese7q1rd5.laqt4bj7.apigw.yandexcloud.net";
const revision=process.env.GITHUB_SHA || Date.now();
async function get(url,type) {
  const target=new URL(url);
  target.searchParams.set("check",revision);
  const response=await fetch(target,{redirect:"manual",signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200,url+" returned "+response.status);
  assert.ok(type.test(response.headers.get("content-type")?.split(";")[0] || ""),url);
  return Buffer.from(await response.arrayBuffer());
}
async function check(base){
  const html=(await get(base+"/"+frame,/^text\/html$/)).toString();
  assert.equal(html,page.shared(frame),base+" has stale or incorrect metadata");
  const query=(await get(base+"/?p="+frame,/^text\/html$/)).toString();
  assert.equal(query,html,base+" serves different cards for query and path");
  const jpeg=await get(base+"/i/"+frame+".jpg",/^image\/jpeg$/);
  assert.ok(jpeg.length>1000 && jpeg.readUInt16BE(0)===0xffd8 && jpeg.readUInt16BE(jpeg.length-2)===0xffd9,
    base+" returned an incomplete JPEG");
  console.log(base,jpeg.length,"bytes");
  return jpeg;
}
for(let attempt=1;;attempt++){
  try {
    const image=await check(vercel);
    const viewer=(await get(vercel+"/index.html?p="+frame,/^text\/html$/)).toString();
    const script=viewer.match(/src="\.\/(viewer\.js\?v=[a-f0-9]+)"/)?.[1];
    assert.ok(script,"Missing viewer script on Vercel");
    assert.ok((await get(vercel+"/"+script,/^(application|text)\/javascript$/)).length>10000);
    assert.ok((await get(vercel+"/",/^text\/html$/)).includes(script));
    if(process.argv[2]==="both"){
      assert.ok(image.equals(await check(yandex)),"JPEG bytes differ across providers");
    }
    break;
  } catch(error){
    if(attempt===10) throw error;
    console.warn(error.message.split("\n")[0]);
    await wait(6000);
  }
}

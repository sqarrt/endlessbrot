"use strict";
const width=600,height=315;
const site="https://sqarrt.github.io/endlessbrot/";
function frameId(req) {
  const id=req.query.id;
  return typeof id==="string" && /^(?:5[A-Za-z0-9_-]{39}|(?:[234]|v1\.)[A-Za-z0-9_-]{10,2044})$/.test(id) ? id : null;
}
const headers={
  "Cache-Control":"public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400",
  "X-Robots-Tag":"googlebot: noindex, bingbot: noindex, yandex: noindex"
};
function cache(res) {
  for (const [key,value] of Object.entries(headers)) res.setHeader(key,value);
}
module.exports={width,height,site,frameId,cache,headers};

"use strict";
const site="https://sqarrt.github.io/endlessbrot/";
function frameId(req) {
  const id=req.query.id;
  return typeof id==="string" && /^(?:5[A-Za-z0-9_-]{39}|(?:[234]|v1\.)[A-Za-z0-9_-]{10,2044})$/.test(id) ? id : null;
}
function cache(res) {
  res.setHeader("Cache-Control","public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400");
  res.setHeader("X-Robots-Tag","noindex");
}
module.exports={site,frameId,cache};

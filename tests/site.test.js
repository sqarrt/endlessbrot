const test=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const read=file=>readFileSync(join(__dirname,"../docs",file),"utf8");
const root="https://endlessbrot.watooh.ru/";

test("Every language has a crawlable page, reciprocal alternates and a canonical URL",()=>{
  const sitemap=read("sitemap.xml");
  const urls=Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g),m=>m[1]);
  assert.equal(new Set(urls).size,10);
  const titles=new Set();
  for (const url of urls) {
    assert.ok(url.startsWith(root) && url.endsWith("/"));
    const path=url.slice(root.length);
    const code=path.split("/")[0] || "en";
    const html=read(path+"index.html");
    assert.ok(html.includes('<html lang="'+code+'"'));
    assert.ok(html.includes('<link rel="canonical" href="'+url+'">'));
    assert.equal(html.match(/<h1\b/g).length,1);
    assert.ok(html.includes("zₙ₊₁") && !html.includes("undefined"));
    for (const alternate of urls) {
      const language=alternate.slice(root.length).split("/")[0] || "en";
      assert.ok(html.includes('hreflang="'+language+'" href="'+alternate+'"'));
    }
    assert.ok(html.includes('hreflang="x-default" href="'+root+'"'));
    const schema=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
    assert.equal(schema.author.name,"watooh");
    assert.ok(html.includes("Endlessbrot <small>by watooh</small>"));
    assert.equal(schema.url,url);
    assert.equal(schema.inLanguage,code);
    assert.ok(html.includes('name="description" content="'+schema.description+'"'));
    titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
  }
  assert.equal(titles.size,10);
});

const test=require("node:test");
const assert=require("node:assert/strict");
const sharp=require("sharp");
const share=require("../api/share");
const image=require("../api/image");

async function request(handler,id) {
  const result={headers:{},statusCode:200};
  await handler({query:{id}},{
    setHeader(k,v){result.headers[k]=v;},
    status(n){result.statusCode=n;return this;},
    redirect(n,url){result.statusCode=n;result.url=url;},
    end(data){result.body=data;}
  });
  return result;
}

test("Preview links point to the shared viewer and identify each image",async()=>{
  for(const id of ["2ajHFQ1o7BMQJCfHo","2mAy78NQgJsQJUGnbO_Ik"]) {
    const {body}=await request(share,id);
    assert.ok(body.includes('location.replace("https://endlessbrot.watooh.ru/index.html?p='+id+'")'));
    assert.ok(body.includes('property="og:image:width" content="600"'));
    assert.ok(body.includes('property="og:image:height" content="315"'));
    assert.ok(body.includes('/i/'+id+'.jpg"'));
    assert.ok(body.includes('https://endlessbrot.watooh.ru/'+id+'"'));
  }
  assert.equal((await request(share,'2bad"/input')).statusCode,302);
  assert.equal((await request(image,"2ajHFQ1o7BMQJCfHp")).statusCode,400);
});

test("CPU preview matches the WebGL reference, including palette and orientation",async()=>{
  const result=await request(image,"2YHIjjE8jBcQJFAYj");
  assert.equal(result.headers["Content-Type"],"image/jpeg");
  assert.ok(result.headers["Cache-Control"].includes("s-maxage"));
  const {data,info}=await sharp(result.body).raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height],[600,315]);
  const expected=await sharp("docs/spiral.jpg").resize(600,315).raw().toBuffer();
  const diff=data.reduce((sum,v,i)=>sum+Math.abs(v-expected[i]),0)/data.length;
  assert.ok(diff<9,"mean absolute channel difference "+diff);
});

test("New share codes render previews without route history",async()=>{
  const p=require("../src/position");
  const {zoom}=p.decode("#2ajHFQ1o7BMQJCfHo");
  for(const depth of [9n,104n]) {
    while(zoom.depth<depth)zoom.double();
    const id=p.share(zoom,.25,.25,1).slice(1);
    assert.equal(id[0],'5');
    assert.equal(id.length,40);
    assert.ok((await request(share,id)).body.includes("?p="+id));
    assert.equal((await request(image,id)).headers["Content-Type"],"image/jpeg");
    zoom.tour=null;
  }
});

test("Yandex HTTPS entry point shares the paused frame and serves binary JPEG",async()=>{
  const {handler}=require("../index");
  const context={functionName:"d4etestfunction"};
  const id="5wV8HWz5SgNZhFzilwXolVguiyKbDKnn8hA1K-0v";
  const invoke=(queryStringParameters,httpMethod="GET")=>handler({
    queryStringParameters,httpMethod,headers:{host:"untrusted.example"}
  },context);
  const page=await invoke({p:id});
  assert.equal(page.statusCode,200);
  assert.equal(page.headers["Content-Type"],"text/html; charset=utf-8");
  assert.ok(page.body.includes('location.replace("https://sqarrt.github.io/endlessbrot/?p='+id+'")'));
  assert.ok(page.body.includes('https://functions.yandexcloud.net/d4etestfunction?i='+id));
  assert.ok(!page.body.includes("vercel") && !page.body.includes("untrusted"));
  const image=await invoke({i:id});
  assert.ok(image.isBase64Encoded);
  const meta=await sharp(Buffer.from(image.body,"base64")).metadata();
  assert.deepEqual([meta.format,meta.width,meta.height],["jpeg",600,315]);
  assert.equal((await invoke({i:id},"HEAD")).body,"");
  assert.equal((await invoke({p:id},"POST")).statusCode,405);
  assert.equal((await invoke({i:"invalid"})).statusCode,400);
  assert.equal((await invoke({p:'"><script>'})).statusCode,302);
});

test("Custom links keep the viewer on watooh and load social images from Vercel",async()=>{
  const {handler}=require("../index");
  const frame="5AOYABIQf_tpRWslDxn_7aURayUPGIAAEAACAQAD";
  const page=await handler({pathParameters:{frame},queryStringParameters:{i:"ignore"}},{});
  assert.equal(page.statusCode,200);
  assert.ok(page.body.includes('property="og:title" content="Endlessbrot by watooh"'));
  assert.ok(page.body.includes('property="og:url" content="https://endlessbrot.watooh.ru/'+frame+'"'));
  const url="https://endlessbrot.vercel.app/i/"+frame+".jpg";
  assert.equal(page.body,(await request(share,frame)).body);
  assert.ok(page.body.includes('property="og:image:width" content="600"'));
  assert.ok(page.body.includes('property="og:image:height" content="315"'));
  assert.ok(page.body.includes('rel="image_src" href="'+url+'"'));
  for (const tag of ["og:image","og:image:secure_url","twitter:image"])
    assert.ok(page.body.includes(tag+'" content="'+url+'"'));
  assert.ok(page.body.indexOf("</head>")<page.body.indexOf("<script>"));
  assert.doesNotMatch(page.headers["X-Robots-Tag"] || "",/^noindex/);
  assert.ok(page.body.includes('location.replace("https://endlessbrot.watooh.ru/index.html?p='+frame+'")'));
  const root={requestContext:{apiGateway:{operationContext:{route:"home"}}}};
  const query=await handler({...root,queryStringParameters:{p:frame,i:"ignore"}},{});
  assert.equal(query.body,page.body);
  assert.equal((await handler({...root,httpMethod:"HEAD"},{})).statusCode,200);
  const image=await handler({pathParameters:{image:frame+".jpg"}},{});
  assert.deepEqual(Buffer.from(image.body,"base64"),(await request(require("../api/image"),frame)).body);
  assert.equal((await handler({pathParameters:{image:frame},httpMethod:"HEAD"},{})).statusCode,200);
  assert.equal((await handler({pathParameters:{image:frame+".jpg.jpg"}},{})).statusCode,400);
  assert.equal(image.headers["Content-Type"],"image/jpeg");
  assert.equal(image.isBase64Encoded,true);
  assert.equal((await handler({pathParameters:{frame:"bad"}},{})).statusCode,302);
});

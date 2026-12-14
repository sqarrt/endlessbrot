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

test("Preview links point to the original viewer and identify each image",async()=>{
  for(const id of ["2ajHFQ1o7BMQJCfHo","2mAy78NQgJsQJUGnbO_Ik"]) {
    const {body}=await request(share,id);
    assert.ok(body.includes('location.replace("https://sqarrt.github.io/endlessbrot/?p='+id+'")'));
    assert.ok(body.includes('/i/'+id+'.jpg"'));
    assert.ok(body.includes('/s/'+id+'"'));
  }
  assert.equal((await request(share,'2bad"/input')).statusCode,302);
  assert.equal((await request(image,"2ajHFQ1o7BMQJCfHp")).statusCode,400);
});

test("CPU preview matches the WebGL reference, including palette and orientation",async()=>{
  const result=await request(image,"2YHIjjE8jBcQJFAYj");
  assert.equal(result.headers["Content-Type"],"image/jpeg");
  assert.ok(result.headers["Cache-Control"].includes("s-maxage"));
  const {data,info}=await sharp(result.body).raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height],[1200,630]);
  const expected=await sharp("docs/spiral.jpg").raw().toBuffer();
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

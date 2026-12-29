// Exercise only the local production bundle, on an ephemeral loopback port.
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import app from '../.vercel/output/functions/__server.func/index.mjs';
const routes=['/','/resultats','/emplois','/moyenne','/community','/membership','/membership-admin','/card-admin','/verify-card','/scan-card'];
const server=createServer(async(req,res)=>{
  try {
    const response=await app.fetch(new Request('http://localhost'+req.url));
    res.writeHead(response.status,Object.fromEntries(response.headers.entries()));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {res.writeHead(500);res.end()}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
try{
  for(const path of routes){
    const response=await fetch(origin+path);
    assert.equal(response.status,200,path);
    const page=await response.text();
    assert.equal(page,readFileSync('src/legacy/'+(path==='/'?'app':path.slice(1))+'.html','utf8'),path);
    console.log('OK',path,Buffer.byteLength(page));
  }
  const start=performance.now(),times=[];let total=0;
  await Promise.all(Array.from({length:12},async(_,i)=>{
    for(let n=0;n<20;n++){
      const t=performance.now();const r=await fetch(origin+routes[(i+n)%4]);
      assert.equal(r.status,200);total+=(await r.arrayBuffer()).byteLength;times.push(performance.now()-t);
    }
  }));
  const seconds=(performance.now()-start)/1000;
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({parallel:12,requests:times.length,bytes:total,rps:+(times.length/seconds).toFixed(1),p50:+times[119].toFixed(1),p95:+times[227].toFixed(1),p99:+times[237].toFixed(1)}));
} finally {server.close();server.closeAllConnections()}

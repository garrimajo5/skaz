import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';
const nginx=process.env.SKAZ_NGINX||'nginx';let available=process.platform!=='win32';
if(available)try{execFileSync(nginx,['-v'],{stdio:'ignore'});}catch{available=false;}
function useFixtureUpstream(routes, port){
 return routes.replaceAll(/127\.0\.0\.1:417[37]\b/g, '127.0.0.1:'+port);
}
test('loopback fixture substitutes each upstream once even when the new port shares a prefix',()=>{
 const routes='http://127.0.0.1:4177; http://127.0.0.1:4173; http://127.0.0.1:41739;';
 const expected='http://127.0.0.1:41731; http://127.0.0.1:41731; http://127.0.0.1:41739;';
 assert.equal(useFixtureUpstream(routes,41731),expected);
});
for(const file of ['nginx-auth-check.conf.example','nginx.conf.example'])test(file+' cold static burst runs concurrently without consuming the API budget',{skip:!available},async t=>{
 const root=mkdtempSync(join(tmpdir(),'skaz-static-parallel-')),seen=[];let active=0,peak=0;
 const body='synthetic shared response\n'.repeat(96);
 const backend=http.createServer(async(req,res)=>{
  seen.push(req.headers.authorization);active++;peak=Math.max(peak,active);
  const contentType=req.url.endsWith('.js')?'text/javascript':req.url.endsWith('.css')?'text/css':
   req.url.endsWith('.woff2')?'font/woff2':'application/json';
  await delay(50);
  res.writeHead(200,{'Content-Type':contentType+'; charset=utf-8','Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store'});
  res.end(body);active--;
 });
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>backend.close(r)));
 const probe=http.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
 writeFileSync(join(root,'passwords'),'synthetic:{SHA}'+createHash('sha1').update('test-only').digest('base64')+'\n');
 const template=readFileSync(new URL('../deploy/'+file,import.meta.url),'utf8');
 const staticBlock=template.slice(template.indexOf('    location ~'),template.lastIndexOf('    location / {'));
 assert.match(staticBlock,/zone=skaz_static burst=160 nodelay;/);
 const ordinary=template.slice(template.lastIndexOf('    location / {'),template.lastIndexOf('}'));
 const routes=useFixtureUpstream(staticBlock+ordinary,backend.address().port);
 const config=`pid ${root}/nginx.pid; error_log ${root}/error.log; events {} http { access_log off; client_body_temp_path ${root}/body; proxy_temp_path ${root}/proxy; limit_req_zone $binary_remote_addr zone=skaz_requests:10m rate=10r/s; limit_req_zone $binary_remote_addr zone=skaz_static:10m rate=100r/s; server { listen 127.0.0.1:${port}; auth_basic "fixture"; auth_basic_user_file ${root}/passwords; ${routes} } }`;
 writeFileSync(join(root,'nginx.conf'),config);execFileSync(nginx,['-t','-p',root,'-c',join(root,'nginx.conf')],{stdio:'pipe'});
 const child=spawn(nginx,['-p',root,'-c',join(root,'nginx.conf'),'-g','daemon off; master_process off;'],{stdio:'ignore'});
 t.after(async()=>{if(child.exitCode===null){const p=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await p;}});
 function request(path,auth=true){return new Promise((resolve,reject)=>{const req=http.get({host:'127.0.0.1',port,path,headers:auth?{Authorization:'Basic '+Buffer.from('synthetic:test-only').toString('base64')}:{},agent:false},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.setTimeout(12000,()=>req.destroy(Error('bounded proxy timeout')));});}
 let ready=false;for(let i=0;i<50;i++){try{await request('/api/ready');ready=true;break;}catch{await delay(20);}}assert.ok(ready);
 assert.equal(await request('/app.js',false),401);
 if(file==='nginx.conf.example'){
  function readRepresentation(path,encoding){
   return new Promise((resolve,reject)=>{
    const headers={Authorization:'Basic '+Buffer.from('synthetic:test-only').toString('base64'),'Accept-Encoding':encoding};
    const req=http.get({host:'127.0.0.1',port,path,headers,agent:false},res=>{
     const chunks=[];
     res.on('data',chunk=>chunks.push(chunk));
     res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
     res.on('error',reject);
    });
    req.on('error',reject);
    req.setTimeout(12000,()=>req.destroy(Error('bounded proxy timeout')));
   });
  }
  for(const path of ['/app.js','/quick.css']){
   const compressed=await readRepresentation(path,'gzip');
   const plain=await readRepresentation(path,'identity');
   assert.equal(compressed.status,200);
   assert.equal(plain.status,200);
   assert.equal(compressed.headers['content-encoding'],'gzip');
   assert.equal(plain.headers['content-encoding'],undefined);
   assert.match(compressed.headers.vary,/Accept-Encoding/i);
   assert.match(plain.headers.vary,/Accept-Encoding/i);
   assert.equal(compressed.headers['cache-control'],'no-store');
   assert.equal(plain.bytes.toString(),body);
   assert.deepEqual(gunzipSync(compressed.bytes),plain.bytes);
   assert.ok(compressed.bytes.length<plain.bytes.length);
  }
  for(const path of ['/fonts/sample.woff2','/api/workspace']){
   const response=await readRepresentation(path,'gzip');
   assert.equal(response.status,200);
   assert.equal(response.headers['content-encoding'],undefined);
   assert.equal(response.bytes.toString(),body);
  }
 }
 const start=Date.now(),statuses=await Promise.all(Array.from({length:45},(_,i)=>request('/module-'+i+'.js')));
 assert.ok(statuses.every(s=>s===200));assert.ok(peak>=8,'static requests overlap at upstream instead of a 100ms queue');console.log(file+': 45 static files in '+(Date.now()-start)+'ms; peak '+peak);assert.equal(await request('/api/workspace'),200,'static burst did not exhaust API budget');
 assert.ok(seen.every(value=>value===undefined),'outer credentials never reach backend');
 const api=await Promise.all(Array.from({length:45},()=>request('/api/workspace')));assert.ok(api.includes(503),'API still rejects excess burst');
});

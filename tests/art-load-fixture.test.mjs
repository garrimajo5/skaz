import test from 'node:test';import assert from 'node:assert/strict';
import {get} from 'node:http';
import {gunzipSync} from 'node:zlib';
import {createArtLoadFixture} from '../scripts/art-load-fixture.mjs';

test('disposable load fixture counts actual UTF-8 and PNG bytes, excludes metrics and HEAD bodies',async t=>{
 const {server,snapshot}=createArtLoadFixture();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const base='http://127.0.0.1:'+server.address().port;let total=0;
 const read=async path=>{const response=await fetch(base+path);assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer());total+=bytes.length;return bytes;};
 await read('/');const workspace=JSON.parse(await read('/api/workspace'));assert.ok(workspace.state);
 const compressed=await new Promise((resolve,reject)=>{
  get(base+'/api/art',{headers:{'accept-encoding':'gzip'}},response=>{
   const chunks=[];
   response.on('data',chunk=>chunks.push(chunk));
   response.on('error',reject);
   response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,bytes:Buffer.concat(chunks)}));
  }).on('error',reject);
 });
 assert.equal(compressed.status,200);
 assert.equal(compressed.headers['content-encoding'],'gzip');
 total+=compressed.bytes.length;
 const index=JSON.parse(gunzipSync(compressed.bytes));
 const url=index.entries.find(e=>e.id==='srd51:2014:spell:fireball').files.thumbnail.url;
 const png=await read(url);assert.equal(snapshot().bodyBytes,total);assert.equal(snapshot().requests,4);assert.equal(snapshot().groups.art.bodyBytes,png.length);
 const head=await fetch(base+url,{method:'HEAD'});assert.equal((await head.arrayBuffer()).byteLength,0);
 assert.equal(snapshot().bodyBytes,total);assert.equal(snapshot().requests,5);
 const before=snapshot();await fetch(base+'/qa-metrics');assert.deepEqual(snapshot(),before);
 const changed=snapshot();changed.groups.art.bodyBytes=0;assert.equal(snapshot().groups.art.bodyBytes,png.length);
});

test('static compression counts the transmitted body and leaves API responses unchanged',async t=>{
 const {server,snapshot}=createArtLoadFixture({staticGzip:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const base='http://127.0.0.1:'+server.address().port;
 const request=(path,encoding)=>new Promise((resolve,reject)=>{
  get(base+path,{headers:{'accept-encoding':encoding}},response=>{
   const chunks=[];
   response.on('data',chunk=>chunks.push(chunk));
   response.on('error',reject);
   response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,body:Buffer.concat(chunks)}));
  }).on('error',reject);
 });
 const packed=await request('/catalog.js','gzip'),plain=await request('/catalog.js','identity');
 assert.equal(packed.status,200);
 assert.equal(plain.status,200);
 assert.equal(packed.headers['content-encoding'],'gzip');
 assert.equal(plain.headers['content-encoding'],undefined);
 assert.equal(packed.headers.vary,'Accept-Encoding');
 assert.equal(plain.headers.vary,'Accept-Encoding');
 assert.deepEqual(gunzipSync(packed.body),plain.body);
 assert.ok(packed.body.length<plain.body.length);
 const workspace=await request('/api/workspace','gzip');
 assert.equal(workspace.status,200);
 assert.equal(workspace.headers['content-encoding'],undefined);
 assert.equal(snapshot().groups.shell.bodyBytes,packed.body.length+plain.body.length);
 assert.equal(snapshot().groups.api.bodyBytes,workspace.body.length);
});

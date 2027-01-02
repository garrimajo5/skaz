import {readFile,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {parseMulticlassTransfer} from '../server/multiclass-transfer.mjs';
import {classList} from '../server/class-progression.mjs';
import {deploymentOrigin} from './verify-deployment.mjs';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';

export async function verifyReviewedCatalogDelivery(bundle,readJson){
 const entries=validateCatalog(bundle);
 if(!entries.every(isReviewedCatalogEntry))throw new Error('Проверка применима к утверждённому каталогу');
 let links=0;
 for(const entry of entries){
  const detail=await readJson('/api/catalog/entry?'+new URLSearchParams({id:entry.id}));
  if(!isDeepStrictEqual(detail?.entry,entry))throw new Error('Карточка не совпадает с проверенным пакетом');
  const related=new Set(Array.isArray(detail.related)?detail.related.map(link=>link?.id):[]);
  if(!entry.links.every(id=>related.has(id)))throw new Error('Не найдены проверенные переходы');
  links+=entry.links.length;
  for(const name of Object.values(entry.name)){
   const filters={q:name,kind:entry.kind};
   if(entry.mechanic?.category)filters.mechanicCategory=entry.mechanic.category;
   const found=await readJson('/api/catalog?'+new URLSearchParams(filters));
   if(!Array.isArray(found?.entries)||!found.entries.some(card=>card?.id===entry.id))throw new Error('Карточка отсутствует в поиске');
  }
 }
 return {entries:entries.length,links};
}

// Only login/logout mutate session metadata. Never writes game data or prints
// a response body, identity, cookie or credential. Redirects are never followed.
function verifyClassTransfer(bundle,profile){
 let graph;
 try{({graph}=parseMulticlassTransfer(bundle));}
 catch{throw new Error('Не подтверждён перенос истории мультикласса');}
 const rows=profile.classes;
 if(!Array.isArray(rows)||!rows.length||rows.length!==graph.classes.length||
  !graph.classes.every(saved=>rows.some(row=>row.key===saved.key&&row.classId===saved.classId&&
   row.level===saved.level&&row.confirmed===saved.confirmed))||
  (graph.firstClassKey??null)!==(profile.firstClassKey??null))
  throw new Error('Не совпадает состав классов при переносе');
 return graph;
}

export function deploymentMode(flag){
 if(flag===undefined)return {classAdvancement:false,multiclass:false};
 if(flag==='--advancement')return {classAdvancement:true,multiclass:false};
 if(flag==='--multiclass')return {classAdvancement:true,multiclass:true};
 throw new Error('Неизвестный режим проверки повышения');
}

export async function verifyIndividualDeployment({origin,outerLogin,account,minimumCatalogCount=1,classAdvancement=false,multiclass=false,reviewedCatalog,fetchImpl=fetch}){
 origin=deploymentOrigin(origin);
 if(!outerLogin||typeof outerLogin.username!=='string'||!outerLogin.username||/[:\r\n]/.test(outerLogin.username)||typeof outerLogin.password!=='string'||!outerLogin.password||/[\r\n]/.test(outerLogin.password)||!account||typeof account.login!=='string'||!account.login||typeof account.password!=='string'||!account.password)throw new Error('Нужны оба набора данных входа');
 if(!Number.isSafeInteger(minimumCatalogCount)||minimumCatalogCount<1)throw new Error('Неверный минимум каталога');
 if(typeof classAdvancement!=='boolean')throw new Error('Нужен явный режим повышения');
 if(typeof multiclass!=='boolean'||(multiclass&&!classAdvancement))throw new Error('Нужен явный режим мультикласса с повышением');
 const exportVersion=multiclass?17:classAdvancement?13:12,exportRoute='/api/export/active-v'+exportVersion;
 const basic='Basic '+Buffer.from(outerLogin.username+':'+outerLogin.password).toString('base64');let cookie,identity;
 async function request(route,{outer=true,personal=false,method='GET',body,originHeader}={}){
  try{return await fetchImpl(origin+route,{method,redirect:'manual',signal:AbortSignal.timeout(15000),headers:{...(outer?{Authorization:basic}:{}),...(personal?{Cookie:cookie,...(identity?{'X-Skaz-Identity':identity}:{})}:{}),...(originHeader?{Origin:originHeader}:{}),...(body?{'Content-Type':'application/json','X-Skaz-Client':'local-v1'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
  catch{throw new Error('Нет проверенного HTTPS-соединения или сервер не ответил');}
 }
 async function status(route,options,expected){const r=await request(route,options);await r.body?.cancel();if(r.status!==expected)throw new Error('Не подтверждена защита или готовность сервера');}
 async function json(route,options){const r=await request(route,options);if(r.status!==200){await r.body?.cancel();throw new Error('Личный API не подтвердил готовность');}try{return await r.json();}catch{throw new Error('Некорректный ответ личного API');}}
 const structuredRoute='/api/export/game-multiclass';
 for(const route of ['/','/api/workspace',exportRoute,...(multiclass?[structuredRoute]:[])])await status(route,{outer:false},401);
 await status('/api/workspace',{},401);
 const form=await request('/');if(form.status!==200||!(await form.text()).includes('login-form'))throw new Error('Нет индивидуальной формы входа');
 const signed=await request('/api/auth/login',{method:'POST',originHeader:origin,body:{login:account.login,password:account.password}});
 if(signed.status!==200){await signed.body?.cancel();throw new Error('Индивидуальный вход не подтверждён');}
 const header=signed.headers.get('set-cookie')??'';
 // Keep a syntactically valid token for cleanup even when its flags are wrong.
 if(/^__Host-skaz-session=[a-f0-9]{64}(;|$)/.test(header))cookie=header.split(';')[0];
 try{
  if(!cookie||!/;\s*Secure(?:;|$)/i.test(header)||!/;\s*HttpOnly(?:;|$)/i.test(header)||!/;\s*SameSite=Strict(?:;|$)/i.test(header)||!/;\s*Path=\/(?:;|$)/i.test(header)||/;\s*Domain=/i.test(header))throw new Error('Не подтверждена защита cookie');
  let result;try{result=await signed.json();}catch{throw new Error('Некорректное подтверждение входа');}if(result.signedIn!==true||Object.hasOwn(result,'token'))throw new Error('Неверное подтверждение входа');
  const page=await request('/',{personal:true});const html=await page.text();identity=html.match(/<body\b[^>]*\bdata-user-id="([a-zA-Z0-9-]{8,80})"/)?.[1];if(page.status!==200||!identity)throw new Error('Сервер не подтвердил личность');
  const health=await json('/api/health',{personal:true});if(health.status!=='ok'||health.mode!=='individual'||health.storage!=='sqlite')throw new Error('Неверный режим сервера');
  const game=await json('/api/workspace',{personal:true});
  // Select the transfer by the stored profile. Never retry a rejected export with a lower version.
  const structured=multiclass&&game.multiclassProfile!=null;
  const bundle=await json(structured?structuredRoute:exportRoute,{personal:true});
  const graph=structured?verifyClassTransfer(bundle,game.multiclassProfile):null;
  const file=structured?bundle.game:bundle;
  if(structured?![16,17].includes(file.schemaVersion):file.schemaVersion!==exportVersion)
   throw new Error('Не подтверждена сохранность экспорта');
  if(multiclass){
   const biography=game.characterBiography;
   if(!biography||typeof biography!=='object'||Array.isArray(biography)||
    (file.schemaVersion===17?!isDeepStrictEqual(file.characterBiography,biography):Object.keys(biography).length>0))
    throw new Error('Не подтверждён перенос текстовых блоков героя');
  }
  if(game.permissions?.mode!=='individual'||file.source?.revision!==game.revision||!isDeepStrictEqual(file.state,game.state)||!isDeepStrictEqual(file.source?.context,game.context))throw new Error('Не подтверждена сохранность экспорта');
  if(classAdvancement){
   if(!html.includes('data-class-advancement="enabled"')||!Object.hasOwn(game,'advancement')||!Object.hasOwn(file,'advancement')||!isDeepStrictEqual(game.advancement,graph?.legacyLedger??file.advancement))throw new Error('Не подтверждён перенос происхождения повышения');
   const classes=await json('/api/class-advancement/classes',{personal:true});
   if(!Array.isArray(classes.classes)||classes.classes.length!==12||classes.classId!==(game.advancement?.classId??null))throw new Error('Не подтверждён доступ к повышению');
   if(multiclass){
    const profile=classes.multiclass;
    const rows=game.multiclassProfile?.classes??[];
    if(profile?.firstClassKey!==(game.multiclassProfile?.firstClassKey??null)||
     !Array.isArray(profile?.rows)||profile.rows.length!==rows.length||
     !rows.every(row=>profile.rows.some(c=>c.key===row.key&&isDeepStrictEqual(row,c))))
     throw new Error('Не совпадают уровни для мультикласса');
    const base=classList().map(c=>c.slug);
    const matches=(list,expected)=>Array.isArray(list)&&list.length===expected.length&&
     expected.every(slug=>list.some(c=>c?.slug===slug));
    if(!matches(classes.classes,base)||!matches(profile?.classes,[...base,'artificer'])||
     !Number.isSafeInteger(game.revision)||!game.context?.characterId||profile.characterId!==game.context.characterId||profile.revision!==game.revision)
     throw new Error('Не подтверждены классы и версия героя для мультикласса');
   }
  }
  const coverage=await json('/api/catalog/coverage',{personal:true});if(!Number.isSafeInteger(coverage.total)||coverage.total<minimumCatalogCount)throw new Error('Недостаточный охват личного каталога');
  const reviewed=reviewedCatalog===undefined?undefined:await verifyReviewedCatalogDelivery(reviewedCatalog,route=>json(route,{personal:true}));
  await status('/api/health',{personal:true,originHeader:'https://skaz-check.invalid'},403);
  return {catalogTotal:coverage.total,...(reviewed?{reviewed}:{}),checks:['HTTPS и общий вход защищают страницы и API','Общего пароля недостаточно для личного листа','Индивидуальный вход и защищённая cookie подтверждены',`Личный режим, экспорт v${file.schemaVersion} и каталог проверены`,'Чужой Origin отклонён','Проверочный сеанс отозван после проверки']};
 }finally{
  if(cookie){
   // Without a pinned identity, first obtain it only from authenticated HTML.
   if(!identity){const r=await request('/',{personal:true});identity=(await r.text()).match(/<body\b[^>]*\bdata-user-id="([a-zA-Z0-9-]{8,80})"/)?.[1];}
   const out=await request('/api/auth/logout',{personal:true,method:'POST',originHeader:origin,body:{}});await out.body?.cancel();if(out.status!==200)throw new Error('Не удалось подтвердить отзыв проверочного сеанса');
   await status('/api/workspace',{personal:true},401);
  }
 }
}

if(process.argv[1]&&await realpath(process.argv[1]).catch(()=>null)===fileURLToPath(import.meta.url)){
 try{
  if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw new Error('Проверка TLS отключена');
  const [origin,file,minimum='1',flag,...extra]=process.argv.slice(2);if(!file||extra.length)throw new Error('Нужны HTTPS origin и приватный JSON доступа');
  const mode=deploymentMode(flag);
  let credentials;try{credentials=JSON.parse(await readFile(file,'utf8'));}catch{throw new Error('Не удалось прочитать приватный JSON доступа');}
  const result=await verifyIndividualDeployment({origin,outerLogin:credentials.outerLogin,account:credentials.account,minimumCatalogCount:Number(minimum),...mode});
  result.checks.forEach(check=>console.log('OK: '+check));console.log('Личный каталог: '+result.catalogTotal);
 }catch(error){console.error(error.message);process.exitCode=1;}
}

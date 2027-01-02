import {withWhelmClarification} from './catalog.mjs';
import {catalogWithMaterialReferences} from './spell-material-references.mjs';
import {catalogWithSpellSourceLinks,spellSourceLinkSources} from './spell-source-links.mjs';
import {classSaveBenefits} from './class-save-benefits.mjs';
import {classCheckBenefits} from './class-check-benefits.mjs';
import {advancementClasses,advancementView} from './class-advancement-view.mjs';
import {AdvancementSpellChoiceError,buildAdvancementChange} from './class-advancement.mjs';
import {AdvancementHitRollError} from './class-progression.mjs';
import {displayClassRows} from './multiclass-preview.mjs';
import {parseMulticlassPreviewQuery} from './multiclass-preview-request.mjs';
import {multiclassEntryRequirements} from './multiclass-entry.mjs';
import {parseMulticlassCastQuery} from './multiclass-casting.mjs';
import {parseMulticlassArmorQuery} from './multiclass-armor-class.mjs';
import {parseMulticlassRestQuery} from './multiclass-rest.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './state.mjs';
import { cookieToken, sessionCookie, clearSessionCookie } from './authentication.mjs';
import { createArtLibraryAsync } from './art-library.mjs';
import { createArtIndexRepresentations } from './art-index-http.mjs';
import {personalArtHttp} from './personal-art-http.mjs';
import {gameArtPackageMaxBytes} from './game-art-package.mjs';
import {multiclassTransferApp,multiclassTransferMaxBytes} from './multiclass-transfer.mjs';
import { campaignMemoryApp, campaignMemoryMaxBytes } from './campaign-memory-transfer.mjs';

const clientRoot = fileURLToPath(new URL('../client/', import.meta.url));
const files = new Set(['browser-compat.js', 'profile-rules.js', 'conditions.js', 'coin-wallet.js', 'icons.js', 'class-advancement-transport.js','catalog-search.js','class-advancement.js','multiclass-advancement.js','class-advancement-shell.js','campaign-people-model.js','campaign-people.js','campaign-people.css','art-cache.js', 'art.js', 'fonts.css',"fonts/inter-400-800-cyrillic.woff2","fonts/inter-400-800-latin.woff2","fonts/pt-serif-400-cyrillic.woff2","fonts/pt-serif-400-latin.woff2","fonts/pt-serif-700-cyrillic.woff2","fonts/pt-serif-700-latin.woff2",'health.js', 'item-charges.js', 'casting.js', 'spell-facts.js', 'personal-note.js', 'resource-queue.js', 'index.html', 'login.html', 'waiting.html', 'login.js', 'login.css', 'personal-art-session.js', 'private-exit.js', 'game-art-transfer.js', 'game-art-transfer-panel.js', 'game-art-transfer-shell.js', 'personal-art-command.js', 'personal-art-transport.js', 'personal-art-preview.js', 'personal-art-history.js', 'personal-art-editor.js', 'personal-art-cards.js', 'personal-art-view.js', 'account.js', 'members.js', 'character-sheet.js', 'character-biography.js', 'style.css', 'quick.css', 'play-layout.css', 'app.js', 'play-presentation.js', 'play.js', 'ui.js', 'storage.js', 'catalog.js', 'catalog.css', 'local.css', 'map.js', 'quests.js', 'events.js', 'archive.js', 'catalog-import.js', 'spellbook.js']);
const contentTypes = { '.woff2': 'font/woff2', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const MAX_BODY = 512 * 1024;
const multiclassCommands=new Map([
  ['/api/class-advancement/multiclass-link','linkMulticlass'],
  ['/api/class-advancement/multiclass-confirm','confirmMulticlass'],
  ['/api/class-advancement/multiclass-slot-binding','bindMulticlassSlot'],
  ['/api/class-advancement/multiclass-spell-source','saveMulticlassSpellSource'],
  ['/api/class-advancement/multiclass-raise','raiseMulticlass'],
  ['/api/class-advancement/multiclass-enter','enterMulticlass'],
]);
const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
function json(response, status, value, extra = {}) {
  response.writeHead(status, { ...jsonHeaders, ...extra });
  response.end(JSON.stringify(value));
}
async function body(request, limit = MAX_BODY) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') throw new AppError(415, 'Ожидается JSON');
  if (Number(request.headers['content-length']) > limit) { request.resume(); throw new AppError(413, 'Слишком большой запрос.'); }
  let length = 0;
  const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw new AppError(413, 'Слишком большой запрос.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError(400, 'Не удалось прочитать JSON'); }
}
export function createApp(store, { publicOrigin, authenticate, individualWrites = false, sessions, artLibrary, personalArt, classAdvancement=false, profileEditors=true } = {}) {
  if(typeof profileEditors!=='boolean')throw new Error('profileEditors must be boolean');
  if(typeof classAdvancement!=='boolean'||classAdvancement&&!Object.hasOwn(store.read(),'advancement'))throw new Error('Повышение требует совместимого явно включённого хранилища');
  // A trusted fixture can inject a library; requests cannot select a manifest,
  // directory, or pilot status. Production always uses the accepted registry.
  let artPromise;
  const art = () => artPromise ??= artLibrary ? Promise.resolve(artLibrary) : readFile(new URL('../catalog/art-manifest.json',import.meta.url),'utf8').then(text=>createArtLibraryAsync(JSON.parse(text),{base:fileURLToPath(new URL('../',import.meta.url))}));
  const artIndex = createArtIndexRepresentations(art, { stable: artLibrary === undefined });
  if (sessions !== undefined) {
    if (!publicOrigin || authenticate !== undefined || !sessions || ['login','authenticate','check','logout'].some(key=>typeof sessions[key]!=='function')) throw new Error('Сессии требуют HTTPS origin и отдельный доверенный провайдер');
    authenticate=request=>sessions.authenticate(cookieToken(request.headers.cookie));
  }
  if (authenticate !== undefined && typeof authenticate !== 'function') throw new Error('authenticate должен быть доверенной серверной функцией');
  if(personalArt!==undefined&&(!sessions||typeof personalArt!=='function'))throw new Error('Личные изображения требуют доверенных cookie-сеансов');
  if (typeof individualWrites !== 'boolean' || (individualWrites && !authenticate)) throw new Error('Индивидуальная запись требует доверенной авторизации и логического флага');
  // TLS and authentication terminate at a loopback reverse proxy. Never trust forwarded headers.
  if (publicOrigin !== undefined) {
    let parsed;
    try { parsed = new URL(publicOrigin); } catch { throw new Error('SKAZ_PUBLIC_ORIGIN должен быть HTTPS origin'); }
    if (parsed.protocol !== 'https:' || parsed.origin !== publicOrigin || parsed.username || parsed.password) throw new Error('SKAZ_PUBLIC_ORIGIN должен быть HTTPS origin без пути');
  }
  return http.createServer(async (request, response) => {
    try {
      response.setHeader('X-Skaz-Mode', publicOrigin ? 'private-server' : 'local');
      const host = request.headers.host;
      const port = request.socket.localPort;
      if (![ `localhost:${port}`, `127.0.0.1:${port}` ].includes(host)) throw new AppError(403, 'Доступ только с локального адреса');
      if (request.headers.origin && request.headers.origin !== `http://${host}` && request.headers.origin !== publicOrigin) throw new AppError(403, 'Запрос с другого сайта запрещён');
      const url = new URL(request.url, `http://${host}`);
      const {pathname}=url;
      if(pathname.startsWith('/art/common/')) {
        if(authenticate){
          const identity=await authenticate(request);
          if(typeof identity!=='string'||!identity)throw new AppError(401,'Нужен индивидуальный вход');
          store.access.user(identity);
        }
        if(!['GET','HEAD'].includes(request.method))return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET, HEAD'});
        const image=(await art()).read(pathname);
        if(!image)return json(response,404,{error:'Изображение не найдено'});
        // Revalidation happens behind authentication, even for conditional GET.
        // Browser offline storage will be explicit and limited to common art.
        const headers={'Content-Type':image.type,'Cache-Control':'private, max-age=0, must-revalidate','X-Content-Type-Options':'nosniff','ETag':image.etag,'Vary':'Cookie'};
        if(request.headers['if-none-match']===image.etag){response.writeHead(304,headers);return response.end();}
        response.writeHead(200,{...headers,'Content-Length':image.bytes.length});
        return response.end(request.method==='HEAD'?undefined:image.bytes);
      }
      if (pathname.startsWith('/api/')) {
        if (sessions && !['GET','HEAD'].includes(request.method)) {
          if(request.headers.origin!==publicOrigin || request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Нужен запрос из приложения');
        }
        if (sessions && request.method==='POST' && ['/api/auth/login','/api/auth/logout'].includes(pathname)) {
          const input=await body(request,8192);
          if(!input||typeof input!=='object'||Array.isArray(input))throw new AppError(422,'Неверные поля входа');
          if(pathname==='/api/auth/logout') {
            if(Object.keys(input).length)throw new AppError(422,'Выход не принимает параметры');
            const current=sessions.authenticate(cookieToken(request.headers.cookie));
            if(current && request.headers['x-skaz-identity']!==current)throw new AppError(401,'В этой вкладке изменился пользователь');
            sessions.logout(cookieToken(request.headers.cookie));
            return json(response,200,{signedOut:true},{'Set-Cookie':clearSessionCookie()});
          }
          if(Object.keys(input).length!==2 || !Object.hasOwn(input,'login') || !Object.hasOwn(input,'password'))throw new AppError(422,'Неверные поля входа');
          const session=await sessions.login(input.login,input.password);
          sessions.logout(cookieToken(request.headers.cookie));
          return json(response,200,{signedIn:true,expiresAt:session.expiresAt},{'Set-Cookie':sessionCookie(session.token)});
        }
        const viewId = request.headers['x-skaz-view'];
        let view,personal;
        if (authenticate) {
          const userId = await authenticate(request);
          if (typeof userId !== 'string' || !userId) throw new AppError(401, 'Нужен индивидуальный вход');
          if(sessions && request.headers['x-skaz-identity']!==userId)throw new AppError(401,'В этой вкладке изменился пользователь');
          // Identity bootstrap must work before a user has a hero. It never
          // falls back to the shared workspace or accepts a client-supplied ID.
          if (pathname === '/api/me' && request.method === 'GET') return json(response,200,{user:store.access.user(userId),individualWrites});
          const guard=sessions?()=>{if(sessions.check(cookieToken(request.headers.cookie))!==userId)throw new AppError(401,'Нужен индивидуальный вход');}:undefined;
          view = store.forUser(userId, viewId ?? 'primary-view', {write:individualWrites,guard,personalArt:!!personalArt&&['/api/export/game-with-art','/api/import/game-with-art'].includes(pathname)});
          if(personalArt&&pathname.startsWith('/api/personal-art/'))personal=personalArt(userId,{write:individualWrites,guard});
        } else view = viewId === undefined ? store : store.forView(viewId);
        if(pathname.startsWith('/api/class-advancement')||pathname==='/api/export/active-v13'){
          if(!classAdvancement)return json(response,404,{error:'Повышение уровня не включено'});
          if(pathname==='/api/export/active-v13'&&request.method==='GET')return json(response,200,view.exportActive(13),{'Content-Disposition':'attachment; filename="skaz-active-v13.json"'});
          if(pathname==='/api/class-advancement/classes'&&request.method==='GET'){
            const current=view.read(),base=advancementClasses(current);
            if(!sessions||!individualWrites||typeof view.raiseMulticlass!=='function')return json(response,200,base);
            const profile=current.multiclassProfile,recordedClasses=profile?.classes??[];
            const rows=displayClassRows(profile,current.characterSheet?.className);
            const classes=[...base.classes,{slug:'artificer',name:{ru:'Изобретатель'}}];
            const entryRequirements=multiclassEntryRequirements(recordedClasses,base.level,current.characterStats?.abilities,classes.map(row=>row.slug));
            return json(response,200,{...base,multiclass:{
              revision:current.revision,characterId:current.context.characterId,
              rows,firstClassKey:profile?.firstClassKey??null,
              ...(profile?.requiresLevelReview?{requiresLevelReview:true}:{}),
              canRaise:!current.advancement||Boolean(profile?.entryTraining?.length),
              classLabel:current.characterSheet?.className??'',hp:current.state.hp,maxHp:current.state.maxHp,
              classes,entryRequirements,
            }});
          }
          if(pathname==='/api/class-advancement/multiclass-plan'){
            if(!sessions||typeof view.multiclassPlan!=='function')return json(response,404,{error:'Мультиклассовый план недоступен'});
            if(request.method!=='GET')return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET'});
            const selection=parseMulticlassPreviewQuery(url.searchParams);
            const plan=view.multiclassPlan({...selection,
              expandedArchetypeCatalog:request.headers['x-skaz-class-spell-catalog']==='wizard-2014',
              expandedWizardBookCatalog:request.headers['x-skaz-wizard-book-catalog']==='wizard-2014',
              expandedBaseClassCatalog:request.headers['x-skaz-base-class-catalog']==='class-2014',
            });
            if(plan?.characterId!==selection.characterId||plan.revision!==selection.expectedRevision){
              throw new AppError(409,'Герой или ревизия изменились');
            }
            return json(response,200,{...plan,version:1,selection:selection.selection,
              ...(selection.abilityIncreases?{abilityIncreases:selection.abilityIncreases}:{}),
              ...(selection.hpRoll!==undefined?{hpRoll:selection.hpRoll}:{})});
          }
          if(pathname==='/api/class-advancement/multiclass-armor-class'){
            if(!sessions||typeof view.multiclassArmorPlan!=='function')return json(response,404,{error:'Расчёт КД мультикласса недоступен'});
            if(request.method!=='GET')return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET'});
            return json(response,200,view.multiclassArmorPlan(parseMulticlassArmorQuery(url.searchParams)));
          }
          const operation=multiclassCommands.get(pathname);
          if(operation) {
            if(!sessions||typeof view[operation]!=='function')return json(response,404,{error:'Запись мультиклассов недоступна'});
            if(request.method!=='POST')return json(response,405,{error:'Метод не поддерживается'},{Allow:'POST'});
            if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
            const result=view[operation](await body(request,4096));
            return json(response,200,{...result,permissions:view.permissions()});
          }
          if(pathname==='/api/class-advancement/plan'&&request.method==='GET'){
            const params=new URL(request.url,`http://${host}`).searchParams;
            if([...params.keys()].length!==1||!params.has('classId'))throw new AppError(422,'Нужен один класс');
            return json(response,200,advancementView(view.read(),params.get('classId'),id=>view.catalog.lookup(new URLSearchParams({id})).entry));
          }
          if(['/api/class-advancement/preview','/api/class-advancement/apply','/api/class-advancement/bind'].includes(pathname)&&request.method==='POST'){
            if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
            const data=await body(request,32768);
            if(pathname.endsWith('/preview')){
              const current=view.read();
              if(current.multiclassProfile?.classes.length>1)throw new AppError(409,'Открой план повышения выбранного класса');
              const change=buildAdvancementChange(current,data,id=>view.catalog.lookup(new URLSearchParams({id})).entry);
              return json(response,200,{...change.summary,classCheckBenefits:classCheckBenefits(change.advancement),classSaveBenefits:classSaveBenefits(change.advancement)});
            }
            const result=pathname.endsWith('/bind')?view.bindClassResources(data):view.advanceCharacter(data);
            return json(response,200,{...result,...(authenticate?{permissions:view.permissions()}:{})});
          }
          return json(response,404,{error:'Неизвестный метод повышения'});
        }
        if(pathname==='/api/resources/multiclass-cast') {
          if(!sessions||typeof view.multiclassCastPlan!=='function')return json(response,404,{error:'План сотворения недоступен'});
          if(request.method!=='GET')return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET'});
          return json(response,200,view.multiclassCastPlan(parseMulticlassCastQuery(url.searchParams)));
        }
        if(['/api/resources/profile-short-rest','/api/resources/profile-initiative'].includes(pathname)) {
          const initiative=pathname.endsWith('/profile-initiative');
          const operation=initiative?'confirmProfileInitiative':'shortRestProfile';
          if(request.method!=='POST')return json(response,405,{error:'Метод не поддерживается'},{Allow:'POST'});
          if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
          if(typeof view[operation]!=='function')throw new AppError(403,initiative?'Нет прав на отметку инициативы':'Нет прав на короткий отдых');
          const result=view[operation](await body(request,2048));
          return json(response,200,{...result,...(authenticate?{permissions:view.permissions()}:{})});
        }
        if(pathname==='/api/character-sheet/initiate-spell') {
          if(request.method==='GET'){
            if(typeof view.initiateSpellPreview!=='function')throw new AppError(404,'Черта Посвящённого недоступна');
            return json(response,200,view.initiateSpellPreview(url.searchParams));
          }
          if(request.method!=='POST')return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET, POST'});
          if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
          if(typeof view.configureInitiateSpell!=='function')throw new AppError(403,'Нет прав на выбор заклинания черты');
          const result=view.configureInitiateSpell(await body(request,2048));
          return json(response,200,{...result,...(authenticate?{permissions:view.permissions()}:{})});
        }
        if(pathname==='/api/character-sheet/touched-spell') {
          if(request.method!=='POST')return json(response,405,{error:'Метод не поддерживается'},{Allow:'POST'});
          if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
          if(typeof view.configureTouchedSpell!=='function')throw new AppError(403,'Нет прав на выбор заклинания черты');
          const result=view.configureTouchedSpell(await body(request,2048));
          return json(response,200,{...result,...(authenticate?{permissions:view.permissions()}:{})});
        }
        if(pathname==='/api/character-sheet/cartomancer') {
          if(request.method==='GET'){
            if(typeof view.cartomancerPreview!=='function')throw new AppError(404,'Карта Картоманта недоступна');
            return json(response,200,view.cartomancerPreview(url.searchParams));
          }
          if(request.method!=='POST')return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET, POST'});
          if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
          if(typeof view.changeCartomancer!=='function')throw new AppError(403,'Нет прав на карту Картоманта');
          const result=view.changeCartomancer(await body(request,2048));
          return json(response,200,{...result,...(authenticate?{permissions:view.permissions()}:{})});
        }
        if(pathname==='/api/resources/profile-long-rest') {
          if(request.method!=='POST')return json(response,405,{error:'Метод не поддерживается'},{Allow:'POST'});
          if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
          if(typeof view.restProfile!=='function')throw new AppError(403,'Нет прав на длительный отдых');
          const result=view.restProfile(await body(request));
          return json(response,200,{...result,...(authenticate?{permissions:view.permissions()}:{})});
        }
        if(pathname==='/api/resources/multiclass-rest') {
          if(request.method==='GET') {
            if(!sessions||typeof view.multiclassRestPlan!=='function')return json(response,404,{error:'План отдыха недоступен'});
            return json(response,200,view.multiclassRestPlan(parseMulticlassRestQuery(url.searchParams)));
          }
          if(request.method==='POST') {
            if(!sessions||typeof view.restMulticlass!=='function')return json(response,404,{error:'Запись отдыха недоступна'});
            if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
            const result=view.restMulticlass(await body(request,2048));
            return json(response,200,{...result,permissions:view.permissions()});
          }
          return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET, POST'});
        }
        if(await personalArtHttp(request,response,personal,body))return;
        if(['/api/export/game-multiclass','/api/import/game-multiclass'].includes(pathname)) {
          if(!sessions||typeof view.multiclassPlan!=='function')return json(response,404,{error:'Перенос мультиклассов не включён'});
          if(pathname==='/api/export/game-multiclass'&&request.method==='GET') {
            return json(response,200,view.exportActive('with-multiclass'),
              {'Content-Disposition':'attachment; filename="skaz-game-multiclass.json"'});
          }
          if(pathname==='/api/import/game-multiclass'&&request.method==='POST') {
            if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
            const data=await body(request,multiclassTransferMaxBytes+4096);
            if(data?.file?.app!==multiclassTransferApp)throw new AppError(422,'Нужен пакет игры с мультиклассовой историей');
            return json(response,200,{...view.importActive(data),permissions:view.permissions()});
          }
          return json(response,405,{error:'Метод не поддерживается'});
        }
        if(['/api/export/game-with-art','/api/import/game-with-art'].includes(pathname)){
          if(!personalArt)return json(response,404,{error:'Перенос личных изображений не включён'});
          if(pathname==='/api/export/game-with-art'&&request.method==='GET')return json(response,200,view.exportActive('with-art'),{'Content-Disposition':'attachment; filename="skaz-game-with-art.json"'});
          if(pathname==='/api/import/game-with-art'&&request.method==='POST'){
            if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Запрос должен исходить из приложения');
            const data=await body(request,gameArtPackageMaxBytes+4096);
            if(data?.file?.app!=='skaz-game-with-art')throw new AppError(422,'Нужен пакет игры с изображениями');
            const result=view.importActive(data);
            return json(response,200,{...result,permissions:view.permissions()});
          }
          return json(response,405,{error:'Метод не поддерживается'});
        }
        if (['/api/export/campaign-memory','/api/import/campaign-memory'].includes(pathname)) {
          if (!store.campaignPeopleEnabled) return json(response,404,{error:'Перенос картотеки не включён'});
          if (pathname === '/api/export/campaign-memory' && request.method === 'GET') {
            return json(response,200,view.exportActive('campaign-memory'),
              {'Content-Disposition':'attachment; filename="skaz-campaign-memory.json"'});
          }
          if (pathname === '/api/import/campaign-memory' && request.method === 'POST') {
            if (request.headers['x-skaz-client'] !== 'local-v1') throw new AppError(403,'Запрос должен исходить из приложения');
            const data = await body(request,campaignMemoryMaxBytes + 4096);
            if (data?.file?.app !== campaignMemoryApp) throw new AppError(422,'Нужен пакет картотеки кампании');
            const result = view.importActive(data);
            return json(response,200,{...result,...(authenticate?{permissions:view.permissions()}:{})});
          }
          return json(response,405,{error:'Метод не поддерживается'});
        }
        if(authenticate && pathname==='/api/members'){
          if(request.method==='GET')return json(response,200,view.members.list());
          if(request.method==='POST'){
            if(request.headers['x-skaz-client']!=='local-v1')throw new AppError(403,'Нужен запрос из приложения');
            return json(response,200,view.members.change(await body(request,16384)));
          }
          return json(response,405,{error:'Метод не поддерживается'},{Allow:'GET, POST'});
        }
        if (request.method === 'GET') {
          if (pathname === '/api/art') {
            const vary = { Vary: 'Accept-Encoding' };
            const representation = await artIndex(request.headers['accept-encoding']);
            if (!representation) return json(response,406,{error:'Нет подходящего формата передачи индекса' },vary);
            const {encoding, bytes} = representation;
            response.writeHead(200, {
              ...jsonHeaders, ...vary, 'Content-Length': bytes.length,
              ...(encoding === 'gzip' ? { 'Content-Encoding': encoding } : {})
            });
            return response.end(bytes);
          }
          if (pathname === '/api/health') return json(response, 200, { status: 'ok', mode: authenticate ? individualWrites ? 'individual' : 'individual-read-only' : publicOrigin ? 'private-server' : 'local', storage: 'sqlite' });
          if (pathname === '/api/proposals') return json(response, 200, view.proposals());
          if (pathname === '/api/places') return json(response, 200, view.places());
          if (pathname === '/api/quests') return json(response, 200, view.quests());
          if (store.campaignPeopleEnabled) {
            if (pathname === '/api/campaign-people') {
              const params = new URL(request.url, 'http://'+host).searchParams;
              if ([...params.keys()].some(key => key !== 'q') || params.getAll('q').length > 1) {
                throw new AppError(400, 'Неверные параметры поиска картотеки');
              }
              return json(response, 200, view.campaignPeople(params.get('q') ?? ''));
            }
            const person = pathname.match(/^\/api\/campaign-people\/([a-zA-Z0-9-]{8,80})(\/history)?$/);
            if (person) {
              const query = new URL(request.url, 'http://'+host).searchParams;
              const before = query.get('beforePosition');
              if ([...query.keys()].some(key => key !== 'beforePosition') || query.getAll('beforePosition').length > 1 ||
                  (before !== null && (!person[2] || !/^[1-9]\d*$/.test(before)))) throw new AppError(400, 'Неверные параметры картотеки');
              return json(response, 200, person[2] ? view.campaignPersonHistory(person[1], before === null ? undefined : Number(before)) : view.campaignPerson(person[1]));
            }
          }
          if (pathname === '/api/spellbook') return json(response, 200, view.spellbook());
          if (pathname === '/api/inventory') return json(response, 200, view.inventory());
          if (pathname === '/api/catalog/bundled') return json(response, 200, view.catalog.previewBundled());
          if (pathname === '/api/catalog/entry') return json(response, 200, withWhelmClarification(catalogWithMaterialReferences(view.catalog,new URL(request.url, `http://${host}`).searchParams,{lookup:true})));
          if (pathname === '/api/catalog') return json(response, 200, withWhelmClarification(catalogWithSpellSourceLinks(view.catalog,new URL(request.url, `http://${host}`).searchParams)));
          if (pathname === '/api/catalog/spell-inventory') return json(response, 200, view.catalog.spellInventory());
          if (pathname === '/api/catalog/creature-inventory') return json(response, 200, view.catalog.creatureInventory());
          if (pathname === '/api/catalog/coverage') return json(response, 200, {...view.catalog.coverage(),spellSourceLinkSources});
          if (pathname === '/api/workspace') {
            const snapshot=url.searchParams.get('include')==='inventory'?view.readWithInventory():view.read();
            return json(response,200,{...snapshot,...(authenticate?{permissions:view.permissions()}:{})});
          }
          if (pathname === '/api/context') return json(response, 200, view.context());
          if (pathname === '/api/campaigns') return json(response, 200, { campaigns: view.campaigns() });
          const sessionList = pathname.match(/^\/api\/campaigns\/([a-zA-Z0-9-]{1,80})\/sessions$/);
          if (sessionList) return json(response, 200, { sessions: view.sessions(sessionList[1]) });
          const review = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9-]{1,80})\/review$/);
          if (review) return json(response, 200, view.sessionReview(review[1]));
          const sessionDetail = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9-]{1,80})$/);
          if (sessionDetail) return json(response, 200, view.session(sessionDetail[1]));
          if (pathname === '/api/history') {const params=new URL(request.url, `http://${host}`).searchParams;const scope=params.get('scope')||'all';if(!['all','session'].includes(scope)||params.getAll('scope').length>1)throw new AppError(400,'Неверный фильтр истории');return json(response,200,{changes:view.history(scope)});}
          if (pathname === '/api/export/active-v17') return json(response,200,view.exportActive(17),{'Content-Disposition':'attachment; filename="skaz-active-v17.json"'});
          if (pathname === '/api/export/active-v16') return json(response,200,view.exportActive(16),{'Content-Disposition':'attachment; filename="skaz-active-v16.json"'});
          if (pathname === '/api/export/active-v15') return json(response,200,view.exportActive(15),{'Content-Disposition':'attachment; filename="skaz-active-v15.json"'});
          if (pathname === '/api/export/active-v14') return json(response,200,view.exportActive(14),{'Content-Disposition':'attachment; filename="skaz-active-v14.json"'});
          if (pathname === '/api/export/active-v12') return json(response,200,view.exportActive(12),{'Content-Disposition':'attachment; filename="skaz-active-v12.json"'});
          if (pathname === '/api/export/active-v11') return json(response,200,view.exportActive(11),{'Content-Disposition':'attachment; filename="skaz-active-v11.json"'});
          if (pathname === '/api/export/active-v10') return json(response,200,view.exportActive(10),{'Content-Disposition':'attachment; filename="skaz-active-v10.json"'});
          if (pathname === '/api/export/active-v9') return json(response,200,view.exportActive(9),{'Content-Disposition':'attachment; filename="skaz-active-v9.json"'});
          if (pathname === '/api/export/active-v8') return json(response,200,view.exportActive(8),{'Content-Disposition':'attachment; filename="skaz-active-v8.json"'});
          if (pathname === '/api/export/active-v7') return json(response, 200, view.exportActive(7), { 'Content-Disposition': 'attachment; filename="skaz-active-v7.json"' });
          if (pathname === '/api/export/active-v6') return json(response, 200, view.exportActive(6), { 'Content-Disposition': 'attachment; filename="skaz-active-v6.json"' });
          if (pathname === '/api/export/active-v5') return json(response, 200, view.exportActive(5), { 'Content-Disposition': 'attachment; filename="skaz-active-v5.json"' });
          if (pathname === '/api/export/active-v4') return json(response, 200, view.exportActive(4), { 'Content-Disposition': 'attachment; filename="skaz-active-v4.json"' });
          if (pathname === '/api/export/active-v3') return json(response, 200, view.exportActive(3), { 'Content-Disposition': 'attachment; filename="skaz-active-v3.json"' });
          if (pathname === '/api/export/active') return json(response, 200, view.exportActive(), { 'Content-Disposition': 'attachment; filename="skaz-active-v2.json"' });
          if (pathname === '/api/export') return json(response,200,view.legacyExport(),{'Content-Disposition':'attachment; filename="skaz-backup.json"'});
        }
        if ((pathname === '/api/workspace' && request.method === 'PUT') || (store.campaignPeopleEnabled && pathname === '/api/campaign-people' && request.method === 'POST') || (['/api/resources/undo', '/api/resources/change', '/api/catalog/import/preview', '/api/catalog/import', '/api/catalog/bundled', '/api/characters', '/api/campaigns', '/api/context/select', '/api/sessions', '/api/inventory', '/api/inventory/remove', '/api/inventory/charges', '/api/inventory/undo', '/api/import/active', '/api/spellbook', '/api/character-stats', '/api/character-biography', '/api/character-sheet', '/api/character-sheet/counter', '/api/character-sheet/rune-shaper', '/api/character-sheet/high-sorcery', '/api/character-sheet/adept-spell', '/api/quests', '/api/places', '/api/proposals', '/api/proposals/decide'].includes(pathname) && request.method === 'POST')) {
          if (request.headers['x-skaz-client'] !== 'local-v1') throw new AppError(403, 'Запрос должен исходить из приложения');
          const data = await body(request);
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw new AppError(400, 'Неверный запрос');
          if(pathname==='/api/spellbook'&&Object.hasOwn(data,'wizardBookSource')&&
            (!classAdvancement||!sessions||!individualWrites||typeof view.saveMulticlassSpellSource!=='function')){
            throw new AppError(403,'Подготовка по классу недоступна');
          }
          if (pathname === '/api/import/active' && data.file?.app === campaignMemoryApp) throw new AppError(422,'Для картотеки нужен отдельный импорт');
          if(pathname==='/api/import/active'&&data?.file?.app===multiclassTransferApp) {
            return json(response,422,{error:'Мультиклассовый пакет требует защищённый маршрут переноса'});
          }
          const result = pathname === '/api/campaign-people' ? view.saveCampaignPerson(data) : pathname === '/api/resources/undo' ? view.undoResource(data) : pathname === '/api/resources/change' ? view.changeResource(data) : pathname === '/api/catalog/import/preview' ? view.catalog.reviewedImport(data) : pathname === '/api/catalog/import' ? view.catalog.reviewedImport(data,true) : pathname === '/api/catalog/bundled' ? view.catalog.installBundled(data) : pathname === '/api/characters' ? view.createCharacter(data) : pathname === '/api/proposals' ? view.createProposal(data) : pathname === '/api/proposals/decide' ? view.decideProposal(data) : pathname === '/api/places' ? view.savePlace(data) : pathname === '/api/quests' ? view.saveQuest(data) : pathname === '/api/character-sheet/counter' ? view.changeCharacterCounter(data) : pathname === '/api/character-sheet/adept-spell' ? view.configureAdeptSpell(data) : pathname === '/api/character-sheet/high-sorcery' ? view.configureHighSorcery(data) : pathname === '/api/character-sheet/rune-shaper' ? view.configureRuneShaper(data) : pathname === '/api/character-sheet' ? view.saveCharacterSheet(data) : pathname === '/api/character-biography' ? view.saveCharacterBiography(data) : pathname === '/api/character-stats' ? view.saveCharacterStats(data) : pathname === '/api/spellbook' ? view.setSpell(data) : pathname === '/api/import/active' ? view.importActive(data) : pathname === '/api/inventory/charges' ? view.changeCharges(data) : pathname === '/api/inventory/undo' ? view.undoInventory(data) : pathname === '/api/inventory/remove' ? view.removeInventory(data) : pathname === '/api/inventory' ? view.addInventory(data) : pathname === '/api/sessions' ? view.startSession(data) : pathname === '/api/campaigns' ? view.createCampaign(data) : pathname === '/api/context/select' ? view.selectContext(data) : view.update(data);
          return json(response, 200, { ...result, ...(authenticate && result?.state ? {permissions:view.permissions()} : {}) });
        }
        return json(response, 404, { error: 'Неизвестный метод API' });
      }
      if (!['GET', 'HEAD'].includes(request.method)) return json(response, 405, { error: 'Метод не поддерживается' }, { Allow: 'GET, HEAD' });
      let filename = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (!files.has(filename)) return json(response, 404, { error: 'Страница не найдена' });
      let identity;
      if(sessions && filename==='index.html') {
        identity=await authenticate(request);
        if(!identity)filename='login.html';
        else {store.access.user(identity);if(!store.access.hasPlayableCharacter(identity))filename='waiting.html';if(!/^[a-zA-Z0-9-]{8,80}$/.test(identity))throw new AppError(401,'Нужен индивидуальный вход');}
      }
      let content = await readFile(path.join(clientRoot, filename));
      if(!profileEditors&&filename==='index.html')content=content.toString('utf8').replace('<body ','<body data-profile-editors="disabled" ');
      if(store.coinWalletEnabled&&filename==='index.html')content=content.toString('utf8').replace('<body ','<body data-coin-wallet="enabled" ');
      if(store.profileWriteFormat===14&&filename==='index.html')content=content.toString('utf8').replace('<body ','<body data-profile-write-format="14" ');
      if(store.campaignPeopleEnabled&&filename==='index.html')content=content.toString('utf8').replace('<body ','<body data-campaign-people="enabled" ');
      if(classAdvancement&&filename==='index.html')content=content.toString('utf8').replace('<body ','<body data-class-advancement="enabled" ');
      if(identity&&personalArt&&filename==='index.html')content=content.toString('utf8').replace('<body ','<body data-personal-art="enabled" ');
      if(identity)content=content.toString('utf8').replace('<body ',`<body data-user-id="${identity}" `);
      response.writeHead(200, { 'Content-Type': contentTypes[path.extname(filename)], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (error instanceof AdvancementSpellChoiceError) json(response, error.status, { error: error.message, choiceId: error.choiceId });
      else if (error instanceof AdvancementHitRollError) json(response, error.status, { error: error.message, field: 'hpRoll' });
      else if (error instanceof AppError) json(response, error.status, { error: error.message });
      else { console.error('Ошибка локального сервера:', error.message); json(response, 500, { error: 'Не удалось сохранить данные. Попробуй ещё раз.' }); }
    }
  });
}

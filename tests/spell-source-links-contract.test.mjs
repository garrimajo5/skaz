import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import test from 'node:test';
import {createSourceLinkReader, loadReviewedPhbLinks, catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';
import {validateCatalog} from '../server/catalog.mjs';
import {additionalSpellSources} from '../server/additional-spell-source-links.mjs';
import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';

const hex = {
  referenceId: 'phb-2014/dndsu:spells:312',
  name: {ru: 'Сглаз', en: 'Hex'},
  level: 1,
  ruleset: '5e-2014',
  source: {id: 'phb-2014', title: "Player's Handbook", url: 'https://www.dndbeyond.com/spells/2317-hex'},
};

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  return store;
}

function query(extra = {}) {
  return new URLSearchParams({kind: 'spell', q: 'Hex', includeSpellSourceLinks: '1', ...extra});
}

function search(store, extra = {}, options) {
  return catalogWithSpellSourceLinks(store.catalog, query(extra), options);
}

test('the first group contains exactly the pinned 42 publisher links', () => {
  const links = loadReviewedPhbLinks();
  assert.equal(links.length, 42);
  assert.deepEqual(links.find(link => link.name.en === 'Hex'), hex);
  assert.ok(links.every(link => link.ruleset === '5e-2014' &&
    link.source.id === 'phb-2014' && /^https:\/\/www\.dndbeyond\.com\/spells\/\d+-/.test(link.source.url) &&
    Number.isInteger(link.level) && link.level >= 0 && link.level <= 9));
  assert.equal(new Set(links.map(link => link.referenceId)).size, links.length);
  assert.equal(new Set(links.map(link => link.source.url)).size, links.length);
  for (const link of links) assert.deepEqual(Object.keys(link).sort(), ['level', 'name', 'referenceId', 'ruleset', 'source']);
  assert.equal(links.find(link => link.name.en.toLowerCase() === 'power word heal').source.url,
    'https://www.dndbeyond.com/spells/2366-power-word-heal');
  assert.deepEqual(loadReviewedPhbLinks(path => readFileSync(path, 'utf8').replace(/\r?\n/g, '\r\n')), links);
});

test('both inputs are pinned independently and a compromised or missing input suppresses all links', () => {
  for (const name of ['spell-catalog-gap-2014', 'd07-phb2014-srd-spell-gap']) {
    assert.equal(loadReviewedPhbLinks(path => {
      const body = readFileSync(path, 'utf8');
      return path.pathname.endsWith('/' + name + '.json') ? body.replace('2317-hex', '2317-edited') : body;
    }), null);
  }
  assert.equal(loadReviewedPhbLinks(() => { throw Error('unreadable'); }), null);
});

test('both languages and the first circle return Hex only in the opt-in group', t => {
  const store = fixture(t);
  for (const q of ['Сглаз', 'HEX', '  hex  ']) {
    const {spellSourceLinks, ...base} = search(store, {q, level: '1'});
    assert.deepEqual(base, store.catalog.search(new URLSearchParams({kind: 'spell', q, level: '1'})));
    assert.deepEqual(base.entries, []);
    assert.deepEqual(spellSourceLinks, {status: 'ready', items: [hex]});
  }
  const ordinary = new URLSearchParams({kind: 'spell', q: 'Сглаз'});
  assert.deepEqual(catalogWithSpellSourceLinks(store.catalog, ordinary), store.catalog.search(ordinary));
  assert.equal(store.catalog.coverage().scopes.srd51Spells.installed, 319);
});

test('catalog results and material references retain their existing envelope and paging', t => {
  const store = fixture(t);
  for (const offset of ['0', '1', '9999']) {
    const params = query({q: 'smite', sort: 'level-desc', limit: '1', offset, includeMaterials: '1'});
    const {spellSourceLinks, ...result} = catalogWithSpellSourceLinks(store.catalog, params);
    assert.deepEqual(spellSourceLinks.items.map(link => link.level), [5, 4, 3, 1, 1, 1]);
    assert.ok(Object.hasOwn(result, 'materialReferences'));
    assert.equal(result.offset, Number(offset));
    params.delete('includeSpellSourceLinks');
    assert.deepEqual(result, catalogWithSpellSourceLinks(store.catalog, params));
  }
  const fireball = search(store, {q: 'Огненный шар'});
  assert.ok(fireball.entries.some(entry => entry.id === 'srd51:2014:spell:fireball'));
  assert.deepEqual(fireball.spellSourceLinks.items, []);
});

test('source and circle apply to links, while unchecked filters do not imply false', t => {
  const store = fixture(t);
  assert.deepEqual(search(store, {source: "Player's Handbook"}).spellSourceLinks.items, [hex]);
  assert.deepEqual(search(store, {q: 'Blade ward', level: '0'}).spellSourceLinks.items.map(link => link.level), [0]);
  for (const filters of [
    {source: 'System Reference Document 5.1'}, {level: '2'}, {school: 'enchantment'},
    {ritual: 'true'}, {ritual: 'false'}, {concentration: 'true'}, {concentration: 'false'},
    {component: 'V,M'}, {spellClass: 'warlock'}, {spellSubclass: 'warlock-fiend'},
    {castingGroup: 'bonus'}, {damageType: 'fire'},
  ]) assert.deepEqual(search(store, filters).spellSourceLinks, {status: 'ready', items: []}, JSON.stringify(filters));
  for (const extra of [{kind: 'monster'}, {q: '   '}, {q: 'so-called spell text', scope: 'text'}]) {
    assert.deepEqual(search(store, extra).spellSourceLinks, {status: 'ready', items: []});
  }
  assert.deepEqual(search(store, {scope: 'text'}).spellSourceLinks.items, [hex]);
});

test('the separate order follows PHB circles, names and the catalog school-sort tie', t => {
  const store = fixture(t);
  const links = sort => search(store, {q: 'smite', sort}).spellSourceLinks.items;
  assert.deepEqual(links('level').map(link => link.level), [1, 1, 1, 3, 4, 5]);
  assert.deepEqual(links('name-desc').map(link => link.referenceId), links('name').map(link => link.referenceId).reverse());
  assert.deepEqual(links('school-desc'), links('name'));
  assert.deepEqual(links('school'), links('name'));
});

test('invalid inputs keep the catalog error semantics, including duplicates', t => {
  const store = fixture(t);
  for (const suffix of [
    'includeSpellSourceLinks=0', 'includeSpellSourceLinks=true',
    'includeSpellSourceLinks=1&includeSpellSourceLinks=1',
    'includeSpellSourceLinks=1&kind=monster&level=1',
    'includeSpellSourceLinks=1&kind=spell&level=01',
    'includeSpellSourceLinks=1&kind=spell&level=1&level=2',
    'includeSpellSourceLinks=1&kind=spell&sort=rarity',
    'includeSpellSourceLinks=1&unknown=1',
    'includeSpellSourceLinks=1&limit=0',
    'includeSpellSourceLinks=1&includeMaterials=0',
  ]) assert.throws(() => catalogWithSpellSourceLinks(store.catalog, new URLSearchParams(suffix)), {status: 400}, suffix);
});

test('unavailable link evidence does not take down normal catalog search', t => {
  const store = fixture(t);
  const params = query({q: 'Fireball'});
  const normal = catalogWithSpellSourceLinks(store.catalog, params);
  const {spellSourceLinks, ...base} = catalogWithSpellSourceLinks(store.catalog, params, {readLinks: () => null});
  assert.deepEqual(base.entries, normal.entries);
  assert.ok(base.entries.some(entry => entry.id === 'srd51:2014:spell:fireball'));
  assert.equal(base.total, normal.total);
  assert.deepEqual(spellSourceLinks, {status: 'unavailable', items: []});
  assert.deepEqual(search(store, {q: ''}, {readLinks: () => null}).spellSourceLinks, {status: 'ready', items: []});
});

test('retry reads a temporarily missing manifest and caches the first approved result', t => {
  const store = fixture(t);
  let reads = 0;
  const readLinks = createSourceLinkReader(() => ++reads === 1 ? null : loadReviewedPhbLinks());
  const options = {readLinks};
  assert.deepEqual(search(store, {q: ''}, options).spellSourceLinks, {status: 'ready', items: []});
  assert.equal(reads, 0);
  assert.equal(search(store, {}, options).spellSourceLinks.status, 'unavailable');
  assert.deepEqual(search(store, {}, options).spellSourceLinks.items, [hex]);
  assert.deepEqual(search(store, {}, options).spellSourceLinks.items, [hex]);
  assert.equal(reads, 2);
});

test('a publisher reader retries after a pinned source fails and caches only success', () => {
  let reads = 0;
  const readLinks = createSourceLinkReader(() => {
    if (++reads === 1) throw Error('temporary provider failure');
    return [hex];
  });
  assert.equal(readLinks(), null);
  assert.deepEqual(readLinks(), [hex]);
  assert.deepEqual(readLinks(), [hex]);
  assert.equal(reads, 2);
});

test('the adapter preserves a protected view and refuses revoked access', t => {
  const store = fixture(t);
  const base = store.catalog.lookup(new URLSearchParams({id: 'srd51:2014:spell:shield'})).entry;
  const hidden = {...base, id: 'personal:private-hex', name: {...hex.name}, text: 'SYNTHETIC_PRIVATE_HEX'};
  store.catalog.importEntries({schemaVersion: 1, entries: [hidden]}, {apply: true});
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-link-reader';
  store.access.apply({action: 'bootstrap-owner', userId, displayName: 'Вымышленный игрок', campaignId, characterId});
  const reader = store.forUser(userId, 'source-link-test');
  assert.equal(search(store).entries.some(entry => entry.id === hidden.id), true);
  const result = catalogWithSpellSourceLinks(reader.catalog, query());
  assert.ok(result.entries.every(entry => entry.id !== hidden.id));
  assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_PRIVATE_HEX/);
  assert.deepEqual(result.spellSourceLinks.items, [hex]);
  store.access.apply({action: 'revoke-character', userId, campaignId, characterId});
  assert.throws(() => catalogWithSpellSourceLinks(reader.catalog, query()), {status: 404});
});

test('a publisher link cannot be used as a catalog entry or recorded in the spellbook', t => {
  const store = fixture(t);
  const before = store.read(), file = store.exportActive(15);
  const result = search(store);
  const link = result.spellSourceLinks.items[0];
  assert.throws(() => validateCatalog({schemaVersion: 1, entries: [link]}), {status: 422});
  assert.throws(() => store.catalog.lookup(new URLSearchParams({id: link.referenceId})), {status: 422});
  assert.throws(() => store.setSpell({
    mutationId: randomUUID(), expectedRevision: before.revision,
    characterId: before.context.characterId, catalogId: link.referenceId, status: 'prepared',
  }), {status: 422});
  assert.deepEqual(store.read(), before);
  const after = store.exportActive(15);
  assert.deepEqual(after.catalog, file.catalog);
  assert.ok(!JSON.stringify(after).includes('phb-2014/dndsu:spells:'));
  link.source.url = 'https://example.test/other';
  assert.deepEqual(search(store).spellSourceLinks.items, [hex]);
});

test('a personal same-name spell remains preparable even when its ID matches the observation', t => {
  const store = fixture(t);
  const base = store.catalog.lookup(new URLSearchParams({id: 'srd51:2014:spell:shield'})).entry;
  const personal = {
    ...base,
    id: 'dndsu:spells:312',
    name: {...hex.name},
    source: {title: 'Условный источник QA', version: 'test', url: 'https://example.test/hex',
      usage: 'personal', terms: 'Условная запись для проверки'},
    text: 'Условная личная карточка.',
  };
  store.catalog.importEntries({schemaVersion: 1, entries: [personal]}, {apply: true});
  const result = search(store, {level: '1'});
  assert.deepEqual(result.entries.map(entry => entry.id), [personal.id]);
  assert.equal(result.entries[0].source.title, personal.source.title);
  assert.deepEqual(result.spellSourceLinks.items, [hex]);
  const before = store.read();
  const saved = store.setSpell({
    mutationId: randomUUID(), expectedRevision: before.revision,
    characterId: before.context.characterId, catalogId: personal.id, status: 'prepared',
  });
  assert.equal(saved.revision, before.revision + 1);
  assert.equal(saved.spellbook.find(row => row.catalogId === personal.id).status, 'prepared');
});

test('HTTP integrates publisher links and coverage behind the current catalog access checks', async t => {
  const store = fixture(t);
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-source-link-route';
  store.access.apply({action: 'bootstrap-owner', userId, displayName: 'Вымышленный игрок', campaignId, characterId});
  const server = createApp(store, {authenticate: request => request.headers['x-test-user'] === userId ? userId : null});
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const signedIn = {'x-test-user': userId};
  const source = '/api/catalog?kind=spell&q=Hex&includeMaterials=1';
  const augmented = source + '&includeSpellSourceLinks=1';
  const coverageRoute = '/api/catalog/coverage';
  for (const route of [augmented, coverageRoute]) {
    const guest = await fetch(base + route);
    assert.equal(guest.status, 401);
    assert.doesNotMatch(await guest.text(), /spellSourceLinks|spellSourceLinkSources/);
    const foreign = await fetch(base + route, {headers: {...signedIn, Origin: 'https://foreign.invalid'}});
    assert.equal(foreign.status, 403);
    await foreign.body.cancel();
  }

  const get = async (route, status = 200) => {
    const response = await fetch(base + route, {headers: signedIn});
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  const privateCard = {
    ...store.catalog.lookup(new URLSearchParams({id: 'srd51:2014:spell:shield'})).entry,
    id: 'personal:private-search-http',
    name: hex.name,
    text: 'SYNTHETIC_PROTECTED_HEX',
  };
  store.catalog.importEntries({schemaVersion: 1, entries: [privateCard]}, {apply: true});
  const plain = await get(source);
  const {spellSourceLinks, ...unmodified} = await get(augmented);
  assert.deepEqual(spellSourceLinks, {status: 'ready', items: [hex]});
  assert.deepEqual(unmodified, plain);
  assert.deepEqual(plain.entries, []);
  assert.deepEqual(plain.materialReferences, []);
  assert.ok(!JSON.stringify(unmodified).includes(privateCard.text));

  const {spellSourceLinkSources, ...coverage} = await get(coverageRoute);
  assert.deepEqual(spellSourceLinkSources, [
    {id: 'phb-2014', title: hex.source.title, ruleset: '5e-2014'},
    {id: 'eepc-pdf-2016', title: 'Elemental Evil Player’s Companion', ruleset: '5e-2014'},
    {id: 'xge-2017', title: 'Xanathar’s Guide to Everything', ruleset: '5e-2014'},
    ...additionalSpellSources,
  ]);
  const tasha = await get('/api/catalog?'+query({q:'Mind Sliver',level:'0',source:'Tasha’s Cauldron of Everything'}));
  assert.equal(tasha.spellSourceLinks.items.length,1);
  assert.equal(tasha.spellSourceLinks.items[0].source.id,'tashas-cauldron');
  await get('/api/catalog?'+query({q:'Mind Sliver',school:'unknown'}),400);
  const xgeSource=spellSourceLinkSources[2].title;
  const xge=await get('/api/catalog?'+query({q:'Церемония',level:'1',source:xgeSource}));
  assert.deepEqual(xge.spellSourceLinks.items.map(link=>[link.source.id,link.source.url]),
    [['xge-2017','https://www.dndbeyond.com/spells/14760-ceremony']]);
  const excluded=await get('/api/catalog?'+query({q:'Create Bonfire',level:'0',source:xgeSource}));
  assert.deepEqual(excluded.spellSourceLinks.items,[]);
  const ee = await get('/api/catalog?'+query({q:'Create Bonfire',level:'0',source:spellSourceLinkSources[1].title}));
  assert.deepEqual(ee.spellSourceLinks.items.map(link=>link.source.url),
    ['https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=17']);
  const mixed = await get('/api/catalog?'+query({q:'ward'}));
  assert.deepEqual(new Set(mixed.spellSourceLinks.items.map(link=>link.source.id)),new Set(['phb-2014','eepc-pdf-2016']));
  const phbMatch = await get('/api/catalog?'+query({q:'ward',source:hex.source.title}));
  assert.ok(phbMatch.spellSourceLinks.items.length);
  assert.ok(phbMatch.spellSourceLinks.items.every(link=>link.source.id==='phb-2014'));
  assert.deepEqual(coverage, store.forUser(userId, 'primary-view').catalog.coverage());
  await get(source + '&includeSpellSourceLinks=0', 400);
  await get(augmented + '&includeSpellSourceLinks=1', 400);
  const shield = await get('/api/catalog/entry?id=srd51%3A2014%3Aspell%3Ashield');
  assert.equal(Object.hasOwn(shield, 'spellSourceLinks'), false);
  assert.ok(!JSON.stringify(await get('/api/spellbook')).includes(hex.referenceId));

  store.access.apply({action: 'revoke-character', userId, campaignId, characterId});
  for (const route of [augmented, coverageRoute]) {
    const result = await get(route, 404);
    assert.ok(!JSON.stringify(result).includes(hex.referenceId));
  }
});

test('publisher search accepts the three pinned index aliases while displaying the publisher’s title',t=>{
  const store=fixture(t);
  for(const [q,source,name] of [
    ['Jims Magic Missile','Acquisitions Incorporated',"Jim's Magic Missile"],
    ['Jims Glowing Coin','Acquisitions Incorporated',"Jim's Glowing Coin"],
    ['Creating spelljamming helm','Spelljammer: Adventures in Space','Create Spelljamming Helm'],
  ]){
    const value=search(store,{q,source});
    assert.deepEqual(value.spellSourceLinks.items.map(item=>item.name.en),[name]);
  }
});

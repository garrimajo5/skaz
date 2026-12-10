import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-basic-beasts.json', import.meta.url), 'utf8'));
const finalPack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-basic-rules-creatures.json', import.meta.url), 'utf8'));
const script = fileURLToPath(new URL('../scripts/prepare-basic-rules-bestiary.mjs', import.meta.url));

test('three Basic Rules creatures retain their 2014 statistics and readable internal rules', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const clean = validateCatalog(pack);
  assert.ok(clean.every(isReviewedCatalogEntry));
  const before = store.read();
  assert.equal(catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, 3);
  assert.equal(catalog.importEntries(pack, { apply: true, withBundledLinks: true }).unchanged, 3);
  for (const [index, stats] of [
    [0, { size: 'large', armorClass: 13, hitPoints: 51, speed: { walk: 60 }, challenge: '2', xp: 450, link: 'prone', text: /30 футов.*Силы СЛ 13/ }],
    [1, { size: 'huge', armorClass: 15, hitPoints: 68, speed: { walk: 30 }, challenge: '3', xp: 700, link: 'prone', text: /18 \(4к6 \+ 4\).*Силы СЛ 14/ }],
    [2, { size: 'medium', armorClass: 13, hitPoints: 13, speed: { walk: 10, fly: 60 }, challenge: '1/4', xp: 50, link: 'opportunity-attacks', text: /6 \(2к4 \+ 1\) колющего/ }],
  ]) {
    const { entry, related } = catalog.lookup(new URLSearchParams({ id: clean[index].id }));
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.monster.type, 'beast');
    for (const key of ['size', 'armorClass', 'hitPoints', 'speed', 'challenge', 'xp']) assert.deepEqual(entry.monster[key], stats[key]);
    assert.match(entry.text, stats.text);
    assert.deepEqual(related.map(link => link.id), ['srd51:2014:mechanic:' + stats.link]);
    assert.ok(catalog.lookup(new URLSearchParams({ id: related[0].id })).entry.text);
    for (const query of Object.values(entry.name)) {
      const result = catalog.search(new URLSearchParams({ kind: 'monster', monsterType: 'beast', q: query, challenge: stats.challenge }));
      assert.deepEqual(result.entries, [entry]);
    }
  }
  assert.deepEqual(store.read(), before);
});

test('the printed registry prepares only reviewed missing creature records without changing the saved game', t => {
  const dir = mkdtempSync(join(tmpdir(), 'skaz-basic-bestiary-'));
  const dbPath = join(dir, 'fixture.sqlite');
  const output = join(dir, 'ready.json');
  const store = openStore(dbPath);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const initial = store.read();
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const prepared = execFileSync(process.execPath, [script, dbPath, '--prepare', output], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(prepared), {
    total: 169, installed: 159, readyToAdd: 10, unresolved: [],
  });
  const generated = JSON.parse(readFileSync(output, 'utf8'));
  assert.deepEqual(generated.entries.map(entry => entry.id).sort(), [
    'legacy:2014:monster:allosaurus', 'legacy:2014:monster:ankylosaurus', 'legacy:2014:monster:banshee',
    'legacy:2014:monster:cyclops', 'legacy:2014:monster:flameskull', 'legacy:2014:monster:nothic',
    'legacy:2014:monster:pteranodon', 'legacy:2014:monster:spectator', 'legacy:2014:monster:twig-blight', 'legacy:2014:monster:yeti',
  ]);
  assert.equal(catalog.importEntries(generated, { apply: true }).added, 10);
  assert.equal(catalog.importEntries(generated, { apply: true }).unchanged, 10);
  const current = execFileSync(process.execPath, [script, dbPath], { encoding: 'utf8' });
  assert.equal(JSON.parse(current).installed, 169);
  assert.deepEqual(store.read(), initial);
});

test('the six remaining printed creatures retain their 2014 rules and exact card identities', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const clean = validateCatalog(finalPack);
  assert.ok(clean.every(isReviewedCatalogEntry));
  assert.equal(catalog.importEntries(finalPack, { apply: true }).added, 6);
  const expected = [
    ['banshee',118,'undead',12,58,'4',1100,[/Мудрости СЛ 13/,/Телосложения СЛ 13.*падают до 0/u,/10 \(3к6\) психического/]],
    ['cyclops',123,'giant',14,138,'6',2300,[/дальше 30 футов/,/дважды атакует палицей/,/28 \(4к10 \+ 6\)/]],
    ['nothic',146,'aberration',15,45,'2',450,[/Истинное зрение 120 футов/,/Телосложения СЛ 12/,/иммунитетом к очарованию выигрывает автоматически/]],
    ['spectator',153,'aberration',14,39,'3',700,[/до двух разных лучей/,/лишается реакций/,/16 \(3к10\)/,/Если заклинание требует спасброска, новая цель делает свой/,/бросок атаки выполняется заново/]],
    ['twig-blight',157,'plant',13,4,'1/8',25,[/Уязвимость к огню/,/Слепое зрение 60 футов/,/3 \(1к4 \+ 1\) колющего/]],
    ['yeti',160,'monstrosity',12,51,'3',700,[/проверки характеристик с помехой/,/7 \(1к6 \+ 4\)/,/Телосложения СЛ 13/,/обычных йети на 1 час/]],
  ];
  for (const [slug, page, type, armorClass, hitPoints, challenge, xp, rules] of expected) {
    const id = 'legacy:2014:monster:' + slug;
    const { entry, related } = catalog.lookup(new URLSearchParams({ id }));
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(new URL(entry.source.url).hash, '#page=' + page);
    for (const [key, value] of Object.entries({ type, armorClass, hitPoints, challenge, xp })) {
      assert.equal(entry.monster[key], value);
    }
    for (const rule of rules) assert.match(entry.text, rule);
    assert.deepEqual(related.map(link => link.id), entry.links);
    for (const link of related) assert.ok(catalog.lookup(new URLSearchParams({ id: link.id })).entry.text);
    for (const q of Object.values(entry.name)) {
      const match = catalog.search(new URLSearchParams({ kind: 'monster', monsterType: type, challenge, q }));
      assert.deepEqual(match.entries, [entry]);
    }
  }
});

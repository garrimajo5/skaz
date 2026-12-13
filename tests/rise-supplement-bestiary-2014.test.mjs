import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const manifest = read('rise-supplement-bestiary-2014.json');
const pack = read('legacy-2014-rise-supplement-bestiary.json');
const [yuanTi, familiar] = validateCatalog(pack);

test('all 59 Rise supplement names resolve to reviewed 2014 statblocks by stable ID', () => {
  const supplemental = [
    'legacy-2014-basic-rules-creatures.json',
    'legacy-2014-hotdq-supplement-last.json',
    'legacy-2014-pota-supplement-last.json',
    'legacy-2014-rise-supplement-bestiary.json',
  ].flatMap(file => validateCatalog(read(file)));
  const base = validateCatalog(bundledCatalog().bundle);
  const entries = new Map([...base, ...supplemental].map(entry => [entry.id, entry]));
  const aliases = new Map([['Succubus', 'Succubus/Incubus']]);
  assert.equal(manifest.namedStatBlocks.length, 59);
  assert.equal(new Set(manifest.namedStatBlocks.map(row => row.catalogId)).size, 59);
  for (const { name, armorClass, catalogId } of manifest.namedStatBlocks) {
    const card = entries.get(catalogId);
    assert.ok(card, name);
    assert.equal(card.ruleset, '5e-2014', name);
    assert.equal(card.kind, 'monster', name);
    assert.equal(card.name.en.toLowerCase(), (aliases.get(name) ?? name).toLowerCase(), name);
    assert.equal(card.monster.armorClass, armorClass, name);
    assert.ok(isReviewedCatalogEntry(card), name);
  }
  assert.equal(manifest.variants.length, 1);
  const [{ name, pdfPage, baseCatalogId, catalogId }] = manifest.variants;
  assert.equal(familiar.id, catalogId);
  assert.equal(familiar.name.en, name);
  assert.equal(familiar.source.url, 'https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=' + pdfPage);
  assert.deepEqual(familiar.monster, entries.get(baseCatalogId).monster);
  assert.ok(familiar.links.includes(baseCatalogId));
});

test('Yuan-ti preserves innate spell limits, shape restrictions, and reach and attack values', () => {
  assert.deepEqual(yuanTi.monster, {
    size:'large', type:'monstrosity', armorClass:15, hitPoints:127, speed:{walk:40},
    abilities:{str:19,dex:16,con:17,int:17,wis:15,cha:18},challenge:'7',xp:2900,
  });
  assert.match(yuanTi.text, /Врождённая магия работает только в истинной форме.*СЛ 15.*только на змей.*3 раза в день.*«Ужас» — 1 раз в день/);
  assert.match(yuanTi.text, /две дальнобойные или три рукопашные атаки.*по одному разу/);
  assert.match(yuanTi.text, /Сдавливание, рукопашная атака оружием: \+7, 10 футов.*СЛ освобождения 14.*опутана до конца захвата/);
  assert.match(yuanTi.text, /Длинный лук только в истинной форме, дальнобойная атака оружием: \+6, 150\/600 футов.*12 \(2к8 \+ 3\).*10 \(3к6\)/);
});

test('the familiar has independent bond and magic resistance ranges while retaining the original sting', () => {
  assert.match(familiar.text, /с согласным спутником.*до 1 мили.*10 футов.*Сопротивление магии.*разорвать связь/);
  assert.match(familiar.text, /При попадании жала.*Телосложения СЛ 11.*на 1 час.*на 5 и более.*теряет сознание.*другое существо действием расталкивает/);
  assert.match(familiar.text, /магически общаться телепатией с существом в пределах 100 футов/);
  assert.equal(familiar.links.some(id => id.includes(':spell:')), false);
});

test('adding the two Rise cards preserves installed cards and provides all eleven internal links', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  writer.importEntries(read('srd51-ordinary-weapons.json'), {apply:true, withBundledLinks:true});
  const reader = createCatalog(db, { visible:isReviewedCatalogEntry });
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  const ids = new Set([yuanTi.id, familiar.id]);
  assert.equal(writer.importEntries(pack).added, 2);
  assert.deepEqual(rows.all(), before);
  assert.equal(writer.importEntries(pack, {apply:true}).added, 2);
  assert.equal(writer.importEntries(pack, {apply:true}).unchanged, 2);
  assert.deepEqual(rows.all().filter(({id}) => !ids.has(id)), before);
  let linkCount = 0;
  for (const card of [yuanTi, familiar]) {
    const { entry, related } = reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({id}) => id), card.links);
    linkCount += related.length;
    for (const link of related) {
      const {entry:target} = reader.lookup(new URLSearchParams({id:link.id}));
      assert.equal(target.ruleset, '5e-2014');
      assert.ok(target.text.trim());
      if (target.id === 'srd51:2014:spell:fear' || (target.id === 'srd51:2014:mechanic:poisoned' && card === yuanTi)) {
        assert.ok(card.text.includes('«' + target.name.ru + '»'));
      }
    }
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({
        q, kind:'monster', source:card.source.title, challenge:card.monster.challenge,
      }));
      assert.deepEqual(result.entries, [card]);
    }
  }
  assert.equal(linkCount, 11);
});
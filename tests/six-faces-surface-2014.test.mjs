import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-six-faces-surface');
const [collector, berbalang, savant, render, abishai] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, apply) => catalog.importEntries(pack, { apply, withBundledLinks: true });
const sphere = 'phb:2014:spell:chromatic-orb';
const specter = 'srd51:2014:monster:specter';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader: createCatalog(db, { visible: isReviewedCatalogEntry }) };
}

test('the surface encounters open standard linked material and leave all existing rules unchanged', t => {
  const { writer, reader } = fixture(t);
  const originalTotal = writer.coverage().total;
  assert.throws(() => install(writer, true), { status: 422, message: /chromatic-orb/ });
  assert.equal(writer.coverage().total, originalTotal);
  const phb = read('phb-2014-low-circle-summaries');
  writer.importEntries({ schemaVersion: 1, entries: phb.entries.filter(({ id }) => id === sphere) }, { apply: true });
  const targets = new Map([...new Set(pack.entries.flatMap(card => card.links))].map(id => [id, lookup(reader, id).entry]));
  const before = writer.coverage().total;

  assert.equal(install(writer, false).added, 5);
  assert.throws(() => lookup(reader, collector.id), { status: 404 });
  assert.equal(install(writer, true).added, 5);
  assert.equal(install(writer, true).unchanged, 5);
  assert.equal(writer.coverage().total, before + 5);
  for (const card of [collector, berbalang, savant, render, abishai]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(lookup(reader, card.id).related.map(({ id }) => id), card.links);
    for (const q of Object.values(card.name)) {
      const params = new URLSearchParams({ q, kind: 'monster', monsterType: card.monster.type, challenge: card.monster.challenge });
      assert.deepEqual(reader.search(params).entries, [card]);
    }
  }
  for(const [id,old] of targets)assert.deepEqual(lookup(reader,id).entry,old);
  assert.match(lookup(reader,specter).entry.text,/солнечн/i);
  assert.deepEqual(berbalang.links, ['srd51:2014:spell:plane-shift','srd51:2014:spell:speak-with-dead']);
  assert.deepEqual(savant.links.map(id=>targets.get(id).spell.level).sort(),[0,0,0,0,0,1,1,1,2,2,3]);
});

test('2018 versions keep the source-specific attacks, spell restrictions and local encounter boundaries', () => {
  assert.deepEqual([collector,berbalang,savant,render,abishai].map(card=>[
    card.monster.armorClass,card.monster.hitPoints,card.monster.challenge,card.monster.xp,
  ]),[[17,189,'14',11500],[14,38,'2',450],[13,36,'3',700],[19,189,'12',8400],[15,68,'6',2300]]);
  assert.match(collector.text,/Бонусным действием.*1к6 спектров убитых им существ.*в пределах 15 футов.*отсутствует чувствительность.*сразу после.*исчезают при уничтожении.*короткого или продолжительного отдыха/);
  assert.match(collector.text,/восстановление на 5–6.*30-футовом конусе.*Телосложения СЛ 18.*на 1 минуту.*в конце каждого своего хода/);
  assert.match(berbalang.text,/Бонусным действием.*одного двойника.*свободном видимом месте в пределах 60 футов.*теряет сознание.*Одновременно может существовать только один двойник.*психический урон.*0 хитов.*без действия/);
  assert.match(berbalang.text,/СЛ 13, без материальных компонентов.*Разговор с мёртвыми» без ограничения.*Уход в иной мир» только на себя, 1 раз в день/);
  assert.match(savant.text,/5-го уровня.*Харизма, СЛ 12, \+4/);
  assert.match(savant.text,/1-й круг, 4 ячейки.*Цветной шарик/);
  assert.match(savant.text,/3-й круг, 2 ячейки.*Молния/);
  assert.match(render.text,/Средняя или меньше.*Силы СЛ 16/);
  assert.match(render.text,/7 \(2к6\) дробящего урона/);
  assert.match(render.text,/реакцией атакует когтями случайное существо.*Хозяин .* не входит/);
  assert.match(abishai.text,/Атаки оружием магические/);
  assert.match(abishai.text,/Мультиатака\. Одна атака длинным мечом и одна когтем/);
  assert.match(abishai.text,/рубящего урона при хвате двумя руками/);
  assert.match(abishai.text,/реакцией кусает случайное существо в пределах 5 футов.*до половины скорости.*без провоцированных атак/);
  for(const card of pack.entries)assert.doesNotMatch(card.text,/Авнас|Моксон|Банч|пикселизир|вод[аы] Стикса/i);
});

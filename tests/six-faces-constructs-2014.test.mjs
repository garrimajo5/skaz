import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-six-faces-constructs.json', import.meta.url), 'utf8'));
const [scout, cobra, bolter, defender, screamer] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, apply) => catalog.importEntries(pack, { apply, withBundledLinks: true });

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader: createCatalog(db, { visible: isReviewedCatalogEntry }) };
}

test('the five MToF 2018 construct encounters are visible under their original names and challenge ratings', t => {
  const { writer, reader } = fixture(t);
  const old = writer.coverage().total;
  assert.equal(install(writer, false).added, 5);
  assert.throws(() => lookup(reader, scout.id), { status: 404 });
  assert.equal(install(writer, true).added, 5);
  assert.equal(install(writer, true).unchanged, 5);
  assert.equal(writer.coverage().total, old + 5);
  const defense = /от немагических атак, кроме атак адамантиновым оружием/;
  for (const [card,ac,hits,challenge,xp] of [
    [scout,13,18,'1',200], [cobra,13,45,'4',1100], [bolter,16,58,'5',1800],
    [defender,16,52,'4',1100], [screamer,15,38,'3',700],
  ]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(lookup(reader, card.id).entry, card);
    assert.deepEqual([card.monster.armorClass,card.monster.hitPoints,card.monster.challenge,card.monster.xp], [ac,hits,challenge,xp]);
    assert.doesNotMatch(card.text, /пикселизир|охраняет якорь|исправн.*осечк/i);
    for (const q of Object.values(card.name)) {
      const params = new URLSearchParams({ q, kind: 'monster', monsterType: 'construct', challenge });
      assert.deepEqual(reader.search(params).entries, [card]);
      params.set('monsterType', 'humanoid');
      assert.deepEqual(reader.search(params).entries, []);
    }
  }
  for(const card of [scout,cobra,bolter,defender]){
    assert.match(card.text,defense);
    assert.match(card.text,/не нужны воздух, еда, питьё и сон/);
  }
  assert.doesNotMatch(screamer.text,defense);
});

test('each MToF construct keeps the triggers and resource limits from its own attack', () => {
  assert.deepEqual(scout.monster.speed,{walk:30,burrow:30});
  assert.match(scout.text,/соприкасающееся с землёй в пределах 15 футов.*Ловкости СЛ 13.*4к6.*половину.*после короткого или продолжительного отдыха/);
  assert.match(cobra.text,/Телосложения СЛ 13.*случайно один из трёх эффектов/);
  assert.match(cobra.text,/Если в пределах 30 футов никого не видно, цель использует Рывок к ближайшему существу/);
  assert.match(cobra.text,/парализована до конца своего следующего хода/);
  assert.match(bolter.text,/СЛ освобождения 12.*Скорость цели сохраняется.*при освобождении или неудачной попытке освободиться.*\b20 футов/i);
  assert.match(bolter.text,/восстановление на 5–6.*в пределах 120 футов.*в 20 футах от точки.*Ловкости СЛ 15.*5к6/);
  assert.match(defender.text,/Большая цель или меньше падает ничком/);
  assert.match(defender.text,/реакцией дать ему \+5 к КД против этой атаки.*видеть и цель, и атакующего/);
  assert.match(screamer.text,/Раз в ход.*помехой.*2к10.*реакцией применить Мультиатаку/);
  assert.match(screamer.text,/кубе со стороной 15 футов.*Силы СЛ 11.*2к6.*падает ничком/);
});

test('a replaced local iron cobra prevents adding any new sibling in the same import', t => {
  const { writer, reader } = fixture(t);
  const custom = { ...cobra, text: cobra.text + '\n\nПараметры личной кампании.' };
  writer.importEntries({ schemaVersion: 1, entries: [custom] }, { apply: true });
  assert.throws(() => install(writer, true), { status: 409 });
  assert.deepEqual(lookup(writer, cobra.id).entry, custom);
  assert.throws(() => lookup(reader, scout.id), { status: 404 });
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const readJson = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const previous = validateCatalog(readJson('history/2026-12-09/demon-summon-references-prior'));
const ids = previous.map(card => card.id);
const bundled = bundledCatalog().bundle.entries;
const cards = ['third','fourth'].flatMap(circle => readJson('legacy-2014-' + circle + '-circle-summaries').entries)
  .filter(card => ids.includes(card.id));
const current = validateCatalog({ schemaVersion: 1, entries: cards });
const monster = slug => 'srd51:2014:monster:' + slug;
const concentration = 'srd51:2014:mechanic:concentration';

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  catalog.importEntries({ schemaVersion: 1, entries: [...bundled, ...previous] }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'demon-summon-references');
  return { database, read, rows, update };
}

test('demon choices and concentration follow the existing 2014 rules in both cards', () => {
  const [lesser, greater] = current;
  assert.match(lesser.text, /1–2 даёт 2 демонов.*3–4 даёт 4.*5–6 даёт 8/);
  assert.match(lesser.text, /Дретч .*подходит при любом результате броска.*Квазит .*подходит при 1–2/);
  assert.match(lesser.text, /конкретных демонов выбирает мастер/);
  assert.match(greater.text, /спасается Харизмой/);
  assert.match(greater.text, /остаётся ещё 1к6 раундов или до 0 хитов/);
  assert.match(greater.text, /Врок с опасностью 6 подходит начиная с ячейки 5-го круга/);
  assert.deepEqual(lesser.links, [concentration, monster('dretch'), monster('quasit')]);
  assert.deepEqual(greater.links, [...lesser.links, monster('vrock')]);
  for (const [slug, challenge, hp] of [['dretch','1/4',18],['quasit','1',7],['vrock','6',104]]) {
    const {monster: details} = bundled.find(card => card.id === monster(slug));
    assert.equal(details.type, 'fiend');
    assert.equal(details.challenge, challenge);
    assert.equal(details.hitPoints, hp);
  }
  for (const [index, card] of current.entries()) {
    assert.deepEqual(card.spell, previous[index].spell);
    assert.deepEqual(card.source, previous[index].source);
    assert.match(card.text, /Пока заклинание действует, .*выбрать целью кого-либо внутри/);
    assert.match(card.text, /кровь, использованная для круга, расходуется в конце заклинания/i);
    const [reference] = spellMaterialReferences([card]);
    assert.match(reference.materials.description, /кровью гуманоида/);
    assert.equal(reference.materials.consumption.kind, 'conditional');
    assert.match(reference.materials.consumption.text, /если.*защитный круг/i);
  }
});

test('both existing cards gain internal references with repeatable update and exact rollback', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  for (const card of current) {
    assert.deepEqual(read(card.id).entry, card);
    assert.deepEqual(read(card.id).related.map(related => related.id), card.links);
  }
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a same-ID personal spell or changed fiend rejects the batch without partial updates', t => {
  const { database, rows, update } = fixture(t);
  const rewrite = database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  const [lesser] = previous;
  const manual = {...lesser, text: 'Вымышленная трактовка игрока.'};
  rewrite.run(JSON.stringify(manual), lesser.id);
  const editedSpell = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*summon-lesser-demons/);
  assert.deepEqual(rows(), editedSpell);
  rewrite.run(JSON.stringify(lesser), lesser.id);
  const [quasit] = validateCatalog({ schemaVersion: 1, entries: bundled.filter(card => card.id === monster('quasit')) });
  rewrite.run(JSON.stringify({...quasit, text: 'Личные правила вымышленного призыва.'}), quasit.id);
  const editedFiend = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*quasit/);
  assert.deepEqual(rows(), editedFiend);
});

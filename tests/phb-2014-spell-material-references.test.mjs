import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync} from 'node:fs';
import {validateCatalog} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';
import {catalogWithMaterialReferences, loadReviewedSupplementalMaterials, spellMaterialReferences} from '../server/spell-material-references.mjs';

const directory = new URL('../catalog/', import.meta.url);
const load = name => JSON.parse(read(new URL(name + '.json', directory), 'utf8'));
const witnesses = load('phb-2014-spell-damage').entries;
const packs = readdirSync(directory)
  .filter(name => /^(?:phb|legacy)-2014-.*summaries.*\.json$/.test(name))
  .map(name => load(name.slice(0, -5)));
const cards = packs.flatMap(validateCatalog).filter(card => witnesses[card.id]);
const id = slug => 'phb:2014:spell:' + slug;
const orb = cards.find(card => card.id === id('chromatic-orb'));

test('the 15 material references match the exact installed PHB cards and their evidence', () => {
  const materials = loadReviewedSupplementalMaterials('phb');
  const materialCards = cards.filter(card=>card.spell.components.includes('M'));
  assert.equal(cards.length,42);
  assert.equal(materials.entries.length, 15);
  assert.deepEqual(new Set(materials.entries.map(row=>row.id)),new Set(materialCards.map(card=>card.id)));
  const verified = spellMaterialReferences(cards);
  assert.equal(verified.length,15);
  for (const {catalogId, source} of verified) {
    const witness = witnesses[catalogId];
    assert.equal(source.url,witness.cardSourceUrl,catalogId);
    assert.equal(source.evidenceUrl,witness.evidenceUrl,catalogId);
    assert.equal(source.bodySha256,witness.evidenceSha256,catalogId);
  }
  assert.equal(verified.filter(row=>row.materials.price.kind==='stated').length,1);
  assert.match(verified.find(row=>row.catalogId===orb.id).materials.price.text,/50 зм/);
  const cordon=verified.find(row=>row.catalogId===id('cordon-of-arrows'));
  assert.equal(cordon.materials.consumption.kind,'conditional');
  assert.match(cordon.materials.consumption.text,/уничтожается, когда срабатывает/);
  assert.match(cordon.materials.note,/не при накладывании/);
  assert.match(verified.find(row=>row.catalogId===id('conjure-barrage')).materials.note,/тип урона зависит/);
  assert.match(verified.find(row=>row.catalogId===id('swift-quiver')).materials.note,/заменяются магией/);
});

test('same-ID personal spell variants and unreviewed PHB reference edits receive no inherited materials', () => {
  const raw = read(new URL('phb-2014-spell-material-references.json',directory),'utf8');
  assert.equal(loadReviewedSupplementalMaterials('phb',()=>raw.replaceAll('\n','\r\n')).entries.length,15);
  assert.equal(loadReviewedSupplementalMaterials('phb',()=>raw.replace('50 зм','99 зм')),null);
  for(const entry of [{...orb,text:orb.text+' Личная редакция.'},{...orb,source:{...orb.source,version:'local'}}]) {
    assert.deepEqual(spellMaterialReferences([entry]),[]);
  }
});

test('opt-in lookup displays Orb material facts without changing the catalog or game', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.importEntries({schemaVersion:1,entries:[orb]}, {apply:true});
    const snapshot=store.read(),book=store.spellbook();
    const makeParams=fields=>new URLSearchParams({id:orb.id,...fields});
    const plain=catalogWithMaterialReferences(store.catalog,makeParams(),{lookup:true});
    const {materialReferences,...detailed}=catalogWithMaterialReferences(store.catalog,makeParams({includeMaterials:'1'}),{lookup:true});
    assert.deepEqual(detailed,plain);
    assert.equal(materialReferences.length,1);
    assert.match(materialReferences[0].materials.price.text,/50 зм/);
    assert.equal(materialReferences[0].materials.consumption.kind,'retained');
    assert.deepEqual(store.read(),snapshot);
    assert.deepEqual(store.spellbook(),book);
  } finally {store.close();}
});

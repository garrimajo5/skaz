import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {validateCatalog} from '../server/catalog.mjs';

const read = name => JSON.parse(readFileSync(new URL('../catalog/' + name + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-cave-variants');
const [frog, dwarf, elf] = pack.entries;
const params = id => new URLSearchParams({id});

test('Frozen Sick keeps the ice frog and both Uttolot profiles distinct from their base records', () => {
  const ordinaryFrog = read('srd51-giant-frog').entries.find(entry => entry.id === frog.links[0]);
  const ordinaryBandit = read('srd51-common-npcs').entries.find(entry => entry.id === dwarf.links[0]);
  assert.deepEqual(frog.monster, ordinaryFrog.monster);
  assert.match(frog.text, /невосприимчив к урону холодом/u);
  assert.match(frog.text, /Проглатывание — отдельное действие.*один раз атакует укусом удерживаемую ею цель/u);
  assert.match(frog.text, /не нападать или прекратить начатую атаку/u);
  assert.match(frog.text, /половина максимума хитов или меньше.*СЛ 15.*предложивший этой лягушке мёртвую летучую мышь, получает преимущество/u);
  assert.match(frog.text, /незамеченная лягушка застаёт врасплох/i);
  assert.match(frog.source.url, /#GiantIceFrogs$/);
  for (const entry of [dwarf, elf]) {
    assert.deepEqual(entry.monster, ordinaryBandit.monster);
    assert.match(entry.source.url, /#UttolotBandits$/);
    assert.match(entry.text, /Тёмное зрение 60 футов/u);
    assert.match(entry.text, /как только замечает их.*половина хитов или меньше, он убегает из пещер/u);
  }
  assert.notEqual(dwarf.id, elf.id);
  assert.match(dwarf.text, /Сопротивляется урону ядом и делает спасброски против яда с преимуществом/u);
  assert.doesNotMatch(dwarf.text, /иммунитет|очарования|усыпить/ui);
  assert.match(elf.text, /спасброски против очарования с преимуществом. Магия не может усыпить/u);
  assert.doesNotMatch(elf.text, /ядам?|яд/u);
});

test('protected search and all internal links resolve the three separate cave variants', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({version:store.catalog.previewBundled().version});
    const {campaignId, characterId} = store.read().context;
    const userId = 'synthetic-frozen-sick-cave-owner';
    store.access.apply({action:'bootstrap-owner', userId, displayName:'Synthetic fixture', campaignId, characterId});
    const reader = store.forUser(userId, 'synthetic-cave-review');
    const before = reader.read();
    store.catalog.importEntries(pack, {apply:true, withBundledLinks:true});
    assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 3);
    for (const entry of validateCatalog(pack)) {
      const detail = reader.catalog.lookup(params(entry.id));
      assert.deepEqual(detail.entry, entry);
      assert.deepEqual(detail.related.map(link => link.id).sort(), [...entry.links].sort());
      for (const q of Object.values(entry.name)) {
        const results = reader.catalog.search(new URLSearchParams({q, kind:'monster'}));
        assert.ok(results.entries.some(row => row.id === entry.id));
      }
    }
    assert.equal(new Set(pack.entries.flatMap(entry => entry.links)).size, 11);
    assert.deepEqual(reader.read(), before);
  } finally { store.close(); }
});

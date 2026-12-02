import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'mirror-of-life-trapping', pages: [230, 231], rarity: 'very-rare'},
  {slug: 'portable-hole', pages: [233], rarity: 'rare'}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  assert.equal(bundle.entries.length, 1);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [mirror, hole] = records.map(record => record.entry);

test('the 2014 mirror distinguishes capture, communication and each kind of escape', () => {
  assert.match(mirror.text, /КД 11, 10 хитов и уязвимость к дробящему урону.*При 0 хитов оно разбивается/u);
  assert.match(mirror.text, /вертикальную поверхность.*5 футов.*командное слово действием.*Повтори команду действием/u);
  assert.match(mirror.text, /30 футов.*собственное отражение.*спасбросок Харизмы СЛ 15.*Активировавший зеркало не совершает.*преимущество.*Конструкты автоматически преуспевают.*12 внепространственных ячеек/u);
  assert.match(mirror.text, /видимость 10 футами.*не стареют.*еде, питье или сне.*магии, позволяющей путешествовать между планами/u);
  assert.match(mirror.text, /освобождает одного случайного пленника.*в пределах видимости зеркала, лицом от него.*разбивается, все пленники.*рядом с зеркалом/u);
  assert.match(mirror.text, /имя пленника или номер его ячейки.*можете общаться.*Второе командное слово действием.*со своим имуществом.*ближайшем к зеркалу свободном месте/u);
});

test('the 2014 portable hole distinguishes an open exit, a closed check and the one-way gate', () => {
  assert.match(hole.text, /круг диаметром 6 футов.*действием.*твёрдой поверхности.*глубиной 10 футов.*другом плане.*не образует сквозного прохода.*открытой дыры можно вылезти/isu);
  assert.match(hole.text, /сложи.*предметы внутри остаются в полости.*почти ничего не весит/u);
  assert.match(hole.text, /закрытой дыры.*действием.*проверке Силы СЛ 10.*в пределах 5 футов.*до 10 минут.*начинает задыхаться/u);
  assert.match(hole.text, /оба предмета сразу уничтожаются.*Астральный план.*10 футов.*в случайное место.*односторонние.*больше не открываются/u);
  assert.deepEqual(hole.links, ['srd51:2014:item:bag-of-holding', 'srd51:2014:item:handy-haversack']);
});

test('the two sourced items can be imported individually and carried without applying effects', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {baseline, dependents} = withoutCatalogRecords(bundle, records.map(({entry}) => entry));
    store.catalog.importEntries(baseline, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, records.length + dependents.length);

    for (const {slug, bundle: single, entry, pages, rarity} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.equal(entry.ruleset, '5e-2014');
      assert.deepEqual(entry.item, {type: 'wondrous', rarity, attunement: false});
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());

      for (const q of [entry.name.ru, entry.name.en]) {
        assert.deepEqual(store.catalog.search(new URLSearchParams({kind: 'item', q, rarity})).entries.map(row => row.id), [entry.id]);
      }
      const add = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, dependents.length);
    assert.deepEqual(store.read().state, before.state);
    assert.ok(store.inventory().entries.every(row => row.chargeCounts === undefined && row.quantity === 1));

    restored.importActive({mutationId: randomUUID(), expectedRevision: restored.read().revision,
      destination: 'new-campaign', file: store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
    assert.deepEqual(restored.read().state, before.state);
  } finally {
    store.close();
    restored.close();
  }
});

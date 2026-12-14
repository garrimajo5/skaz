import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-rooms.json', import.meta.url), 'utf8'));
const [noise, rescue, dorm] = validateCatalog(pack);
const lookup = (reader, id) => reader.catalog.lookup(new URLSearchParams({ id }));

test('the ordinary guards move on noise above a whisper in either chamber', () => {
  assert.match(noise.source.url, /#S1EntranceChamber$/u);
  assert.match(noise.text, /громче шёпота.*S1 или.*S2.*доспехи из S3 идут проверить шум/u);
  assert.match(noise.text, /Обычно в S3 их двое.*их может не оказаться/u);
  assert.match(noise.text, /умеет читать на драконьем.*за несколько минут/u);
  assert.match(noise.text, /Интеллекта \(Расследование\) СЛ 10.*осмотре песка возле сундуков.*Мудрости \(Внимательность\) СЛ 12/u);
  assert.match(noise.text, /следов обуви дварфьего размера и две человеческого.*Для мастера: первые оставили Ургон и Орво/u);
});

test('the rescue and the dorm distinguish successful examination, time and passive observation', () => {
  assert.match(rescue.source.url, /#S3AnimatedArmorLaboratory$/u);
  assert.match(rescue.text, /опутан и сам выбраться не может.*Мудрости \(Внимательность\) СЛ 12/u);
  assert.match(rescue.text, /за 10 минут.*вместе, время сокращается пропорционально.*зомби сразу атакует/u);
  assert.match(dorm.source.url, /#S8RuinedDorm$/u);
  assert.match(dorm.text, /пол считается труднопроходимой местностью.*пассивной Мудростью \(Внимательность\) 12 или выше.*не распознаёт/u);
  assert.match(dorm.text, /обыскивает завал.*Мудрости \(Внимательность\) СЛ 14.*целое эйорианское одеяние/u);
});

test('the protected reference returns the exact three room cards with twelve links and no game write', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-salsvault-room-reader';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-salsvault-rooms-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 12);
    for (const card of [noise, rescue, dorm]) {
      const detail = lookup(reader, card.id);
      assert.deepEqual(detail.entry, card);
      assert.deepEqual(detail.related.map(link => link.id).sort(), [...card.links].sort());
      for (const q of Object.values(card.name)) {
        const results = reader.catalog.search(new URLSearchParams({ q, kind: card.kind, mechanicCategory: 'exploration' }));
        assert.ok(results.entries.some(row => row.id === card.id));
      }
    }
    assert.deepEqual(reader.read(), before);
  } finally {
    store.close();
  }
});

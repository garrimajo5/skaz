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
    total: 169, installed: 159, readyToAdd: 4, unresolved: ['Banshee', 'Cyclops', 'Nothic', 'Spectator', 'Twig Blight', 'Yeti'],
  });
  const generated = JSON.parse(readFileSync(output, 'utf8'));
  assert.deepEqual(generated.entries.map(entry => entry.id).sort(), [
    'legacy:2014:monster:allosaurus', 'legacy:2014:monster:ankylosaurus', 'legacy:2014:monster:flameskull', 'legacy:2014:monster:pteranodon',
  ]);
  assert.equal(catalog.importEntries(generated, { apply: true }).added, 4);
  assert.equal(catalog.importEntries(generated, { apply: true }).unchanged, 4);
  const current = execFileSync(process.execPath, [script, dbPath], { encoding: 'utf8' });
  assert.equal(JSON.parse(current).installed, 163);
  assert.deepEqual(store.read(), initial);
});

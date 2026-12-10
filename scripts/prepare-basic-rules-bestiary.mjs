import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const [database, ...options] = process.argv.slice(2);
if (!database || (options.length && (options.length !== 2 || options[0] !== '--prepare'))) {
  throw new Error('Использование: node scripts/prepare-basic-rules-bestiary.mjs DB [--prepare OUTPUT_JSON]');
}

const registry = JSON.parse(readFileSync(new URL('../catalog/basic-rules-2014-bestiary.json', import.meta.url), 'utf8'));
const normalize = name => name.normalize('NFKC').toLowerCase().replace(/\u2019/g, "'").replace(/\s+/gu, ' ').trim();

function identity(name, size, type) {
  return JSON.stringify([normalize(name), size, type]);
}

function monsterIdentity(entry) {
  return identity(entry.name.en, entry.monster.size, entry.monster.type);
}

const printed = new Map(registry.entries.map(row => [identity(row.name, row.size, row.type), row]));
assert.equal(printed.size, 169, 'Неверное число уникальных статблоков');

const official = [...bundledCatalog().bundle.entries, ...reviewedSupplementalReferences()];
const available = new Map(official.filter(entry => entry.kind === 'monster').map(entry => [monsterIdentity(entry), entry]));
const db = new DatabaseSync(database, { readOnly: true });

try {
  db.exec('PRAGMA query_only=ON; BEGIN;');
  const stored = new Map(db.prepare('SELECT id, entry_json FROM catalog_entries').all().map(row => [row.id, JSON.parse(row.entry_json)]));
  const reviewed = [...stored.values()].filter(isReviewedCatalogEntry);
  const known = new Set(reviewed.map(entry => entry.id));
  const visible = new Set(reviewed.filter(entry => entry.kind === 'monster').map(monsterIdentity));

  const missing = [...printed].filter(([key]) => !visible.has(key));
  const candidates = missing.flatMap(([key]) => available.has(key) ? [available.get(key)] : []);
  assert.ok(candidates.every(entry => !stored.has(entry.id)), 'Один из подготовленных ID уже занят другой записью');

  const pack = { schemaVersion: 1, entries: candidates };
  const clean = candidates.length ? validateCatalog(pack) : [];
  assert.ok(clean.every(isReviewedCatalogEntry), 'Готовая карточка должна совпадать с проверенной записью');
  const additionIds = new Set(clean.map(entry => entry.id));
  const missingLinks = [...new Set(clean.flatMap(entry => entry.links).filter(id => !known.has(id) && !additionIds.has(id)))];
  assert.deepEqual(missingLinks, [], 'Не найдены проверенные связи');
  db.exec('COMMIT;');

  const report = {
    total: printed.size,
    installed: printed.size - missing.length,
    readyToAdd: clean.length,
    unresolved: missing.filter(([key]) => !available.has(key)).map(([, row]) => row.name),
  };
  if (options.length) {
    assert.ok(clean.length, 'Все подготовленные карточки уже установлены');
    writeFileSync(options[1], JSON.stringify({ ...pack, entries: clean }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify(report));
} finally {
  db.close();
}

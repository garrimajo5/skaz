import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { validateCharacterSheet } from '../server/character-sheet.mjs';
import { verifyFeatCounters } from '../server/class-feats.mjs';
import { openStore } from '../server/store.mjs';
import { validateTransfer } from '../server/transfer.mjs';

const counter = { id: 'my-original-breath', name: 'Выдох', current: 0, max: 1 };
const manual = { ruleset: '5e-2014', ancestry: 'Драконорождённый', className: 'Воин', subclass: '', level: 4, counters: [counter] };
const dragonbornBreath = { source: 'phb-2014-dragonborn', counterId: counter.id };
const bound = { ...manual, dragonbornBreath };
const command = store => {
  const { revision, context } = store.read();
  return { mutationId: randomUUID(), expectedRevision: revision, characterId: context.characterId };
};

test('an explicit source preserves the existing resource identity and rejects unknown or missing bindings', () => {
  assert.deepEqual(validateCharacterSheet(manual), manual);
  assert.deepEqual(validateCharacterSheet(bound), bound);
  assert.throws(() => validateCharacterSheet({ ...bound, dragonbornBreath: { ...dragonbornBreath, source: 'motm' } }), { status: 422 });
  assert.throws(() => validateCharacterSheet({ ...bound, counters: [] }), { status: 422 });
  assert.throws(() => verifyFeatCounters({ resources: [{ counterId: counter.id }] }, null, bound), { status: 422 });
  assert.throws(() => verifyFeatCounters(null, { slotBindings: [{ counterId: counter.id }] }, bound), { status: 422 });
});

test('the compatible runtime retains existing evidence but cannot activate or import a new binding', t => {
  const folder = mkdtempSync(join(tmpdir(), 'skaz-dragonborn-breath-'));
  const filename = join(folder, 'game.sqlite');
  const store = openStore(filename);
  t.after(() => {
    store.close();
    rmSync(folder, { recursive: true, force: true });
  });
  store.saveCharacterSheet({ ...command(store), sheet: manual });
  const before = store.read();
  assert.throws(() => store.saveCharacterSheet({ ...command(store), sheet: bound }), { status: 409 });
  assert.deepEqual(store.read(), before);

  // Simulate a sheet saved by the newer runtime before falling back to this reader.
  const database = new DatabaseSync(filename);
  try {
    database.prepare('UPDATE character_sheets SET sheet_json=? WHERE character_id=?')
      .run(JSON.stringify(bound), before.context.characterId);
  } finally { database.close(); }

  assert.deepEqual(store.read().characterSheet, bound);
  const renamed = { ...manual, counters: [{ ...counter, name: 'Медный выдох' }] };
  store.saveCharacterSheet({ ...command(store), sheet: renamed });
  assert.deepEqual(store.read().characterSheet, { ...renamed, dragonbornBreath });
  assert.throws(() => store.saveCharacterSheet({ ...command(store), sheet: { ...renamed, counters: [] } }), { status: 409 });
  const file = store.exportActive(17);
  assert.deepEqual(validateTransfer(file).characterSheet, { ...renamed, dragonbornBreath });
  assert.throws(() => store.exportActive(16), { status: 409 });
  const older = { ...file, schemaVersion: 16 };
  delete older.characterBiography;
  assert.throws(() => validateTransfer(older), { status: 422 });
  const { mutationId, expectedRevision } = command(store);
  assert.throws(() => store.importActive({ mutationId, expectedRevision, destination: 'new-campaign', file }), { status: 403 });
});

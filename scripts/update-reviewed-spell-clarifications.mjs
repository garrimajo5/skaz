// Run against an explicit database during the protected release procedure.
import { readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isKnownBundledUpgrade, validateCatalog } from '../server/catalog.mjs';

export const spellIds = [
  'srd51:2014:spell:detect-magic',
  'srd51:2014:spell:scrying',
];

export function updateReviewedSpellClarifications(database, mode) {
  if (!['--preview', '--apply', '--rollback'].includes(mode)) throw new Error('Invalid update mode');

  const { bundle, upgrades } = bundledCatalog();
  const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
  const selected = catalog => validateCatalog({ schemaVersion: 1, entries: catalog.entries.filter(entry => spellIds.includes(entry.id)) });
  const previousCards = selected(prior);
  const targets = selected(bundle).map(next => {
    const previous = previousCards.find(entry => entry.id === next.id);
    if (!isKnownBundledUpgrade(previous, next, upgrades)) throw new Error('Missing reviewed version pair for ' + next.id);
    return mode === '--rollback' ? { from: next, to: previous } : { from: previous, to: next };
  });
  if (targets.length !== spellIds.length) throw new Error('Missing bundled spell card');

  database.exec('BEGIN IMMEDIATE');
  try {
    const read = database.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
    const write = database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
    const pending = targets.filter(({from, to}) => {
      const row = read.get(to.id);
      if (!row) throw new Error('Missing installed spell ' + to.id);
      if (row.entry_json === JSON.stringify(to)) return false;
      if (row.entry_json !== JSON.stringify(from)) throw new Error('Unreviewed version of ' + to.id);
      return true;
    });
    if (mode !== '--preview') {
      for (const {to} of pending) {
        if (write.run(JSON.stringify(to), to.id).changes !== 1) throw new Error('Unable to update ' + to.id);
      }
    }
    database.exec('COMMIT');
    return {mode, pending: pending.map(({to}) => to.id), changed: mode === '--preview' ? 0 : pending.length};
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [filename, mode, ...rest] = process.argv.slice(2);
  if (!filename || rest.length || !['--preview', '--apply', '--rollback'].includes(mode)) {
    throw new Error('Usage: node scripts/update-reviewed-spell-clarifications.mjs DATABASE --preview|--apply|--rollback');
  }
  if (!statSync(filename).isFile()) throw new Error('Use an existing SQLite file');
  const database = new DatabaseSync(filename);
  try {
    console.log(JSON.stringify(updateReviewedSpellClarifications(database, mode)));
  } finally {
    database.close();
  }
}

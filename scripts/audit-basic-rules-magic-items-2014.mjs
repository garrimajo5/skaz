import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { isReviewedCatalogEntry } from '../server/catalog.mjs';

const inventory = JSON.parse(readFileSync(new URL('../catalog/basic-rules-2014-magic-items.json', import.meta.url), 'utf8'));

export function auditBasicRulesMagicItems(database) {
  const installed = new Set(database.prepare('SELECT entry_json FROM catalog_entries').all()
    .map(row => JSON.parse(row.entry_json))
    .filter(card => (card.kind === 'item' || card.kind === 'artifact') && isReviewedCatalogEntry(card))
    .map(({ id }) => id));
  const missing = inventory.entries.flatMap(({ anchor, name, cards }) => {
    const ids = cards.filter(id => !installed.has(id));
    return ids.length ? [{ anchor, name, ids }] : [];
  });
  const expectedCards = new Set(inventory.entries.flatMap(({ cards }) => cards));
  return {
    headings: inventory.entries.length,
    completeHeadings: inventory.entries.length - missing.length,
    cards: expectedCards.size,
    installedCards: [...expectedCards].filter(id => installed.has(id)).length,
    missing,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [filename, ...extra] = process.argv.slice(2);
  if (!filename || extra.length) throw new Error('Использование: node scripts/audit-basic-rules-magic-items-2014.mjs DB');
  const database = new DatabaseSync(filename, { readOnly: true });
  try {
    database.exec('PRAGMA query_only=ON');
    console.log(JSON.stringify(auditBasicRulesMagicItems(database)));
  } finally {
    database.close();
  }
}

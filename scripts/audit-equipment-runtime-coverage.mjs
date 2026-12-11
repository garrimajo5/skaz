import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry } from '../server/catalog.mjs';

const guideBySection = {
  'Mounts and Other Animals': 'mounts-and-other-animals',
  'Tack, Harness, and Drawn Vehicles': 'tack-and-drawn-vehicles',
  'Waterborne Vehicles': 'waterborne-vehicles',
  'Trade Goods': 'trade-goods',
  'Lifestyle Expenses': 'lifestyle-expenses',
  'Food, Drink, and Lodging': 'food-drink-and-lodging',
  Services: 'services',
};
const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));

export function equipmentSnapshot() {
  return new Map([...bundledCatalog().bundle.entries, ...reviewedSupplementalReferences()].map(entry => [entry.id, entry]));
}

function verified(lookup, id, kind) {
  const entry = lookup(id);
  return entry?.id === id && entry.kind === kind && isReviewedCatalogEntry(entry);
}

export function auditEquipmentCoverage(lookup) {
  const primary = read('equipment-identity-reconciliation.json').records.map(row => ({
    observationId: row.observationId,
    source: row.primarySource,
    id: row.proposedCanonicalId,
    coverage: verified(lookup, row.proposedCanonicalId, 'item') ? 'individual' : 'missing',
  }));
  const sourceRows = read('equipment-unit-proposals-2014.json').records;
  // Section-level coverage was reviewed against this exact set of source rows.
  const sourceSha = createHash('sha256').update(JSON.stringify(sourceRows)).digest('hex');
  if (sourceSha !== 'eaa264760caa229b7556145687285dfc63f89e1efbdea6dd329f102c59e3bb05') {
    throw new Error('Review guide coverage against the changed equipment source rows');
  }
  const additional = sourceRows.map(row => {
    const id = row.proposedUnitId;
    const guide = guideBySection[row.sourceSection];
    const guideId = guide && 'srd51:2014:mechanic:' + guide;
    const coverage = verified(lookup, id, 'item') ? 'individual' :
      guideId && verified(lookup, guideId, 'mechanic') ? 'guide' : 'missing';
    return {observationId:row.observationId, kind:row.unitKind, id,
      ...(coverage === 'guide' ? {guideId} : {}), coverage};
  });
  const result = rows => ({
    observations: rows.length,
    individual: rows.filter(row => row.coverage === 'individual').length,
    guide: rows.filter(row => row.coverage === 'guide').length,
    missing: rows.filter(row => row.coverage === 'missing').map(({id}) => id),
  });
  return {primary:result(primary), additional:result(additional), rows:{primary,additional}};
}

function main() {
  const {values} = parseArgs({options:{database:{type:'string'},details:{type:'boolean'}}});
  const database = values.database && new DatabaseSync(values.database, {readOnly:true});
  try {
    const stmt = database?.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
    const entries = stmt ? null : equipmentSnapshot();
    const lookup = stmt ? id => {
      const row = stmt.get(id);
      return row && JSON.parse(row.entry_json);
    } : id => entries.get(id);
    const {rows, ...summary} = auditEquipmentCoverage(lookup);
    console.log(JSON.stringify({basis:stmt?'database-copy':'reviewed-registry',...summary,...(values.details?{rows}:{})},null,2));
    if (summary.primary.missing.length || summary.additional.missing.length) process.exitCode = 1;
  } finally {
    database?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

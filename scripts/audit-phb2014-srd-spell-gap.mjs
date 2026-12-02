import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { compareNames, normalizeName } from './audit-dndsu-names.mjs';

const sourceId = '102';
const digest = value => createHash('sha256').update(value).digest('hex');
const isSrdSpell = row => row.kind === 'spell' && row.ruleset === '5e-2014' &&
  row.id.startsWith('srd51:2014:spell:') && row.source.usage === 'cc-by-4.0';

export function phbSpellOverlap({ scope, metadata, phb, aliases, entries }) {
  const observations = scope.records.filter(row => row.section === 'spells' && row.sourceIds.includes(sourceId));
  const metadataRows = metadata.records.filter(row => row.sourceIds.includes(sourceId));
  const spellFields = new Map(metadataRows.map(row => [row.pageId, row.fields]));
  const publisherCards = new Map(Object.entries(phb.matchedObservationCards));
  const ids = new Set(observations.map(row => row.id));
  if (phb.sourceId !== sourceId || ids.size !== observations.length ||
      metadataRows.length !== ids.size || spellFields.size !== ids.size || publisherCards.size !== ids.size ||
      [...ids].some(id => !spellFields.has(id) || !publisherCards.has(id)) ||
      new Set(publisherCards.values()).size !== publisherCards.size) {
    throw new Error('The PHB observations, checked metadata and digital card IDs must refer to the same set');
  }

  const spells = entries.filter(isSrdSpell);
  const bundledIds = new Set(spells.map(row => row.id));
  if (bundledIds.size !== spells.length) throw new Error('Duplicate spell IDs in the bundled SRD');
  const namesById = new Map(spells.map(row => [row.id, row.name.en]));
  const urls = new Set(observations.map(row => row.url));
  const namedMatches = compareNames(observations.map(row => ({ id: row.id, en: row.names.en, url: row.url })),
    spells, aliases.filter(row => urls.has(row.url)));
  const publisherPairs = new Map(phb.additionalDigitalRows.map(row => [row.namedObservationId, row.genericCard.name]));
  if (publisherPairs.size !== phb.additionalDigitalRows.length ||
      phb.additionalDigitalRows.some(row => publisherCards.get(row.namedObservationId) !== row.namedCard.cardUrl)) {
    throw new Error('The paired named card must keep its checked observation and publisher address');
  }
  const aliasCandidates = [];
  const open = [];
  const represented = new Set();
  let normalizedTitleMatches = 0;
  for (const row of namedMatches) {
    const { level } = spellFields.get(row.id);
    if (!Number.isInteger(level) || level < 0 || level > 9) throw new Error('Invalid observed spell level: ' + row.id);
    const cardUrl = publisherCards.get(row.id);
    const [candidate] = row.candidateIds;
    if (row.status === 'name-match') {
      normalizedTitleMatches += 1;
      represented.add(candidate);
    } else if (row.status === 'alias-candidate' && row.candidateIds.length === 1) {
      const expectedGenericName = publisherPairs.get(row.id);
      if (expectedGenericName && normalizeName(expectedGenericName) !== normalizeName(namesById.get(candidate))) {
        throw new Error('The publisher pair conflicts with the catalog name reference: ' + row.id);
      }
      aliasCandidates.push({
        observationId: row.id, name: row.en, cardUrl, srdId: candidate, srdName: namesById.get(candidate),
        nameEvidence: expectedGenericName ? 'publisher-pair-and-catalog-reference' : 'catalog-reference-only',
        rulesIdentityEstablished: false,
      });
      represented.add(candidate);
    } else {
      open.push({ observationId: row.id, name: row.en, cardUrl, level, candidateIds: row.candidateIds,
        status: row.candidateIds.length ? 'needs-name-disambiguation' : 'no-bundled-srd-name-reference' });
    }
  }

  open.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, 'en'));
  const spellIdentity = spells.map(row => [row.id, row.name.en, row.source.url]).sort((a, b) => a[0].localeCompare(b[0], 'en'));
  return {
    sourceId, approvedDenominator: null, fullRulesCompared: false,
    status: 'bundled-srd-name-evidence-only',
    counts: {
      phbObservations: observations.length,
      bundledSrdSpells: spells.length,
      normalizedTitleMatches,
      checkedNameReferences: aliasCandidates.length,
      distinctSrdCardsReferenced: represented.size,
      needsReview: open.length,
    },
    bundledSrdIdentitySha256: digest(JSON.stringify(spellIdentity)),
    aliasCandidates, open,
    openByLevel: Array.from({ length: 10 }, (_, level) => open.filter(row => row.level === level).length),
    namedPublisherTextReusePermission: 'not-established',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sourceFiles = {
    scope: 'catalog/scope-register-2014.json',
    metadata: 'catalog/dndsu-spell-index-metadata.json',
    phb: 'catalog/d07-phb2014-complete-spell-index.json',
    aliases: 'catalog/dndsu-name-aliases.json',
  };
  const raw = Object.entries(sourceFiles).map(([field, file]) => [
    field, file, readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
  ]);
  const sources = Object.fromEntries(raw.map(([field, , contents]) => [field, JSON.parse(contents)]));
  const inputSha256 = Object.fromEntries(raw.map(([, file, contents]) => [file, digest(contents)]));
  const result = phbSpellOverlap({ ...sources, entries: bundledCatalog().bundle.entries });
  const output = process.argv[2] ?? 'catalog/d07-phb2014-srd-spell-gap.json';
  writeFileSync(output, JSON.stringify({ schemaVersion: 1, inputSha256, ...result }, null, 2) + '\n');
  process.stdout.write(JSON.stringify(result.counts) + '\n');
}

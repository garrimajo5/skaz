import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const inventoryPath = new URL('../../../catalog/eepc-spell-inventory-2014.json', import.meta.url);
const digitalPath = new URL('../../../catalog/xge-eepc-spell-locators-2014.json', import.meta.url);
const gapPath = new URL('../../../catalog/spell-catalog-gap-2014.json', import.meta.url);
const ruleset = '5e-2014';
const publisherSource = {
  id: 'eepc-pdf-2016',
  title: 'Elemental Evil Player’s Companion',
  url: 'https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf',
  sha256: 'ff0290fc0252de6df7d4e24b31ccdf9f17baae88bd68bef397dcc923c55b70d0',
};

function readPinned(path, expectedHash, read) {
  const raw = read(path, 'utf8').replaceAll('\r\n', '\n');
  if (createHash('sha256').update(raw).digest('hex') !== expectedHash) {
    throw new Error('Unreviewed source: ' + path.pathname);
  }
  return JSON.parse(raw);
}

// Evidence for the next #77 package. No runtime import or publication of rules text.
export function reviewedEepcPublisherLinks(read = readFileSync) {
  const inventory = readPinned(inventoryPath,
    '157c22d98ca38eec8f3139f76f8bb630490163877b61e09ea416847523910a88', read);
  const digital = readPinned(digitalPath,
    '5e154d05ba627546739b6b2a2c2fe6e29b691bf9f5a7c6273b02b62a3b906f17', read);
  const gap = readPinned(gapPath,
    '015b4424ae1d347e661aa7a941c7ab814d83814bb3aff2b3a5afdbcc88864f28', read);
  const edition = inventory.publisherSources.find(row => row.id === 'ee2016');
  const previous = inventory.publisherSources.find(row => row.id === 'ee2015');
  const indexed = digital.records.filter(row => Number.isInteger(row.eepcIndexPage));
  const open = gap.missing.filter(row => typeof row.openPublisherPdf === 'string');
  if (inventory.ruleset !== ruleset || gap.ruleset !== ruleset ||
      edition?.url !== publisherSource.url || edition?.sha256 !== publisherSource.sha256 ||
      inventory.records.length !== 43 || indexed.length !== 43 || open.length !== 43) {
    throw new Error('Unexpected public source scope');
  }

  const gapById = new Map(open.map(row => [row.id, row]));
  const digitalById = new Map(indexed.map(row => [row.observationId, row]));
  const links = inventory.records.map(spell => {
    const id = spell.observationId;
    const sourceRow = gapById.get(id);
    const digitalRow = digitalById.get(id);
    const page = spell.pdfPages.ee2016;
    if (!sourceRow || !digitalRow || sourceRow.en !== spell.observedName || sourceRow.level !== spell.level ||
        sourceRow.publisher?.url !== digitalRow.cardUrl || sourceRow.publisher?.sourceId !== '109' ||
        sourceRow.openPublisherPdf !== previous.url + '#page=' + spell.pdfPages.ee2015 ||
        !Number.isInteger(page) || page < 15 || page > 24) {
      throw new Error('Unmatched publisher record: ' + id);
    }
    return {
      referenceId: publisherSource.id + '/' + id,
      name: {ru: sourceRow.ru, en: spell.observedName},
      level: spell.level,
      ruleset,
      source: {id: publisherSource.id, title: publisherSource.title, url: publisherSource.url + '#page=' + page},
    };
  });
  if (new Set(links.map(link => link.referenceId)).size !== 43) throw new Error('Duplicate spell reference');
  return links;
}

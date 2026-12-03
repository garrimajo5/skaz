import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const title = 'Xanathar’s Guide to Everything';
const sourceId = 'xge-2017';
const ruleset = '5e-2014';
const publisherUrl = /^https:\/\/www\.dndbeyond\.com\/spells\/[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const foldName = name => name.toLowerCase().replaceAll('’', "'");

function readPinned(name, expectedHash, read) {
  const raw = read(new URL('../../../catalog/' + name + '.json', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  if (createHash('sha256').update(raw).digest('hex') !== expectedHash) {
    throw new Error('Unreviewed source: ' + name);
  }
  return JSON.parse(raw);
}

// Evidence for the next #77 package. Digital pointers only.
export function reviewedXgePublisherLinks(read = readFileSync) {
  const digital = readPinned('xge-eepc-spell-locators-2014',
    '5e154d05ba627546739b6b2a2c2fe6e29b691bf9f5a7c6273b02b62a3b906f17', read);
  const gap = readPinned('spell-catalog-gap-2014',
    '015b4424ae1d347e661aa7a941c7ab814d83814bb3aff2b3a5afdbcc88864f28', read);
  if (gap.ruleset !== ruleset || digital.filters.xge.value !== '27' || digital.records.length !== 95 ||
      digital.counts.eepcRows !== 43 || digital.counts.sharedDigitalUrls !== 43) {
    throw new Error('Unexpected XGE index scope');
  }

  const gapById = new Map(gap.missing.map(row => [row.id, row]));
  const links = digital.records.filter(row => row.eepcIndexPage === null).map(row => {
    const match = gapById.get(row.observationId);
    if (!match || match.openPublisherPdf || match.publisher?.sourceId !== '109' ||
        foldName(match.en) !== foldName(row.digitalName) || match.publisher.url !== row.cardUrl ||
        !row.originalSourceIds.includes('109') || !publisherUrl.test(row.cardUrl)) {
      throw new Error('Unmatched XGE pointer: ' + row.observationId);
    }
    return {
      referenceId: sourceId + '/' + row.observationId,
      name: {ru: match.ru, en: row.digitalName},
      level: match.level,
      ruleset,
      source: {id: sourceId, title, url: row.cardUrl},
    };
  });

  if (links.length !== 52 || new Set(links.map(link => link.referenceId)).size !== 52 ||
      new Set(links.map(link => link.source.url)).size !== 52) {
    throw new Error('Missing or duplicated XGE pointer');
  }
  return links;
}

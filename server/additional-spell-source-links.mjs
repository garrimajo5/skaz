import {readFileSync} from 'node:fs';
import {readPinnedCatalogJson as readPinned} from './catalog-evidence.mjs';

const ruleset = '5e-2014';
const publisherSpellUrl = /^https:\/\/www\.dndbeyond\.com\/spells\/[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const gapHash = '015b4424ae1d347e661aa7a941c7ab814d83814bb3aff2b3a5afdbcc88864f28';
const releaseLinksHash = '56b7f801ea2914659aeb66a2ce8c7e66ed65524fe15bd3a3917801db60d8a4bf';

const books = [
  ['112', 'ravnica', 'Guildmasters’ Guide to Ravnica', 1, 'ravnica-encode-thoughts-boundary',
    '884308c6abf7e5727abf156b33f2c91ca04a2bec9bc945dcb1c826b34de8bea8'],
  ['115', 'acquisitions-incorporated', 'Acquisitions Incorporated', 7, 'acquisitions-spell-index',
    '66c1fc9826f99729854d069e8a6b8d5571cf093a4dfaca45ee227b2018a3f364'],
  ['116', 'wildemount', 'Explorer’s Guide to Wildemount', 15, 'wildemount-dunamancy-locators',
    'a6944b12822fa0de0eafe81a086a288437c41ecf5570ed964c030dc4e30e7719'],
  ['117', 'tashas-cauldron', 'Tasha’s Cauldron of Everything', 21, 'tasha-scag-spell-boundary',
    'd80872bf075e532c5261841ddb012b5b606e882b50071f800fa55188a1b29341'],
  ['120', 'rime-of-the-frostmaiden', 'Icewind Dale: Rime of the Frostmaiden', 2, 'rime-spell-magen-boundary',
    '5923fce1c16e22b6b7d573dbf7c205cd3e370cfa7cae303269cd9296d4f215ce'],
  ['152', 'fizbans-treasury', 'Fizban’s Treasury of Dragons', 7, 'fizban-spell-playtest-boundary',
    '4ccd5b07a856b867fbb3b3a855dc5ecd01dd370e77ad229c6b1c5bc03d143d0a'],
  ['153', 'lost-laboratory-kwalish', 'Lost Laboratory of Kwalish', 3, 'kwalish-spell-source-boundary',
    'b4274acb52d4cd8ef66ebf1441c40e1ca07cbeec2dcfb6cba9eb98311c70a77c'],
  ['155', 'strixhaven', 'Strixhaven: A Curriculum of Chaos', 5, 'strixhaven-spell-index',
    'bbcc53d8acb9e6a01719e922d83f64fe0d8f2ff50fc6472f1e706d56366e831c'],
  ['160', 'spelljammer', 'Spelljammer: Adventures in Space', 2, 'spelljammer-spell-source',
    '67e13711956133e1d76f21d5424029a96e584ba4ebfdbee35cef4f7d8af2d556'],
  ['205', 'planescape', 'Planescape: Adventures in the Multiverse', 2, 'planescape-spell-source',
    '6eb241f4c5b89d9e6ab65df8d37cc337ed2534b2c9efba5861b5641c073adfc6'],
  ['207', 'book-of-many-things', 'The Book of Many Things', 3, 'many-things-spell-boundary',
    '393c3e41eb28fcaa7b2a314fa29c78d69daaf9807848d23942e31c3eb03ad199'],
].map(([publisherId, id, title, size, report, sha256]) => ({
  publisherId, source: Object.freeze({id, title, ruleset}), size, report, sha256,
}));

export const additionalSpellSources = Object.freeze(books.map(book => book.source));

const tashaAlternateStoreBooks = new Map([
  ['https://marketplace.dndbeyond.com/category/SRC-00013', 'Sword Coast Adventurer’s Guide'],
  ['https://marketplace.dndbeyond.com/category/icewind-dale-rime-of-the-frostmaiden', 'Icewind Dale: Rime of the Frostmaiden'],
]);

const foldName = name => name.trim().toLowerCase().replace(/['’]/g, '');

export function reviewedAdditionalSpellLinks(sourceId, read = readFileSync) {
  const book = books.find(row => row.source.id === sourceId);
  if (!book) throw Error('Unknown spell publication: ' + sourceId);
  const gap = readPinned('spell-catalog-gap-2014', gapHash, read);
  const report = readPinned('d07-' + book.report + '-2014', book.sha256, read);
  const rows = report.spells ?? [report.spell];
  const missing = gap.missing.filter(row => row.publisher?.sourceId === book.publisherId);
  if (report.rulesetCandidate !== ruleset || report.sourceId !== book.publisherId ||
      gap.ruleset !== ruleset || missing.length !== book.size || rows.length !== book.size) {
    throw Error('Unexpected spell scope: ' + book.source.id);
  }

  const evidence = new Map(rows.map(row => [row.observationId, row]));
  const releaseCards = sourceId === 'wildemount'
    ? readPinned('d07-wildemount-release-spell-links-2014', releaseLinksHash, read).spells
    : [];
  const releaseEvidence = new Map(releaseCards.map(row => [row.observationId, row]));
  const links = missing.map(row => {
    const direct = evidence.get(row.id);
    const directUrl = direct?.cardUrl || direct?.editorialCardUrl;
    const card = directUrl ? direct : releaseEvidence.get(row.id);
    const url = directUrl || card?.cardUrl;
    if (!direct || !card || foldName(row.en) !== foldName(card.observationName ?? card.name) ||
        row.openPublisherPdf || url !== row.publisher.url || !publisherSpellUrl.test(url) ||
        !Number.isInteger(row.level) || row.level < 0 || row.level > 9) {
      throw Error('Unmatched publisher pointer: ' + row.id);
    }
    const source = {id: book.source.id, title: book.source.title, url};
    const access = direct.access;
    if (sourceId === 'tashas-cauldron' && access?.requestedUrl === url && access.status === 303 && access.bodyRead === false) {
      const signedOutBook = tashaAlternateStoreBooks.get(access.redirectUrl);
      if (signedOutBook) source.signedOutBook = signedOutBook;
    }

    return {
      referenceId: book.source.id + '/' + row.id,
      name: {ru: row.ru, en: card.name},
      level: row.level,
      ruleset,
      source,
    };
  });

  if (new Set(links.map(link => link.referenceId)).size !== book.size ||
      new Set(links.map(link => link.source.url)).size !== book.size) {
    throw Error('Duplicate spell pointer: ' + book.source.id);
  }
  return links;
}

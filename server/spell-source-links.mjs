import {readFileSync} from 'node:fs';
import {createSearchRank} from './catalog-search.mjs';
import {catalogWithMaterialReferences} from './spell-material-references.mjs';
import {AppError} from './state.mjs';
import {isReviewedCatalogEntry} from './catalog.mjs';
import {readPinnedCatalogJson as readPinned} from './catalog-evidence.mjs';
import {additionalSpellSources, reviewedAdditionalSpellLinks} from './additional-spell-source-links.mjs';

const phb = Object.freeze({id: 'phb-2014', title: "Player's Handbook", ruleset: '5e-2014'});
const phbPublisherSourceId = '102';
const summaryIdsByLink = new WeakMap();
const eepc = Object.freeze({id: 'eepc-pdf-2016', title: 'Elemental Evil Player’s Companion', ruleset: '5e-2014'});
const eepcPdf = {
  url: 'https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf',
  sha256: 'ff0290fc0252de6df7d4e24b31ccdf9f17baae88bd68bef397dcc923c55b70d0',
};
const xge = Object.freeze({id: 'xge-2017', title: 'Xanathar’s Guide to Everything', ruleset: '5e-2014'});
export const spellSourceLinkSources = Object.freeze([phb, eepc, xge, ...additionalSpellSources]);
const publisherSpellUrl = /^https:\/\/www\.dndbeyond\.com\/spells\/[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const linkSearchParameters = new Set([
  'kind', 'q', 'scope', 'level', 'source', 'sort', 'limit', 'offset', 'includeMaterials',
]);

export function loadReviewedPhbLinks(read = readFileSync) {
  try {
    const inventory = readPinned('d07-phb2014-srd-spell-gap',
      '3bc93bb7f3da18836abdf24d1a3e83f2c22bcd6f508cb8fc75a8b2d2732121b5', read);
    const gap = readPinned('spell-catalog-gap-2014',
      '015b4424ae1d347e661aa7a941c7ab814d83814bb3aff2b3a5afdbcc88864f28', read);
    if (inventory.schemaVersion !== 1 || inventory.sourceId !== phbPublisherSourceId || inventory.open.length !== 42 ||
        gap.schemaVersion !== 2 || gap.ruleset !== '5e-2014') return null;
    const missing = new Map(gap.missing.map(row => [row.id, row]));
    const links = inventory.open.map(row => {
      const match = missing.get(row.observationId);
      if (row.status !== 'no-bundled-srd-name-reference' || !/^dndsu:spells:\d+$/.test(row.observationId) ||
          !match || match.en !== row.name || match.level !== row.level ||
          match.publisher?.sourceId !== phbPublisherSourceId || match.publisher.url !== row.cardUrl ||
          !publisherSpellUrl.test(row.cardUrl)) throw Error('Unmatched publisher link');
      const link = {
        referenceId: phb.id + '/' + row.observationId,
        name: {ru: match.ru, en: row.name},
        level: row.level,
        ruleset: phb.ruleset,
        source: {id: phb.id, title: phb.title, url: row.cardUrl},
      };
      const slug = new URL(row.cardUrl).pathname.replace(/^\/spells\/\d+-/, "");
      summaryIdsByLink.set(link, 'phb:2014:spell:' + slug);
      return link;
    });
    if (new Set(links.map(link => link.referenceId)).size !== links.length ||
        new Set(links.map(link => link.source.url)).size !== links.length) return null;
    return links;
  } catch {
    return null;
  }
}

export function reviewedEepcPublisherLinks(read = readFileSync) {
  const inventory = readPinned('eepc-spell-inventory-2014',
    '157c22d98ca38eec8f3139f76f8bb630490163877b61e09ea416847523910a88', read);
  const digital = readPinned('xge-eepc-spell-locators-2014',
    '5e154d05ba627546739b6b2a2c2fe6e29b691bf9f5a7c6273b02b62a3b906f17', read);
  const gap = readPinned('spell-catalog-gap-2014',
    '015b4424ae1d347e661aa7a941c7ab814d83814bb3aff2b3a5afdbcc88864f28', read);
  const edition = inventory.publisherSources.find(row => row.id === 'ee2016');
  const previous = inventory.publisherSources.find(row => row.id === 'ee2015');
  const indexed = digital.records.filter(row => Number.isInteger(row.eepcIndexPage));
  const open = gap.missing.filter(row => typeof row.openPublisherPdf === 'string');
  if (inventory.ruleset !== eepc.ruleset || gap.ruleset !== eepc.ruleset ||
      edition?.url !== eepcPdf.url || edition?.sha256 !== eepcPdf.sha256 ||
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
    const link = {
      referenceId: eepc.id + '/' + id,
      name: {ru: sourceRow.ru, en: spell.observedName},
      level: spell.level,
      ruleset: eepc.ruleset,
      source: {id: eepc.id, title: eepc.title, url: eepcPdf.url + '#page=' + page},
    };
    const slug = sourceRow.url.split('/').at(-2).replace(/^\d+-/, '');
    summaryIdsByLink.set(link, 'eepc:2014:spell:' + slug);
    return link;
  });
  if (new Set(links.map(link => link.referenceId)).size !== 43) throw new Error('Duplicate spell reference');
  return links;
}

export function reviewedXgePublisherLinks(read = readFileSync) {
  const digital = readPinned('xge-eepc-spell-locators-2014',
    '5e154d05ba627546739b6b2a2c2fe6e29b691bf9f5a7c6273b02b62a3b906f17', read);
  const foldName = name => name.toLowerCase().replaceAll('’', "'");
  const gap = readPinned('spell-catalog-gap-2014',
    '015b4424ae1d347e661aa7a941c7ab814d83814bb3aff2b3a5afdbcc88864f28', read);
  if (gap.ruleset !== xge.ruleset || digital.filters.xge.value !== '27' || digital.records.length !== 95 ||
      digital.counts.eepcRows !== 43 || digital.counts.sharedDigitalUrls !== 43) {
    throw new Error('Unexpected XGE index scope');
  }

  const gapById = new Map(gap.missing.map(row => [row.id, row]));
  const links = digital.records.filter(row => row.eepcIndexPage === null).map(row => {
    const match = gapById.get(row.observationId);
    if (!match || match.openPublisherPdf || match.publisher?.sourceId !== '109' ||
        foldName(match.en) !== foldName(row.digitalName) || match.publisher.url !== row.cardUrl ||
        !row.originalSourceIds.includes('109') || !publisherSpellUrl.test(row.cardUrl)) {
      throw new Error('Unmatched XGE pointer: ' + row.observationId);
    }
    return {
      referenceId: xge.id + '/' + row.observationId,
      name: {ru: match.ru, en: row.digitalName},
      level: match.level,
      ruleset: xge.ruleset,
      source: {id: xge.id, title: xge.title, url: row.cardUrl},
    };
  });

  if (links.length !== 52 || new Set(links.map(link => link.referenceId)).size !== 52 ||
      new Set(links.map(link => link.source.url)).size !== 52) {
    throw new Error('Missing or duplicated XGE pointer');
  }
  return links;
}

export function createSourceLinkReader(load = loadReviewedPhbLinks) {
  let available;
  return () => {
    try { return available ??= load(); } catch { return null; }
  };
}

const publishers = new Map([
  [phb.title, createSourceLinkReader()],
  [eepc.title, createSourceLinkReader(reviewedEepcPublisherLinks)],
  [xge.title, createSourceLinkReader(reviewedXgePublisherLinks)],
  ...additionalSpellSources.map(source => [source.title, createSourceLinkReader(() => reviewedAdditionalSpellLinks(source.id))]),
]);

function readReviewedLinks(source) {
  const sources = source ? [publishers.get(source)] : [...publishers.values()];
  const groups = sources.map(read => read());
  return groups.every(Boolean) ? groups.flat() : null;
}

const observedNameAliases = new Map([
  ['acquisitions-incorporated/dndsu:spells:2340', 'Jims Glowing Coin'],
  ['acquisitions-incorporated/dndsu:spells:2341', 'Jims Magic Missile'],
  ['spelljammer/dndsu:spells:4761', 'Creating spelljamming helm'],
]);

function rankPublisherLink(link, rank) {
  const alternate = observedNameAliases.get(link.referenceId);
  return alternate ? Math.min(rank(link), rank({name: {...link.name, en: alternate}})) : rank(link);
}

function orderMatches(matches, sort) {
  const desc = sort?.endsWith('-desc');
  const field = desc ? sort.slice(0, -5) : sort;
  return matches.sort((a, b) => {
    const name = a.link.name.ru.localeCompare(b.link.name.ru, 'ru');
    const level = a.link.level - b.link.level;
    const fallback = name || a.link.referenceId.localeCompare(b.link.referenceId);
    if (!field) return a.rank - b.rank || level || fallback;
    // School is unknown for all links. Use the same tie order as catalog entries.
    const difference = field === 'name' ? name : field === 'level' ? level : 0;
    return (desc ? -difference : difference) || fallback;
  });
}

function hasInstalledSummary(catalog, link) {
  const verifiedId = summaryIdsByLink.get(link);
  const legacyCantripSlug = link.level === 0 && publisherSpellUrl.test(link.source.url)
    ? new URL(link.source.url).pathname.replace(/^\/spells\/\d+-/, '') : null;
  const id = verifiedId ?? (legacyCantripSlug ? 'legacy:2014:spell:' + legacyCantripSlug : null);
  if (!id) return false;
  try {
    const {entry} = catalog.lookup(new URLSearchParams({id}));
    return entry.source.usage === 'original-summary' && entry.spell?.level === link.level &&
      (verifiedId || entry.source.title === link.source.title) && isReviewedCatalogEntry(entry);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) return false;
    throw error;
  }
}

function linkGroup(catalog, query, readLinks) {
  const q = (query.get('q') ?? '').trim();
  const source = query.get('source')?.trim();
  if (query.get('kind') !== 'spell' || !q || (source && !publishers.has(source)) ||
      [...query.keys()].some(key => !linkSearchParameters.has(key))) return {status: 'ready', items: []};
  const links = readLinks(source);
  if (!links) return {status: 'unavailable', items: []};
  const level = query.get('level');
  const rank = createSearchRank(q);
  const matches = links.filter(link => level === null || link.level === Number(level))
    .map(link => ({link, rank: rankPublisherLink(link, rank)}))
    .filter(match => Number.isFinite(match.rank) && !hasInstalledSummary(catalog, match.link));
  return {status: 'ready', items: structuredClone(orderMatches(matches, query.get('sort')).map(match => match.link))};
}

export function catalogWithSpellSourceLinks(catalog, params, {readLinks = readReviewedLinks} = {}) {
  const query = new URLSearchParams(params);
  const flags = query.getAll('includeSpellSourceLinks');
  if (flags.length && (flags.length !== 1 || flags[0] !== '1')) {
    throw new AppError(400, 'includeSpellSourceLinks должен быть единственным значением 1');
  }
  query.delete('includeSpellSourceLinks');
  const catalogPage = catalogWithMaterialReferences(catalog, query);
  return flags.length ? {...catalogPage, spellSourceLinks: linkGroup(catalog, query, readLinks)} : catalogPage;
}

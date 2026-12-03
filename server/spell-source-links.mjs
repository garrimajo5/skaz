import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createSearchRank} from './catalog-search.mjs';
import {catalogWithMaterialReferences} from './spell-material-references.mjs';
import {AppError} from './state.mjs';

const phb = Object.freeze({id: 'phb-2014', title: "Player's Handbook", ruleset: '5e-2014'});
const phbPublisherSourceId = '102';
export const spellSourceLinkSources = Object.freeze([phb]);
const publisherSpellUrl = /^https:\/\/www\.dndbeyond\.com\/spells\/[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const linkSearchParameters = new Set([
  'kind', 'q', 'scope', 'level', 'source', 'sort', 'limit', 'offset', 'includeMaterials',
]);

function readPinned(name, sha256, read) {
  const path = new URL('../catalog/' + name + '.json', import.meta.url);
  const text = read(path, 'utf8').replaceAll('\r\n', '\n');
  if (createHash('sha256').update(text).digest('hex') !== sha256) throw Error('Unreviewed source');
  return JSON.parse(text);
}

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
      return {
        referenceId: phb.id + '/' + row.observationId,
        name: {ru: match.ru, en: row.name},
        level: row.level,
        ruleset: phb.ruleset,
        source: {id: phb.id, title: phb.title, url: row.cardUrl},
      };
    });
    if (new Set(links.map(link => link.referenceId)).size !== links.length ||
        new Set(links.map(link => link.source.url)).size !== links.length) return null;
    return links;
  } catch {
    return null;
  }
}

export function createPhbLinkReader(load = loadReviewedPhbLinks) {
  let available;
  return () => available ??= load();
}

const readReviewedLinks = createPhbLinkReader();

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

function linkGroup(query, readLinks) {
  const q = (query.get('q') ?? '').trim();
  const source = query.get('source')?.trim();
  if (query.get('kind') !== 'spell' || !q || (source && source !== phb.title) ||
      [...query.keys()].some(key => !linkSearchParameters.has(key))) return {status: 'ready', items: []};
  const links = readLinks();
  if (!links) return {status: 'unavailable', items: []};
  const level = query.get('level');
  const rank = createSearchRank(q);
  const matches = links.filter(link => level === null || link.level === Number(level))
    .map(link => ({link, rank: rank(link)}))
    .filter(match => Number.isFinite(match.rank));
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
  return flags.length ? {...catalogPage, spellSourceLinks: linkGroup(query, readLinks)} : catalogPage;
}

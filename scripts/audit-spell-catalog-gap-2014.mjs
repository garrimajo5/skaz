import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {compareNames, normalizeName} from './audit-dndsu-names.mjs';

const indexUrl = 'https://dnd.su/piece/spells/index-list/';
const phbSource = '102';
const eligible = 'eligible-publication-records-need-review';

function load(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function byUniqueKey(rows, key, label) {
  const values = new Map(rows.map(row => [key(row), row]));
  if (values.size !== rows.length) throw Error('Duplicate ' + label);
  return values;
}

function sourceOrder(a,b) {
  return a.level - b.level || a.en.localeCompare(b.en,'en') || a.id.localeCompare(b.id,'en');
}

export function auditSpellGap({index, sources, evidence, aliases, entries}) {
  if (index.url !== indexUrl || !/^[0-9a-f]{64}$/.test(index.rawSha256) || !index.records.length) {
    throw Error('Unexpected public 5e14 spell index');
  }
  const sourcesById = byUniqueKey(sources.records, row=>row.sourceId, 'source ID');
  const phbById = byUniqueKey(evidence.open, row=>row.observationId, 'publisher witness ID');
  const metaById = byUniqueKey(index.records, row=>row.pageId, 'observation ID');
  const publicCards = entries.filter(row=>row.kind==='spell' && row.ruleset==='5e-2014' &&
    ['cc-by-4.0','reference-only'].includes(row.source.usage));
  const cardById = byUniqueKey(publicCards, row=>row.id, 'bundled spell ID');
  const observedUrls = new Set(index.records.map(row=>row.url));
  if (observedUrls.size !== index.records.length) throw Error('Duplicate spell URL');
  const observedAliases = aliases.filter(row=>observedUrls.has(row.url));
  const matched = compareNames(index.records.map(({pageId,url,en})=>({id:pageId,url,en})),
    publicCards, observedAliases);
  const titleMatches = [];
  const missing = [];
  const review = [];
  const sourceGaps = new Map();
  for (const row of matched) {
    const meta = metaById.get(row.id);
    const level = meta.fields.level;
    const sourceIds = meta.sourceIds;
    if (!/^dndsu:spells:\d+$/.test(row.id) ||
        !/^https:\/\/dnd\.su\/spells\/[0-9]+-[a-z0-9_-]+\/$/.test(row.url) ||
        !row.url.startsWith('https://dnd.su/spells/'+row.id.split(':').at(-1)+'-') ||
        !row.en || !meta.ru || !Number.isInteger(level) || level<0 || level>9 ||
        !sourceIds.length || new Set(sourceIds).size !== sourceIds.length) {
      throw Error('Invalid indexed spell: '+row.id);
    }
    const observation = {id:row.id, ru:meta.ru, en:row.en, level, sourceIds, url:row.url};
    if (sourceIds.some(id=>sourcesById.get(id)?.disposition!==eligible)) {
      review.push({...observation, reason:'source-eligibility'});
      continue;
    }
    const [candidate] = row.candidateIds;
    if (row.candidateIds.length>1) {
      review.push({...observation, reason:'ambiguous-title', candidateIds:row.candidateIds});
      continue;
    }
    if (candidate) {
      const entry = cardById.get(candidate);
      if (entry.spell && level !== entry.spell.level) {
        review.push({...observation, reason:'level-conflict', candidateIds:[candidate]});
        continue;
      }
      titleMatches.push({id:row.id, catalogId:candidate, status:row.status, usage:entry.source.usage});
      continue;
    }
    const phb = phbById.get(row.id);
    if (phb && (!sourceIds.includes(phbSource) || phb.level!==level || normalizeName(phb.name)!==normalizeName(row.en) ||
        !/^https:\/\/www\.dndbeyond\.com\/spells\/[0-9]+-[a-z0-9-]+$/.test(phb.cardUrl))) {
      throw Error('Publisher witness no longer matches index: '+row.id);
    }
    missing.push(phb ? {...observation, publisherPhb2014:phb.cardUrl} : observation);
    for (const id of sourceIds) {
      const data = sourceGaps.get(id) ?? {sourceId:id, title:sourcesById.get(id).observedTitle,
        evidenceUrl:sourcesById.get(id).evidenceUrl, missing:0};
      data.missing++;
      sourceGaps.set(id,data);
    }
  }

  const matchedIds = new Set(titleMatches.map(row=>row.catalogId));
  const identity = publicCards.map(({id,name,source})=>[id,name.en,source.url,source.usage])
    .sort((a,b)=>a[0].localeCompare(b[0],'en'));
  return {
    schemaVersion:1, ruleset:'5e-2014',
    index:{url:index.url, rawSha256:index.rawSha256},
    bundleIdentitySha256:createHash('sha256').update(JSON.stringify(identity)).digest('hex'),
    canonicalDenominator:null,
    counts:{
      observed:index.records.length,
      bundled:publicCards.length,
      bundledOpen:publicCards.filter(row=>row.source.usage==='cc-by-4.0').length,
      bundledReferenceOnly:publicCards.filter(row=>row.source.usage==='reference-only').length,
      titleMatches:titleMatches.filter(row=>row.status==='name-match').length,
      aliasMatches:titleMatches.filter(row=>row.status==='alias-candidate').length,
      distinctCardsMatched:matchedIds.size,
      hasNoBundledMatch:missing.length,
      needsDisambiguation:review.length,
      phbPublisherLinks:missing.filter(row=>row.publisherPhb2014).length,
    },
    byLevel:Array.from({length:10},(_,level)=>missing.filter(row=>row.level===level).length),
    bySource:[...sourceGaps.values()].sort((a,b)=>b.missing-a.missing||a.sourceId.localeCompare(b.sourceId,'en')),
    missing:missing.sort(sourceOrder),
    review:review.sort(sourceOrder),
    unmatchedBundledIds:publicCards.filter(row=>!matchedIds.has(row.id)).map(row=>row.id).sort(),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {values} = parseArgs({options:{index:{type:'string'},output:{type:'string'},check:{type:'string'}}});
  if (values.output && values.check) throw Error('Choose --output or --check');
  const catalogFile = name => new URL('../catalog/'+name+'.json',import.meta.url);
  const result = auditSpellGap({
    index:load(values.index ?? catalogFile('dndsu-spell-index-metadata')),
    sources:load(catalogFile('numeric-source-scope-policy-2014')),
    evidence:load(catalogFile('d07-phb2014-srd-spell-gap')),
    aliases:load(catalogFile('dndsu-name-aliases')),
    entries:bundledCatalog().bundle.entries,
  });
  const payload = JSON.stringify(result,null,2)+'\n';
  if (values.output) writeFileSync(values.output,payload);
  if (values.check && readFileSync(values.check,'utf8').replaceAll('\r\n','\n')!==payload) {
    throw Error('Recorded gap differs from the current input and bundle');
  }
  console.log(JSON.stringify(result.counts));
}

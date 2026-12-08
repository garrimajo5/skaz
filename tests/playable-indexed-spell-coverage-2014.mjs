import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compareNames} from '../scripts/audit-dndsu-names.mjs';

const read = file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8'));

export function assertPlayableIndexedSpells(catalog, circleCounts) {
  const visible = [];
  for (const [level,count] of circleCounts.entries()) {
    const page = catalog.search(new URLSearchParams({kind:'spell',level:String(level),limit:'100'}));
    assert.equal(page.entries.length,count,'Circle '+level);
    visible.push(...page.entries);
  }

  const maximumLevel = circleCounts.length-1;
  const expectedTotal = circleCounts.reduce((total,count)=>total+count,0);
  const index = read('dndsu-spell-index-metadata').records.filter(row=>row.fields.level<=maximumLevel);
  const observations = index.map(({pageId,url,en})=>({id:pageId,url,en}));
  const sourceById = new Map(index.map(row => [row.pageId,row]));
  const urls = new Set(observations.map(row=>row.url));
  const aliases = read('dndsu-name-aliases').filter(alias=>urls.has(alias.url));
  const helm = index.find(row=>row.pageId==='dndsu:spells:4761');
  if (helm) {
    assert.equal(helm.en,'Creating spelljamming helm');
    aliases.push({url:helm.url,ids:['legacy:2014:spell:create-spelljamming-helm'],reason:'Publisher title Create Spelljamming Helm'});
  }

  const mapped = compareNames(observations,visible,aliases);
  const matchedIds = new Set();
  const matched = [];
  const visibleById = new Map(visible.map(card=>[card.id,card]));
  assert.equal(visibleById.size,expectedTotal);
  assert.equal(mapped.length,expectedTotal);
  for (const row of mapped) {
    assert.equal(row.candidateIds.length,1,row.id);
    const [id] = row.candidateIds;
    const card = visibleById.get(id);
    const {fields} = sourceById.get(row.id);
    assert.equal(card.spell.level,fields.level,id);
    assert.equal(typeof card.text,'string',id);
    assert.ok(card.text.trim(),id);
    assert.equal(card.ruleset,'5e-2014',id);
    assert.ok(!matchedIds.has(id),id);
    matchedIds.add(id);
    matched.push({card, fields, observationId: row.id});
  }
  assert.equal(matchedIds.size,expectedTotal);
  return matched;
}

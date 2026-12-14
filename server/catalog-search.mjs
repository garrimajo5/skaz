import {readFileSync} from 'node:fs';
import {readPinnedCatalogJson} from './catalog-evidence.mjs';
import CatalogSearch from '../client/catalog-search.js';

export const {normalizeSearch, createSearchRank} = CatalogSearch;
const reviewedSpellAliases=new Map();
const spellAliasIndex=readPinnedCatalogJson('reviewed-spell-search-aliases-2014',
 'ccd6240893adc74798ee9e87cb4efdcb60632d224a29a8108758bbdda322b092',readFileSync);
for(const {spellId,names} of spellAliasIndex.records){
 for(const name of names){
  const key=normalizeSearch(name);
  if(!reviewedSpellAliases.has(key))reviewedSpellAliases.set(key,new Set());
  reviewedSpellAliases.get(key).add(spellId);
 }
}
export const reviewedSpellSearchIds=query=>reviewedSpellAliases.get(normalizeSearch(query));

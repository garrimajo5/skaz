import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {AppError} from './state.mjs';
// Independently reviewed subsets. References stay outside stored/exported entries.
export const reviewedMaterialSetSha256='7b93b6f33e2a5060f107df500014138c9f2f7784e4ee3c22b169ee9776b0b864';
const reviewedSupplementalMaterialSets={
 phb:'9c22585b2fc6256e3ca9093ad65b8be7318b1a69bfbdd40be6abbebb592d6ab9',
 eepc:'8611e6cf7d43d40d639e6851ee61917590bb2931e8dc0c86d91188ea9d562501',
 tce:'1d2932eb7c2586aff9d81e2b7d5cf140345e17252144ea9da2b39d5ae7eaa9ef',
 xge:'edd11b3f5643f3726e1985b35ed39fea0ffe9547ac3a0a1b656b1ba64bc60fe4',
 supplemental:'2afe3f6fec6a27d28e1b738314cfb83e61f4f37f9d192af42afba44a29f664e9',
};
const hash=text=>createHash('sha256').update(text).digest('hex');

function readPinnedSet(text, expectedSha256){
 const normalized=text.replaceAll('\r\n','\n');
 return hash(normalized)===expectedSha256 ? JSON.parse(normalized) : null;
}

export function readReviewedMaterialSet(text){
 try{return readPinnedSet(text,reviewedMaterialSetSha256);}catch{return null;}
}

export function loadReviewedMaterialSet(read=readFileSync){
 try{return readReviewedMaterialSet(read(new URL('../catalog/spell-materials.proposal.json',import.meta.url),'utf8'));}catch{return null;}
}

export function loadReviewedSupplementalMaterials(book, read=readFileSync){
 if(!Object.hasOwn(reviewedSupplementalMaterialSets,book))return null;
 const file=book+'-2014-spell-material-references.json';
 try{
  return readPinnedSet(read(new URL('../catalog/'+file,import.meta.url),'utf8'),reviewedSupplementalMaterialSets[book]);
 }catch{return null;}
}

const proposal=loadReviewedMaterialSet();
const references=new Map((proposal?.entries??[]).map(row=>[row.id,{...row,source:{
 url:proposal.source.url+'#page='+row.sourcePages[0],
 title:'System Reference Document 5.1',ruleset:'5e-2014',
 pages:row.sourcePages,sha256:proposal.source.sha256,bodySha256:row.sourceBodySha256,
 materialRulePage:proposal.source.materialRulePage,license:proposal.source.license,
 attribution:proposal.source.attribution,changes:proposal.source.changes,
}}]));
for(const book of Object.keys(reviewedSupplementalMaterialSets)){
 for(const row of loadReviewedSupplementalMaterials(book)?.entries??[])references.set(row.id,row);
}

export function spellMaterialReferences(entries){
 const result=[];
 for(const entry of entries){
  const row=references.get(entry?.id);
  if(!row||entry.kind!=='spell'||entry.ruleset!=='5e-2014'||!entry.spell?.components?.includes('M')||hash(JSON.stringify(entry))!==row.entrySha256)continue;
  const {entrySha256,materials,source,checkedOn}=row;
  result.push(structuredClone({catalogId:row.id,entrySha256,materials,source,checkedOn}));
 }
 return result;
}
export function catalogWithMaterialReferences(catalog,params,{lookup=false}={}){
 const query=new URLSearchParams(params),include=query.has('includeMaterials');
 if(include&&(query.getAll('includeMaterials').length!==1||query.get('includeMaterials')!=='1'))throw new AppError(400,'includeMaterials должен быть единственным значением 1');
 query.delete('includeMaterials');
 // Authorization/visibility filtering and input validation run before enrichment.
 const result=lookup?catalog.lookup(query):catalog.search(query);
 if(!include)return result;
 return {...result,materialReferences:spellMaterialReferences(lookup?[result.entry]:result.entries)};
}

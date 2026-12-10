import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {AppError} from './state.mjs';
// Independently reviewed subsets. References stay outside stored/exported entries.
export const reviewedMaterialSetSha256='ca78e6746e6434d55876499c9ed11052840132efeed299f512d5589f5a25a77e';
// Verified older spell cards retain their matching material references.
const previouslyReviewedMaterialEntrySha256=Object.freeze({
 "srd51:2014:spell:sanctuary":["28c39edd9e897ec41452d817d3b09b2d1ac6ec0d272756cf44bb0a161468e58e","c94bed5038e613b4c03b4db8008ec49425014fad3dba8f482a20194b4fa2763a"],
 "srd51:2014:spell:unseen-servant":["03bd176c63419a365161c3c0d2d18e704eb9be62e97d17e4748c33e4c2f64506","014ace68d133b9d0d5790c0e461f1ba3912f7cb16d7cbc030bd285f20c94c2c6"],
 "srd51:2014:spell:levitate":["e48a45edd48e75d502d1496067d36bcf3ee1767f4662a947779e8173a25cf746","ec84729a9cb231d4ad54c5fc195b9e8a91b4643585720263bc9cb679961e5c4d"],
 "srd51:2014:spell:sleet-storm":["5455493eaf0e19cdb9c9631e1e6643564e6ab5ebbdcdbf6c41da30e05f13dea7","9454fcb828b8a753838b4a3574ec1fde3e433de3bbd9658b387d392cf4231e2f","418a33da975a8beba6e4deca918bbc04be42cd67db4710e2a08fbe26114b7ebc"],
 "srd51:2014:spell:color-spray":["809d2f23edabb611ea74522f5646392becc934d4384b26c1b4c5cdf15046ae47","ce36d4c895a653358c18c7292b7a92e9af5482f3ba41d7dee8f5a82192801493"],
 "srd51:2014:spell:heroes-feast":["208198a15add61a75a3d3978e4ba50bcb0f886919bbfa21257d6a776dd4af9a5"],
 'srd51:2014:spell:arcanists-magic-aura':["d8389206748ee789349a1cbed5339d585cd54cf372b6c40383117876d15c7d03"],
 'srd51:2014:spell:arcane-hand':["9441100e23050dbe496c6632c806a464a507fa721b058520cb16f2eb12fa8950"],
 'srd51:2014:spell:instant-summons':["eab1f510bbe8a0f6e56377913ba8b818086362d243be46932e31f2015c3b71ce"],
 'srd51:2014:spell:magnificent-mansion':["bec1abf8da02f2f79fdfc58b6bfc58197277b836999f678e5fb3f4e0b65f5c30","dfa0fe6e2c8c0f7cc9bf424a64159efde64306b3412aa5267d8da178f68a2ded"],
 'srd51:2014:spell:tiny-hut':["e8a7e1a80e215b81ca7f2e807063a5c9832f898f400f05994045ca9c53035f04"],
 'srd51:2014:spell:secret-chest':["10a927242f1b747274d4f545feb140af0d456749f2c626351f1fb98e72cb52c0"],
 'srd51:2014:spell:resilient-sphere':["3af7eb3f5ebc7bb78b1fdd9bf50bb23395829b73688bb3ca9b667d91d236d891"],
 'srd51:2014:spell:suggestion':["7e1a29f8a2c167939aaedf881b6e15f849459f2feb31f0118a1ef75263fee574"],
 'srd51:2014:spell:find-familiar':["c6941d7347eea6ed183291af68869be424a3c19d3ae8b7e1c080fce635da49c0"],
 'srd51:2014:spell:continual-flame':["97642923647e12b08c08f9707f8df8ca41526ffb58700f45d475ebab78545f0f"],
 'srd51:2014:spell:black-tentacles':["b8011a0a40a109b7feea2a50a1f3e3bf1281b7ef1430531e0c0683f0991f3c48","6173be5d6d27e6493ae3b9b2313ec5d212f40f4fc381abd153eea3e5d9fd0067"],
 'srd51:2014:spell:freezing-sphere':["306105e0cf816835ffe9d50fe97148de7b750342c6e678d3ba8b31878166a462"],
 'srd51:2014:spell:arcane-sword':["f9a952119aa68785f74ed46ba04cc4b907f0fac2c2820839b6ad19a120964383"],
});
const reviewedSupplementalMaterialSets={
 phb:'9c22585b2fc6256e3ca9093ad65b8be7318b1a69bfbdd40be6abbebb592d6ab9',
 eepc:'f373ab3b1aa8d36a37dac13b3df8a587fbf5d4a2d1baedf7e3a60413393f3b52',
 tce:'1d2932eb7c2586aff9d81e2b7d5cf140345e17252144ea9da2b39d5ae7eaa9ef',
 xge:'0fce9150cef468d5c02fc83fc7c672a672af2f46601508d6a94fd5a6c0e0d873',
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
  if(!row||entry.kind!=='spell'||entry.ruleset!=='5e-2014'||!entry.spell?.components?.includes('M'))continue;
  const entrySha256=hash(JSON.stringify(entry));
  if(entrySha256!==row.entrySha256&&!previouslyReviewedMaterialEntrySha256[row.id]?.includes(entrySha256))continue;
  const {materials,source,checkedOn}=row;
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

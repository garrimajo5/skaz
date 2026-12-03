import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {reviewedXgePublisherLinks} from '../docs/design/prototypes/xge-publisher-links-77.mjs';
import {loadReviewedPhbLinks, reviewedEepcPublisherLinks} from '../server/spell-source-links.mjs';

test('XGE links resolve all 52 independent publisher pointers without duplicating PHB or EEPC', () => {
  const xge=reviewedXgePublisherLinks();
  const links=[...loadReviewedPhbLinks(),...reviewedEepcPublisherLinks(),...xge];
  assert.equal(links.length, 137);
  assert.equal(new Set(links.map(link=>link.referenceId.split('/')[1])).size, 137);
  assert.equal(xge.length, 52);
  assert.ok(xge.every(link=>link.source.id==='xge-2017'&&link.ruleset==='5e-2014'&&
    Object.keys(link).sort().join(',')==='level,name,referenceId,ruleset,source'));
  assert.equal(xge.find(link=>link.name.en==='Ceremony')?.source.url,
    'https://www.dndbeyond.com/spells/14760-ceremony');
  assert.equal(xge.find(link=>link.name.en==='Zephyr Strike')?.source.url,
    'https://www.dndbeyond.com/spells/14622-zephyr-strike');
  assert.ok(!xge.some(link=>link.name.en==='Create Bonfire'));
});

test('both XGE reference inputs require independently verified revisions', () => {
  for(const name of ['xge-eepc-spell-locators-2014','spell-catalog-gap-2014']) {
    assert.throws(()=>reviewedXgePublisherLinks(path=>{
      const raw=readFileSync(path,'utf8');
      return path.pathname.endsWith('/'+name+'.json')?raw+' ':raw;
    }),/Unreviewed source/);
  }
});

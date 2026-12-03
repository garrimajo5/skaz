import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {reviewedEepcPublisherLinks} from '../docs/design/prototypes/eepc-publisher-links-77.mjs';

const origin = 'https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf';

test('the open reference batch preserves 43 exact EEPC observations and newer PDF pages', () => {
  const links = reviewedEepcPublisherLinks();
  assert.equal(links.length, 43);
  const scopes = links.map(link => link.ruleset);
  assert.deepEqual(new Set(scopes), new Set(['5e-2014']));
  assert.equal(new Set(links.map(link => link.referenceId)).size, 43);
  assert.ok(links.every(link => link.referenceId.startsWith('eepc-pdf-2016/dndsu:spells:') &&
    link.source.url.startsWith(origin + '#page=') &&
    Object.keys(link).sort().join(',') === 'level,name,referenceId,ruleset,source'));
  assert.equal(links.find(link => link.name.en.toLowerCase() === 'create bonfire')?.source.url, origin + '#page=17');
  assert.equal(links.find(link => link.name.en.toLowerCase() === 'erupting earth')?.source.url, origin + '#page=17');
  assert.equal(links.find(link => link.name.en.toLowerCase() === 'whirlwind')?.source.url, origin + '#page=24');
});

test('each source is pinned separately and CRLF checkouts preserve the result', () => {
  const expected = reviewedEepcPublisherLinks();
  assert.deepEqual(reviewedEepcPublisherLinks(path => readFileSync(path, 'utf8').replace(/\r?\n/g, '\r\n')), expected);
  for (const file of ['eepc-spell-inventory-2014', 'xge-eepc-spell-locators-2014', 'spell-catalog-gap-2014']) {
    assert.throws(() => reviewedEepcPublisherLinks(path => {
      const raw = readFileSync(path, 'utf8');
      return path.pathname.endsWith(file + '.json') ? raw + ' ' : raw;
    }), /Unreviewed source/);
  }
});

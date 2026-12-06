import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {additionalSpellSources, reviewedAdditionalSpellLinks} from '../server/additional-spell-source-links.mjs';
import {loadReviewedPhbLinks, reviewedEepcPublisherLinks, reviewedXgePublisherLinks} from '../server/spell-source-links.mjs';

test('205 missing indexed spells have exactly one preferred publisher reference across the four batches', () => {
  const links = [
    ...loadReviewedPhbLinks(), ...reviewedEepcPublisherLinks(), ...reviewedXgePublisherLinks(),
    ...additionalSpellSources.flatMap(source => reviewedAdditionalSpellLinks(source.id)),
  ];
  const byId = new Map(links.map(link => [link.referenceId.split('/')[1], link]));
  const gap = JSON.parse(readFileSync(new URL('../catalog/spell-catalog-gap-2014.json', import.meta.url), 'utf8'));
  assert.equal(links.length, 205);
  assert.equal(byId.size, 205);
  for (const row of gap.missing) {
    const link = byId.get(row.id);
    assert.ok(link, row.id);
    assert.equal(link.level, row.level);
    assert.equal(link.name.ru, row.ru);
    assert.equal(link.ruleset, '5e-2014');
    if (!row.openPublisherPdf) assert.equal(link.source.url, row.publisher.url);
  }
  assert.equal(additionalSpellSources.length, 11);
  assert.equal(reviewedAdditionalSpellLinks('tashas-cauldron').length, 21);
  assert.equal(reviewedAdditionalSpellLinks('lost-laboratory-kwalish').length, 3);
});

test('five Tasha references identify a different signed-out storefront without changing the source', () => {
  const links = additionalSpellSources.flatMap(source => reviewedAdditionalSpellLinks(source.id));
  const redirects = links.filter(link => link.source.signedOutBook);
  assert.deepEqual(new Map(redirects.map(link => [link.name.en, link.source.signedOutBook])), new Map([
    ['Booming Blade', 'Sword Coast Adventurer’s Guide'],
    ['Green-Flame Blade', 'Sword Coast Adventurer’s Guide'],
    ['Lightning Lure', 'Sword Coast Adventurer’s Guide'],
    ['Sword Burst', 'Sword Coast Adventurer’s Guide'],
    ['Blade of Disaster', 'Icewind Dale: Rime of the Frostmaiden'],
  ]));
  assert.ok(redirects.every(({source}) => source.id === 'tashas-cauldron' &&
    source.title === 'Tasha’s Cauldron of Everything'));
});

test('release links complete Wildemount and preserve the publisher’s Spelljammer alias', () => {
  const links = reviewedAdditionalSpellLinks('wildemount');
  assert.equal(links.length, 15);
  assert.equal(links.find(link => link.name.en === 'Wristpocket')?.source.url,
    'https://www.dndbeyond.com/spells/416812-wristpocket');
  assert.equal(links.find(link => link.name.en === 'Time Ravage')?.source.url,
    'https://www.dndbeyond.com/spells/416811-time-ravage');
  assert.equal(reviewedAdditionalSpellLinks('spelljammer').find(link => link.referenceId.endsWith('/dndsu:spells:4761'))?.name.en,
    'Create Spelljamming Helm');
});

test('individual source evidence and the five Wildemount links are pinned independently', () => {
  const edited = file => path => {
    const raw = readFileSync(path, 'utf8');
    return path.pathname.endsWith('/' + file + '.json') ? raw + ' ' : raw;
  };
  assert.throws(() => reviewedAdditionalSpellLinks('wildemount',edited('d07-wildemount-release-spell-links-2014')), /Unreviewed source/);
  assert.throws(() => reviewedAdditionalSpellLinks('tashas-cauldron',edited('d07-tasha-scag-spell-boundary-2014')), /Unreviewed source/);
  assert.throws(() => reviewedAdditionalSpellLinks('planescape',edited('spell-catalog-gap-2014')), /Unreviewed source/);
  assert.throws(() => reviewedAdditionalSpellLinks('homebrew'), /Unknown spell publication/);
});

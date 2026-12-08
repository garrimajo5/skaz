from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1]
AUDIT = runpy.run_path(str(ROOT / 'scripts/audit-unindexed-supplement-spells-2014.py'))


class UnindexedSupplementSpellsTest(unittest.TestCase):
    def test_creature_links_retain_exact_context_and_ignore_navigation(self):
        parser = AUDIT['CreatureSpellLinks']()
        parser.feed('''
          <nav><a href="/spells/99999-index">Outside</a></nav>
          <div class="p-article-content">
            <h3 id="EldritchLich">Sample</h3>
            <p><a href="/spells/2174-magic-circle">Magic Circle</a> is mentioned.</p>
            <div class="stat-block-finder"><p><a href="/spells/2174-magic-circle">Magic Circle</a> has a trait condition.</p></div>
          </div>
          <p><a href="/spells/99998-comment">Outside</a></p>''')
        parser.close()
        self.assertEqual(len(parser.links), 2)
        self.assertEqual({row['heading'] for row in parser.links}, {'EldritchLich'})
        self.assertEqual([row['statBlock'] for row in parser.links], [False, True])
        self.assertTrue(all(row['href'] == '/spells/2174-magic-circle' for row in parser.links))

    def test_creature_article_rejects_foreign_or_unlocatable_rules_links(self):
        for url in ('https://unrelated.example/spells/2239-scrying', '/spells/scrying',
                    '/spells/2239-scrying#another'):
            with self.subTest(url=url), self.assertRaisesRegex(ValueError, 'Unresolved spell link'):
                parser = AUDIT['CreatureSpellLinks']()
                parser.feed(f'<div class="p-article-content"><h3 id="Fractine">Fractine</h3>'
                            f'<p><a href="{url}">Scrying</a></p></div>')

    def test_editions_match_by_publisher_id_and_exact_name(self):
        match = AUDIT['identify_legacy_spell']
        catalog = {'scrying': {'id': 'srd51:2014:spell:scrying', 'level': 5}}
        filters = {1: {'2239': 'Scrying'}, 2: {'2239': 'Scrying'}}
        self.assertEqual(match('/spells/2239-scrying', 'scrying', filters, catalog)['editionFilters'], [1, 2])
        for url, label in (('/spells/9999-scrying', 'Scrying'), ('/spells/2239-scrying', 'Similar')):
            with self.subTest(url=url, label=label), self.assertRaisesRegex(ValueError, 'exact legacy edition'):
                match(url, label, filters, catalog)

    def test_non_srd_link_keeps_exact_existing_catalog_provenance(self):
        values = {2: {'2339': 'Hunger of Hadar'}}
        catalog = {'hunger of hadar': {'id': 'phb:2014:spell:hunger-of-hadar', 'level': 3,
                                     'publisherUrl': AUDIT['PUBLISHER'] + '/spells/2339-hunger-of-hadar'}}
        match = AUDIT['identify_legacy_spell']
        card = match('/spells/2339-hunger-of-hadar', 'Hunger of Hadar', values, catalog)
        self.assertEqual(card['editionFilters'], [2])
        with self.assertRaisesRegex(ValueError, 'Changed official non-SRD spell card'):
            match('/spells/2339-typo', 'Hunger of Hadar', values, catalog)

    def test_claim_and_marketplace_status_do_not_become_a_book(self):
        inspect = AUDIT['inspect_publication']
        base = AUDIT['PUBLISHER']
        snapshot = {'requestedUrl': base + '/sources/dnd/p13', 'finalUrl': base + '/claim/source/prisoner-13'}
        page = b'<h1>Claim Prisoner 13 now!</h1>'
        self.assertEqual(inspect(page, snapshot, 105, 'Prisoner 13'), {'surface': 'claim-page'})
        snapshot['finalUrl'] = base + '/claim/source/a-different-book'
        with self.assertRaisesRegex(ValueError, 'Unexpected claim page'):
            inspect(page, snapshot, 105, 'Prisoner 13')
        snapshot['finalUrl'] = 'https://marketplace.dndbeyond.com/adventures/listing'
        self.assertEqual(inspect(None, snapshot, 105, 'Prisoner 13'), {'surface': 'store-body-unavailable'})

    def test_reconciled_surfaces_keep_remaining_scope_open(self):
        report = AUDIT['read_json'](ROOT / 'catalog/unindexed-supplement-spells-2014.json')
        filters = AUDIT['read_json'](ROOT / AUDIT['FILTERS'])
        zero = {row['filterValue'] for row in filters['sourceFilters'] if row['rows'] == 0}
        prior = set(report['previousReportFilterValues'])
        new = {row['filterValue'] for row in report['remainingFilters']}
        self.assertEqual(len(prior), 27)
        self.assertEqual(len(new), 32)
        self.assertFalse(prior & new)
        self.assertEqual(prior | new, zero)
        self.assertIsNone(report['approvedDenominator'])
        self.assertFalse(report['fullPublicationContentVerified'])
        creature = report['spelljammerCreatures']
        self.assertEqual(len(creature['linkedSpells']), 13)
        self.assertEqual(sum(r['level'] <= 5 for r in creature['linkedSpells']), 12)
        self.assertTrue(all(row['scope'] == 'creature-only' for row in creature['creatureOnlyClauses']))
        self.assertFalse(creature['unlinkedReferencesExhaustive'])
        self.assertNotIn('clauseText', str(report))

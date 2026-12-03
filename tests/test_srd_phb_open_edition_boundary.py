import json
import runpy
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = runpy.run_path(str(ROOT / 'scripts/audit-phb2014-open-edition-boundary.py'))


class PhbOpenEditionBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.gap = json.loads((ROOT / 'catalog/d07-phb2014-srd-spell-gap.json').read_text(encoding='utf-8'))
        self.saved = json.loads((ROOT / 'catalog/d07-phb2014-open-edition-boundary.json').read_text(encoding='utf-8'))

    def test_partial_names_and_mentions_without_casting_time_do_not_create_matches(self):
        sample = ('Added in the class list: Friends.\n'
                  'Animal Friendship\n1st-level enchantment\nCasting Time: 1 action\n'
                  'Speak with Animals\n1st-level divination (ritual)\nCasting Time: 1 action\n'
                  'Friends\nEnchantment cantrip\nA mention of the spell in another section.')
        titles = {SCRIPT['title_key'](name) for name in SCRIPT['BASIC_HEADING'].findall(sample)}
        self.assertEqual(titles, {'animalfriendship', 'speakwithanimals'})
        self.assertNotIn(SCRIPT['title_key']('Friends'), titles)

    def test_saved_records_are_exactly_the_42_phb_rows_and_ten_new_edition_pages(self):
        # The PDF parser certifies the full set of headings; here exercise
        # report construction with safe sample headings and guard the edition.
        regenerated = SCRIPT['report'](self.gap, {'fireball': 94, 'wallofstone': 108})
        self.assertEqual(regenerated['counts'], self.saved['counts'])
        self.assertEqual(regenerated['srd521'], self.saved['srd521'])
        missing_ids = [row['observationId'] for row in self.gap['open']]
        self.assertEqual(self.saved['basicRules2018']['noMatchingHeading'], missing_ids)
        self.assertEqual(self.saved['basicRules2018']['uniqueDescriptionHeadings'], 127)
        self.assertEqual(self.saved['counts'], {'phbMissing': 42, 'basicRulesHeadingMatches': 0,
                                               'newEditionAdditionMatches': 10, 'approved2014TextImports': 0})
        self.assertEqual(self.saved['ruleset'], '5e-2014')
        self.assertEqual(self.saved['srd521']['ruleset'], '5e-2024')
        newer = self.saved['srd521']['descriptionPagesByObservation']
        self.assertEqual(newer['dndsu:spells:320'], 154)
        self.assertEqual(newer['dndsu:spells:86'], 115)

    def test_new_basic_heading_or_rights_decision_requires_review(self):
        with self.assertRaisesRegex(ValueError, 'Heading matches changed'):
            SCRIPT['report'](self.gap, {'friends': 90})
        changed = dict(self.gap, namedPublisherTextReusePermission='approved')
        with self.assertRaisesRegex(ValueError, 'rights decision changed'):
            SCRIPT['report'](changed, {})

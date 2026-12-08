import json
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1]
AUDIT = runpy.run_path(str(ROOT / 'scripts/audit-selected-spell-errata-2014.py'))


class SelectedSpellErrataTest(unittest.TestCase):
    def test_publisher_changes_are_bounded_by_exact_printed_headings(self):
        corrections = AUDIT['correction_blocks'](
            ' Call Lightning (p. 220). Center location.\n [New] Clone (p. 222). Vessel.\n'
            ' Color Spray (p. 222). Timing.\n')
        self.assertEqual(corrections['Call Lightning', 220].strip(), 'Center location.')
        self.assertEqual(corrections['Clone', 222].strip(), 'Vessel.')
        with self.assertRaisesRegex(ValueError, 'Source marker changed'):
            AUDIT['check_markers'](corrections['Call Lightning', 220], ('Timing',), 'wrong heading')

    def test_spell_section_is_complete_through_fifth_and_separates_general_darkvision(self):
        report = json.loads((ROOT / 'catalog/selected-spell-errata-2014.json').read_bytes())
        rows = {row['spellId'].rsplit(':', 1)[-1]: row for row in report['witnesses']}
        self.assertEqual(len(rows), report['selectedCount'])
        self.assertEqual(report['spellSectionCounts'], {
            'spellHeadings': 28, 'throughFifthCircle': 17, 'higherCircle': 11, 'spellListHeadings': 2,
        })
        self.assertEqual(len(rows), 17)
        self.assertEqual({slug for slug, row in rows.items() if row['disposition'] == 'in-card-2014-variant'},
                         {'acid-splash', 'call-lightning', 'color-spray', 'contagion', 'find-familiar',
                          'find-steed', 'levitate', 'sanctuary', 'sleet-storm', 'unseen-servant'})
        self.assertEqual(rows['revivify']['disposition'], 'already-in-srd-card')
        self.assertNotIn('darkvision', rows)
        self.assertEqual(report['darkvisionAdventuringRule']['mechanicId'], 'srd51:2014:mechanic:darkvision')
        self.assertEqual(report['darkvisionAdventuringRule']['playerHandbookPage'], 183)
        self.assertEqual(rows['sleet-storm']['errataPdfPage'], 5)
        self.assertEqual(rows['call-lightning']['playerHandbookPage'], 220)

    def test_section_boundary_requires_a_standalone_unambiguous_heading(self):
        split = AUDIT['split_before_heading']
        self.assertEqual(split('General Spells note\nSpells\nContagion (p. 227).', 'Spells'),
                         ['General Spells note\n', '\nContagion (p. 227).'])
        for text in ['General Spells note', 'Spells\nOne\nSpells\nTwo']:
            with self.assertRaisesRegex(ValueError, 'Unexpected PHB errata section boundary'):
                split(text, 'Spells')

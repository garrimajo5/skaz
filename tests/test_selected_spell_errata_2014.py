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

    def test_explicit_2014_notes_and_held_source_choices_have_separate_evidence(self):
        report = json.loads((ROOT / 'catalog/selected-spell-errata-2014.json').read_bytes())
        rows = {row['spellId'].rsplit(':', 1)[-1]: row for row in report['witnesses']}
        self.assertEqual(len(rows), report['selectedCount'])
        self.assertEqual(len(rows), 15)
        self.assertEqual({slug for slug, row in rows.items() if row['disposition'] == 'in-card-2014-variant'},
                         {'acid-splash', 'call-lightning', 'color-spray', 'find-familiar',
                          'find-steed', 'sleet-storm', 'unseen-servant'})
        self.assertEqual({slug for slug, row in rows.items() if row['disposition'] == 'awaiting-source-choice-78'},
                         {'levitate', 'sanctuary'})
        self.assertEqual(rows['sleet-storm']['errataPdfPage'], 5)
        self.assertEqual(rows['call-lightning']['playerHandbookPage'], 220)

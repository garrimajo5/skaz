import json
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1]
AUDIT = runpy.run_path(str(ROOT / 'scripts/audit-rise-spell-supplements-2014.py'))


class RiseSpellEvidenceTest(unittest.TestCase):
    def test_only_the_expected_number_and_version_in_the_footer_are_removed(self):
        body = 'Range: 30 feet.\nVersion tag v0.2 or number 30 in the body remain visible.'
        first = '29\n29\nThe Rise of Tiamat | Spells\n' + body
        second = '30\n30\nThe Rise of Tiamat v0.2 | Spells\n' + body
        normalize = AUDIT['normalized_page']
        self.assertEqual(normalize(first, 29, ''), normalize(second, 30, ' v0.2'))
        self.assertIn('v0.2 or number 30', normalize(second, 30, ' v0.2'))
        self.assertNotEqual(normalize(first.replace('30 feet', '29 feet'), 29, ''), normalize(first, 29, ''))
        for malformed in (first.replace('29\n29', '29\n28'), first + '\n' + first):
            with self.assertRaisesRegex(ValueError, 'Unconfirmed Rise spell page footer'):
                normalize(malformed, 29, '')

    def test_published_mapping_keeps_the_cross_reference_outside_the_descriptions(self):
        report = json.loads((ROOT / 'catalog/rise-spell-supplements-2014.json').read_bytes())
        spells = report['spellHeadings']
        self.assertEqual(len(spells), 37)
        self.assertEqual(sum(row['level'] <= 5 for row in spells.values()), 33)
        self.assertNotIn('Permanent Image', spells)
        self.assertEqual(report['permanentImageCrossReference']['spellId'], 'srd51:2014:spell:major-image')
        self.assertEqual(report['permanentImageCrossReference']['section'], 'higher-slot-casting')
        self.assertEqual(len(set(row['spellId'] for row in spells.values())), 37)
        for source in report['sources']:
            first, last = source['spellPages']
            self.assertEqual(len(report['normalizedSpellPageSha256']), last - first + 1)
            self.assertTrue(all(0 <= row['pageOffset'] <= last - first for row in spells.values()))

import json
import runpy
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
audit = runpy.run_path(str(ROOT / 'scripts/audit-srd-monster-alignments.py'))
classify, from_statblock = audit['classify'], audit['from_statblock']


class MonsterAlignmentTests(unittest.TestCase):
    def test_pdf_spacing_does_not_change_a_fixed_alignment(self):
        self.assertEqual(classify('lawful evi l'), {'kind': 'fixed', 'values': ['lawful-evil']})
        self.assertEqual(classify('unali gned'), {'kind': 'unaligned', 'values': []})

    def test_restrictions_and_probabilities_are_preserved(self):
        self.assertEqual(classify('any non-\u00ad\u2010good alignment')['values'],
                         ['lawful-neutral', 'neutral', 'chaotic-neutral', 'lawful-evil', 'neutral-evil', 'chaotic-evil'])
        self.assertEqual(classify('neutral good (50%) or neutral evil (50%)'),
                         {'kind': 'weighted', 'values': ['neutral-good', 'neutral-evil'], 'percentages': [50, 50]})
        self.assertEqual(len(classify('any alignment')['values']), 9)
        for unsupported in ('usually neutral', 'lawful evil (5%) or chaotic good (50%)',
                            'neutral good (50%) or neutral good (50%)'):
            with self.subTest(unsupported=unsupported), self.assertRaises(ValueError):
                classify(unsupported)

    def test_missing_alignment_does_not_borrow_the_next_statblock(self):
        text = 'Test Large beast Armor Class 12 Next Medium fey, lawful good Armor Class 14'
        with self.assertRaisesRegex(ValueError, 'Missing alignment'):
            from_statblock(text, 'Test')
        self.assertEqual(from_statblock(text, 'Next'), {'kind': 'fixed', 'values': ['lawful-good']})

    def test_catalog_examples_keep_source_and_variant_inheritance(self):
        source = json.loads((ROOT / 'catalog/srd51-monster-alignments.json').read_text(encoding='utf-8'))
        entries = source['entries']
        self.assertEqual(len(entries), 322)
        prefix = audit['PREFIX']
        self.assertEqual(entries[prefix + 'cloud-giant']['page'], 312)
        self.assertEqual(entries[prefix + 'cloud-giant']['alignment']['percentages'], [50, 50])
        self.assertEqual(entries[prefix + 'bandit']['alignment']['kind'], 'restricted')
        self.assertEqual(entries[prefix + 'half-red-dragon-veteran']['alignment']['kind'], 'any')
        self.assertEqual(entries[prefix + 'will-o-wisp']['alignment']['values'], ['chaotic-evil'])
        for variant in ('diseased-giant-rat', 'swarm-of-insects-beetles', 'swarm-of-insects-centipedes',
                        'swarm-of-insects-spiders', 'swarm-of-insects-wasps'):
            with self.subTest(variant=variant):
                entry = entries[prefix + variant]
                self.assertEqual(entry['alignment'], entries[entry['inheritedFrom']]['alignment'])
                self.assertEqual(entry['alignment']['kind'], 'unaligned')

import json
import runpy
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
audit = runpy.run_path(str(ROOT / 'scripts/audit-srd-monster-languages.py'))
classify = audit['classify']


class MonsterLanguagesTests(unittest.TestCase):
    def test_explicit_none_differs_from_an_unknown_or_unreadable_clause(self):
        self.assertEqual(classify('—'), {'kind': 'none'})
        for value in ('?', '', 'Common or Elvish'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                classify(value)

    def test_named_speech_and_comprehension_are_separate(self):
        self.assertEqual(classify("Auran, understand s Common but doesn't speak it"),
                         {'kind': 'specified', 'spoken': ['auran'], 'understoodOnly': ['common']})
        self.assertEqual(classify("understands all languages it knew in life but can't speak"),
                         {'kind': 'specified', 'understandingDependsOn': 'in-life'})
        for value in ("understands commands given in any language but can't speak", 'all'):
            result = classify(value)
            self.assertNotIn('spoken', result)
        self.assertTrue(classify("understands commands given in any language but can't speak")
                        ['understandsCommandsInAnyLanguage'])
        self.assertTrue(classify('all')['speaksAll'])

    def test_distance_and_restriction_do_not_add_a_language(self):
        self.assertEqual(classify('Abyssal, telepathy 60 ft. (works only with creatures that understand Abyssal)'),
                         {'kind': 'specified', 'spoken': ['abyssal'],
                          'telepathy': {'feet': 60, 'requiresUnderstanding': 'abyssal'}})
        self.assertEqual(classify('telepathy 120 ft.'), {'kind': 'specified', 'telepathy': {'feet': 120}})

    def test_form_and_choices_preserve_guaranteed_values_and_limits(self):
        self.assertEqual(classify("Common (can't speak in bear form)"),
                         {'kind': 'specified', 'spoken': ['common'], 'cannotSpeakInForm': 'bear'})
        self.assertEqual(classify('any one language (usuall y Common)'),
                         {'kind': 'specified', 'choice': {'count': 1, 'typical': 'common'}})
        self.assertEqual(classify('Common plus up to five other languages'),
                         {'kind': 'specified', 'spoken': ['common'],
                          'choice': {'maxCount': 5, 'otherLanguages': True}})

    def test_verified_entries_match_alignment_locators_and_preserve_variants(self):
        language = json.loads((ROOT / 'catalog/srd51-monster-languages.json').read_text(encoding='utf-8'))
        alignment = json.loads((ROOT / 'catalog/srd51-monster-alignments.json').read_text(encoding='utf-8'))
        self.assertEqual(language['counts'], {'none': 128, 'specified': 194})
        self.assertEqual(language['sourceSha256'], alignment['sourceSha256'])
        self.assertEqual(set(language['entries']), set(alignment['entries']))
        derived = []
        for entry_id, row in language['entries'].items():
            locator = alignment['entries'][entry_id]
            self.assertEqual(row['page'], locator['page'])
            self.assertEqual(row.get('inheritedFrom'), locator.get('inheritedFrom'))
            if 'inheritedFrom' in row:
                derived.append(entry_id)
                self.assertEqual(row['languages'], language['entries'][row['inheritedFrom']]['languages'])
        self.assertEqual(len(derived), 5)

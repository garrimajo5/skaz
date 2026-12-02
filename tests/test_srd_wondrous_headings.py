import runpy
import unittest
from pathlib import Path


audit = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts/audit-srd-wondrous-headings.py'))


class FixturePage:
    def __init__(self, text, spans):
        self.text = text
        self.spans = spans

    def extract_text(self, visitor_text):
        for font, chunk in self.spans:
            visitor_text(chunk, None, None, {'/BaseFont': '/Subset+' + font}, None)
        return self.text


class WondrousHeadingAuditTests(unittest.TestCase):
    def test_fragmented_title_excludes_the_page_number(self):
        title = 'Amulet of Proof against Detection and Location'
        spans = [('GillSans-SemiBold', part) for part in ('207', 'Am', 'ulet of Proof', 'against Detection and Location')]
        spans += [('Cambria-Italic', ' Wondrous item, uncommon (requires attunement)')]
        page = FixturePage(title + ' Wondrous item, uncommon Body.', spans)
        self.assertEqual(audit['headings_on_page'](page, 207), [
            {'nameEn': title, 'page': 207, 'heading': 'Wondrous item, uncommon'}
        ])

    def test_extra_type_label_or_wrong_spelling_is_detected(self):
        spans = [('GillSans-SemiBold', 'Amulet of Health'), ('Cambria-Italic', 'Wondrous item, rare')]
        with self.assertRaisesRegex(ValueError, 'Unmatched Wondrous item heading'):
            audit['headings_on_page'](
                FixturePage('Amulet of Health Wondrous item, rare Other item Wondrous item, uncommon', spans), 207)
        with self.assertRaisesRegex(ValueError, 'Title does not match'):
            audit['headings_on_page'](FixturePage('Amulet of Wealth Wondrous item, rare', spans), 207)

    def test_coverage_requires_unique_names_on_the_source_page(self):
        headings = [{'nameEn': 'Amulet of Health', 'page': 207}, {'nameEn': 'Bag of Beans', 'page': 209}]
        card = ('srd51:2014:item:amulet-of-health', 'Amulet of Health', 207)
        report = audit['coverage'](headings, [card])
        self.assertEqual((report['expectedHeadings'], report['preparedHeadings']), (2, 1))
        self.assertEqual(report['missing'], headings[1:])
        for cards in ([(*card[:2], 208)], [card, card], [('unknown', 'Unknown item', None)]):
            with self.subTest(cards=cards), self.assertRaisesRegex(ValueError, 'Unexpected Wondrous item card'):
                audit['coverage'](headings, cards)



class WondrousFamilyAuditTests(unittest.TestCase):
    def test_partial_family_does_not_count_a_completed_heading(self):
        heading = {'nameEn': 'Bag of Tricks', 'page': 210}
        variants = [
            {'id': 'srd51:2014:item:' + color.lower() + '-bag-of-tricks', 'nameEn': color + ' Bag of Tricks'}
            for color in ('Gray', 'Rust', 'Tan')
        ]
        groups = [{'heading': heading['nameEn'], 'pages': [210, 211], 'variants': variants}]
        cards = [(entry['id'], entry['nameEn'], 210) for entry in variants]
        report = audit['coverage']([heading], cards[:2], groups)
        self.assertEqual((report['preparedHeadings'], report['preparedVariants']), (0, 2))
        self.assertEqual(report['missing'], [heading])
        report = audit['coverage']([heading], cards, groups)
        self.assertEqual((report['preparedHeadings'], report['preparedVariants']), (1, 3))
        with self.assertRaisesRegex(ValueError, 'Unexpected Wondrous item card'):
            audit['coverage']([heading], [('srd51:2014:item:bag-of-tricks', heading['nameEn'], 210)], groups)
        variant_id, name, page = cards[-1]
        for wrong in [('srd51:2014:item:other-bag', name, page), (variant_id, name, page + 1)]:
            with self.subTest(wrong=wrong), self.assertRaisesRegex(ValueError, 'Unexpected Wondrous item card'):
                audit['coverage']([heading], [*cards[:-1], wrong], groups)

    def test_crystal_ball_named_specializations_and_ordinary_card(self):
        source = ('Crystal Ball Wondrous item, very rare or legendary The variants are legendary. '
                  'Crystal Ball of Mind Reading. Crystal Ball of Telepathy. Crystal Ball of True Seeing.')
        variants = audit['variants_for']('Crystal Ball', source)
        self.assertEqual([entry['rarity'] for entry in variants], ['very-rare', 'legendary', 'legendary', 'legendary'])
        self.assertEqual(variants[-1]['id'], 'srd51:2014:item:crystal-ball-of-true-seeing')
        with self.assertRaisesRegex(ValueError, 'Incomplete SRD variant table'):
            audit['variants_for']('Crystal Ball', source.replace('Crystal Ball of Telepathy.', ''))

    def test_stone_and_frost_split_without_merging_their_ids(self):
        source = ('Type Strength Rarity Hill giant 21 Rare Stone/frost giant 23 Very rare '
                  'Fire giant 25 Very rare Cloud giant 27 Legendary Storm giant 29 Legendary')
        variants = audit['variants_for']('Belt of Giant Strength', source)
        self.assertEqual(len(variants), 6)
        self.assertNotEqual(variants[1]['id'], variants[2]['id'])
        self.assertEqual([(entry['strength'], entry['rarity']) for entry in variants[1:3]],
                         [(23, 'very-rare'), (23, 'very-rare')])

if __name__ == '__main__':
    unittest.main()

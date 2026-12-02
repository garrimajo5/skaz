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
        report = audit['coverage'](headings, [('Amulet of Health', 207)])
        self.assertEqual((report['expectedHeadings'], report['preparedHeadings']), (2, 1))
        self.assertEqual(report['missing'], headings[1:])
        for cards in ([('Amulet of Health', 208)], [('Amulet of Health', 207)] * 2):
            with self.subTest(cards=cards), self.assertRaisesRegex(ValueError, 'Unexpected Wondrous item card'):
                audit['coverage'](headings, cards)


if __name__ == '__main__':
    unittest.main()

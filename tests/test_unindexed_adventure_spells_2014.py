from pathlib import Path
import json
import runpy
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
AUDIT = runpy.run_path(str(ROOT / 'scripts/audit-unindexed-adventure-spells-2014.py'))


class AdventureSpellEvidenceTest(unittest.TestCase):
    def make_toc(self, links, title='Princes of the Apocalypse'):
        anchors = ''.join(f'<a href="{href}">{label}</a>' for label, href in links.items())
        return f'<h1>{title}</h1><div class="compendium-toc-full-text">{anchors}</div>'

    def test_explicit_spell_appendix_survives_empty_filter(self):
        title = 'Princes of the Apocalypse'
        labels = AUDIT['TOC_LABELS']['pota']
        links = {label: item[0] for label, item in labels.items()}
        findings = AUDIT['inspect_toc'](self.make_toc(links), 'pota', title)
        self.assertEqual([row['kind'] for row in findings['selectedHeadings']],
                         ['standalone-spell-appendix', 'spell-list', 'spell-descriptions'])
        self.assertFalse(findings['fullBookBodyCompared'])
        with self.assertRaisesRegex(ValueError, 'Missing selected heading'):
            AUDIT['inspect_toc'](self.make_toc({'Introduction': '/sources/pota/chapter'}), 'pota', title)

    def test_toc_rejects_wrong_title_and_retargeted_appendix(self):
        title = 'Princes of the Apocalypse'
        links = {label: item[0] for label, item in AUDIT['TOC_LABELS']['pota'].items()}
        with self.assertRaisesRegex(ValueError, 'Wrong title'):
            AUDIT['inspect_toc'](self.make_toc(links, title='Marketplace'), 'pota', title)
        links['Spell Descriptions'] = '/sources/other/chapters'
        with self.assertRaisesRegex(ValueError, 'Changed selected chapter'):
            AUDIT['inspect_toc'](self.make_toc(links), 'pota', title)

    def test_toc_distinguishes_unclassified_heading_from_known_location(self):
        links = {'Halls of Sacred Spells': '/compendium/adventures/oota/gracklstugh#HallsofSacredSpells',
                 'New Spells': '/sources/oota/new-spells'}
        findings = AUDIT['inspect_toc'](self.make_toc(links, 'Out of the Abyss'), 'oota', 'Out of the Abyss')
        self.assertEqual([row['kind'] for row in findings['selectedHeadings']],
                         ['location', 'unclassified-heading'])

    def test_workspace_requires_explicit_empty_source_filter(self):
        evidence = {'sourceFilters': [{'filterValue': 10, 'rows': 0, 'selectedTitle': 'PotA',
                                       'url': 'https://www.dndbeyond.com/spells?filter-source=10'}]}
        self.assertEqual(AUDIT['confirmed_empty'](evidence, 10)['rows'], 0)
        with self.assertRaisesRegex(ValueError, 'explicit empty filter'):
            AUDIT['confirmed_empty'](evidence, 9)
        evidence['sourceFilters'][0]['rows'] = 1
        with self.assertRaisesRegex(ValueError, 'explicit empty filter'):
            AUDIT['confirmed_empty'](evidence, 10)

    def make_frozen(self, injected=''):
        url = AUDIT['FROZEN_URL']
        links = ''.join(f'<a href="/spells/{number}-{slug}">{name}</a>'
                        for slug, (number, name, _) in AUDIT['SPELL_CARDS'].items())
        # Minimal structural fixture for the classification check.
        disease = ('Frigid woe is a special disease. It cannot be cured by conventional treatment or magic. '
                   'Use a manufactured antidote.')
        return (f'<link rel="canonical" href="{url}"><h1>Frozen Sick</h1>'
                f'<div class="p-article-content"><p>{disease}</p>{links}{injected}</div>'
                '<a href="/spells/99999-navigation">Outside the body</a>')

    def test_adventure_spell_links_and_disease_are_scoped_to_body(self):
        finding = AUDIT['inspect_frozen'](self.make_frozen())
        self.assertEqual(len(finding['officialLinkedSpells']), 3)
        self.assertEqual(finding['frigidWoe']['kind'], 'adventure-disease')
        self.assertFalse(finding['frigidWoe']['changeToSharedHealingSpells'])
        self.assertFalse(finding['bookChapterCompared'])
        self.assertFalse(finding['unlinkedReferencesExhaustive'])
        with self.assertRaisesRegex(ValueError, 'need review'):
            AUDIT['inspect_frozen'](self.make_frozen('<a href="/spells/99999-new">New spell</a>'))
        with self.assertRaisesRegex(ValueError, 'disease exception'):
            AUDIT['inspect_frozen'](self.make_frozen().replace('manufactured antidote', 'healing spell'))

    def test_publisher_card_needs_in_body_2014_attribution(self):
        url = 'https://www.dndbeyond.com/spells/2065-detect-magic'
        card = (f'<link rel="canonical" href="{url}"><h1>Detect Magic</h1>'
                '<section class="detail-content"><p class="source spell-source">Basic Rules (2014), pg. 231</p>'
                '</section>')
        self.assertEqual(AUDIT['inspect_spell_card'](card, 'detect-magic')['providerCardId'], 2065)
        for spoof in (card.replace('(2014)', '(2024)'), card.replace(' spell-source', ''),
                      card.replace('2065', '9999'), card.replace('Detect Magic', 'Darkness')):
            with self.subTest(spoof=spoof), self.assertRaises(ValueError):
                AUDIT['inspect_spell_card'](spoof, 'detect-magic')

    def test_marketplace_headers_without_body_preserve_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            url = 'https://www.dndbeyond.com/sources/pota/appendix-b-spells'
            receipt = {'requestedUrl': url, 'finalUrl': 'https://marketplace.dndbeyond.com/adventures/SRC-00010',
                       'status': 200, 'outcome': 'capture-error', 'errorType': 'TimeoutError',
                       'bodyFile': None, 'bytes': None, 'sha256': None,
                       'capturedAt': '2026-12-08T00:57:10+00:00', 'retried': False}
            body_path = path / 'book.html'
            (path / 'capture.json').write_text(json.dumps({body_path.name: receipt}), encoding='utf-8')
            capture = AUDIT['Captures'](path)
            self.assertEqual(capture.unavailable(body_path.name, url)['errorType'], 'TimeoutError')
            body_path.write_text('Marketplace offer', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'partial-capture'):
                capture.unavailable(body_path.name, url)
            with self.assertRaisesRegex(ValueError, 'URL/status/bytes/SHA'):
                capture.complete(body_path.name, url)

    def test_playable_entry_requires_unique_exact_name_and_rules(self):
        good = {'id': 'srd51:2014:spell:detect-magic', 'ruleset': '5e-2014', 'kind': 'spell',
                'name': {'en': 'Detect Magic'}, 'source': {'usage': 'cc-by-4.0'},
                'text': 'Rules in the catalogue', 'spell': {'level': 1}}
        check = AUDIT['installed_spell']
        self.assertEqual(check([good], 'detect magic', srd=True, level=1), good['id'])
        for cards in ([dict(good, ruleset='5e-2024')], [dict(good, text=' ')],
                      [dict(good, source={'usage': 'reference-only'})], [good, dict(good)]):
            with self.assertRaisesRegex(ValueError, 'unique playable'):
                check(cards, 'Detect Magic', srd=True)

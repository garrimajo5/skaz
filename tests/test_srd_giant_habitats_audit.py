import json
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = runpy.run_path(str(ROOT / 'scripts/audit-srd51-giant-habitats.py'))
PATH = '/monsters/16867-frost-giant'
FROST = next(entry for entry in json.loads((ROOT / 'catalog/srd51-giants.json').read_bytes())['entries']
             if entry['id'] == 'srd51:2014:monster:frost-giant')


def fixture():
    abilities = ''.join(
        f'<div class="ability-block__stat"><div>{key.upper()}</div> <span>{score}</span></div>'
        for key, score in FROST['monster']['abilities'].items()
    )
    return f'''
<h1 class="page-title">Frost Giant</h1>
<span id="legacy-badge">Legacy</span>
<a class="mon-stat-block__name-link" href="{PATH}">Frost Giant</a>
<div class="mon-stat-block__meta">Huge Giant, Neutral Evil</div>
<div class="mon-stat-block__attribute">Armor Class 15 <span>(QA)</span></div>
<div class="mon-stat-block__attribute">Hit Points 138</div>
<div class="mon-stat-block__attribute">Speed 40 ft.</div>
{abilities}
<div class="mon-stat-block__tidbit">Challenge 8</div>
<footer>
  <p class="environment-tags">Habitat: <span class="environment-tag">Arctic</span> <span class="environment-tag">Mountain</span></p>
  <p class="monster-source">Basic Rules (2014), pg. 128</p>
</footer>
<div><span class="environment-tag">Urban</span></div>
'''


class GiantHabitatEvidenceTest(unittest.TestCase):
    def test_primary_card_environment_ignores_tags_outside_the_habitat_group(self):
        self.assertEqual(SCRIPT['inspect_card'](fixture(), PATH, FROST), (128, ['arctic', 'mountain']))

    def test_missing_habitat_returns_no_labels_only_with_explicit_permission(self):
        no_habitat = '\n'.join(line for line in fixture().splitlines() if 'class="environment-tags"' not in line)
        with self.assertRaises(ValueError):
            SCRIPT['inspect_card'](no_habitat, PATH, FROST)
        self.assertEqual(SCRIPT['inspect_card'](no_habitat, PATH, FROST, allow_missing_habitat=True), (128, []))
        with self.assertRaises(ValueError):
            SCRIPT['inspect_card'](fixture().replace('>Mountain<', '>Unknown Realm<'),
                                   PATH, FROST, allow_missing_habitat=True)

    def test_comma_in_exact_subtype_is_distinct_from_the_alignment_delimiter(self):
        entry = {
            **FROST,
            'id': 'srd51:2014:monster:quasit',
            'monster': {**FROST['monster'], 'type': 'fiend'},
        }
        html = fixture().replace('Huge Giant, Neutral Evil', 'Huge Fiend (Demon, Shapechanger), Neutral Evil')
        self.assertEqual(SCRIPT['inspect_card'](html, PATH, entry), (128, ['arctic', 'mountain']))
        with self.assertRaises(ValueError):
            SCRIPT['inspect_card'](html.replace('Demon, Shapechanger', 'Demon, Devil'), PATH, entry)

    def test_edition_link_stats_and_habitat_mismatches_fail_closed(self):
        for before, after in [
            ('Basic Rules (2014)', 'Basic Rules (2024)'),
            (f'href="{PATH}"', 'href="/monsters/5195001-frost-giant"'),
            ('Hit Points 138', 'Hit Points 149'),
            ('Huge Giant,', 'Huge Giant (Shapechanger),'),
            ('id="legacy-badge"', 'id="other"'),
            ('Habitat:', 'Other metadata:'),
            ('>Mountain<', '>Unknown Realm<'),
            ('>Mountain<', '>Arctic<'),
        ]:
            with self.subTest(after=after), self.assertRaises(ValueError):
                SCRIPT['inspect_card'](fixture().replace(before, after), PATH, FROST)


if __name__ == '__main__':
    unittest.main()

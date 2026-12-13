"""Verify the spells in both public Princes of the Apocalypse Online Supplements."""
import argparse
from collections import Counter
import hashlib
from io import BytesIO
from pathlib import Path
import re
import runpy
import json

from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[1]
HELPERS = runpy.run_path(str(Path(__file__).with_name('audit-hotdq-spell-supplements-2014.py')))
SPELL_HEADING = HELPERS['HEADING']
BASE = 'https://media.wizards.com/2015/downloads/dnd/'
SOURCES = (
    ('pota-supplement-v1.pdf', 'PrincesApocalypse_AdvSupplementv1.0.pdf',
     '4140d76e9b1f782c8ee318b4dd2c1ad732338c9a3c42fe1eb5d30982fd38a5e0'),
    ('pota-supplement-pf-v1.pdf', 'PrincesApocalypse_AdvSupplementv1.0_PrinterFriendly.pdf',
     'b8e7d7c8619291f1e607f6a998c8a80d192d5c437318227fb6112468b2222b55'),
)
ALIASES = {
    'evardsblacktentacles': 'blacktentacles',
    'melfsacidarrow': 'acidarrow',
}


def normalized_name(text):
    return re.sub(r'[^a-z]', '', text.lower())


def collect_pdf(capture, source):
    filename, locator, digest = source
    data = (capture / filename).read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f'Unexpected SHA-256 for {filename}')
    pages = PdfReader(BytesIO(data)).pages
    if len(pages) != 55 or 'April 8, 2015 (version 1)' not in pages[0].extract_text():
        raise ValueError(f'Unexpected version or extent for {filename}')
    headings = {}
    hashes = []
    for number in range(39, 56):
        font_headings = set()

        def collect_heading(text, _matrix, _text_matrix, font, _size):
            if text.strip() and font and str(font.get('/BaseFont', '')).endswith('+MrsEavesRoman-SC700'):
                font_headings.add(text.strip())

        text = pages[number - 1].extract_text(visitor_text=collect_heading)
        found = SPELL_HEADING.findall(text)
        if len(found) != len(re.findall(r'^Casting Time:', text, re.M)):
            raise ValueError(f'Spell count mismatch in {filename} on page {number}')
        if {name for name, _ in found} != {name for name in font_headings if name.lower() != 'spells'}:
            raise ValueError(f'Typographic heading mismatch in {filename} on page {number}')
        for name, level in found:
            key = normalized_name(name)
            if key in headings:
                raise ValueError(f'Duplicate source heading {name} in {filename}')
            headings[key] = {'page': number, 'level': int(level or '0')}
        hashes.append(hashlib.sha256(' '.join(text.split()).encode('utf-8')).hexdigest())
    if len(headings) != 84:
        raise ValueError(f'Expected 84 spells in {filename}')
    return headings, {
        'url': BASE + locator, 'sha256': digest, 'bytes': len(data),
        'spellPages': [39, 55], 'normalizedSpellPageSha256': hashes,
    }


def audit(capture):
    (headings, color), (print_headings, print_source) = (
        collect_pdf(capture, source) for source in SOURCES
    )
    if headings != print_headings or color['normalizedSpellPageSha256'] != print_source['normalizedSpellPageSha256']:
        raise ValueError('The two spell sections differ')
    verified_cards = HELPERS['shipped_cards'](ROOT)
    by_name = {normalized_name(name): row for name, row in verified_cards.items()}
    if len(by_name) != len(verified_cards):
        raise ValueError('Ambiguous normalized catalogue spell names')
    spells = {}
    counts = Counter()
    for heading, locator in headings.items():
        name = ALIASES.get(heading, heading)
        card = by_name.get(name)
        if not card or card['level'] != locator['level']:
            raise ValueError(f'Missing reviewed spell or level mismatch for {heading}')
        if card['id'] in spells:
            raise ValueError(f'Duplicate catalogue spell ID {card["id"]}')
        spells[card['id']] = {**locator, 'name': card['name']}
        counts[card['level']] += 1
    return {
        'schemaVersion': 1,
        'ruleset': '5e-2014',
        'release': 'April 8, 2015 (version 1)',
        'sources': [color, print_source],
        'verifiedSpells': len(spells),
        'throughFifth': sum(count for level, count in counts.items() if level <= 5),
        'countsByLevel': dict(sorted(counts.items())),
        'spells': dict(sorted(spells.items())),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('report', type=Path)
    args = parser.parse_args()
    args.report.write_bytes((json.dumps(audit(args.capture), ensure_ascii=False, indent=2) + '\n').encode('utf-8'))


if __name__ == '__main__':
    main()

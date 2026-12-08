"""Verify official Rise of Tiamat appendix versions against shipped 2014 cards."""
import argparse
from io import BytesIO
import json
from pathlib import Path
import re
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
HELPER = 'scripts/audit-hotdq-spell-supplements-2014.py'
SHARED = runpy.run_path(str(ROOT / HELPER))
SOURCES = (
    ('rise-supplement-v1.pdf', 'RiseTiamatSupplement.pdf',
     'd0a2214144644ef6d32bba86ac14b35325993904de6cb89092e1d00c5b3fe161',
     'October 2014 (version 1)', 29, 37, ''),
    ('rise-supplement-printer.pdf', 'RiseTiamatSupplement_Printer.pdf',
     '59d549ebcf6cd92d6ea658ec83e040873af96240ac88c2f45c4cbe2947474761',
     'October 2014 (version 1)', 29, 37, ''),
    ('rise-supplement-v0-2.pdf', 'RiseTiamatSupplementv0.2.pdf',
     '2c62ba3605753f6e0e8c825a4a4ac4c816d4c6e4f38370c9edc5152364083e60',
     'November 5, 2014 (version 2)', 30, 38, ' v0.2'),
)
REFERENCE = 'Permanent Image'


def normalized_page(text, page, version_label):
    footer = f'{page}\n{page}\nThe Rise of Tiamat{version_label} | Spells\n'
    if text.count(footer) != 1:
        raise ValueError(f'Unconfirmed Rise spell page footer: {page}')
    return ' '.join(text.replace(footer, '\n', 1).split())


def inspect_pdf(capture, source, cards):
    filename, locator, sha, release, first, last, label = source
    raw = (capture / filename).read_bytes()
    if SHARED['digest'](raw) != sha:
        raise ValueError(f'Unexpected PDF hash: {filename}')
    pages = PdfReader(BytesIO(raw)).pages
    if len(pages) != last or release not in pages[0].extract_text():
        raise ValueError(f'Unexpected PDF version or extent: {filename}')
    if not re.search(r'^Spells$', pages[first - 1].extract_text(), re.M):
        raise ValueError(f'Missing Spells section: {filename}')

    page_hashes = []
    locators = {}
    reference_page = None
    for number in range(first, last + 1):
        text, headings, refs = SHARED['read_spell_page'](pages[number - 1], {REFERENCE}, f'{filename} page {number}')
        page_hashes.append(SHARED['digest'](normalized_page(text, number, label).encode('utf-8')))
        SHARED['add_spell_locators'](locators, cards, headings, number - first)
        if REFERENCE in refs:
            clause = text.split(f'\n{REFERENCE}\n', 1)[1].split('\nPhantasmal Force\n', 1)[0]
            normalized_clause = ' '.join(clause.split()).lower()
            if reference_page is not None or not normalized_clause.startswith('refer to') or not all(
                phrase in normalized_clause for phrase in ('at higher levels', 'major image')
            ):
                raise ValueError(f'Changed Permanent Image cross-reference: {filename}')
            reference_page = number - first
    if len(locators) != 37 or sum(row['level'] <= 5 for row in locators.values()) != 33 or reference_page is None:
        raise ValueError(f'Unexpected spell counts: {filename}')
    source_record = {'url': SHARED['BASE'] + locator, 'sha256': sha, 'bytes': len(raw),
                     'release': release, 'spellPages': [first, last]}
    return source_record, dict(sorted(locators.items())), reference_page, page_hashes


def build(capture, repo):
    cards = SHARED['shipped_cards'](repo)
    results = [inspect_pdf(capture, source, cards) for source in SOURCES]
    _, headings, reference_page, page_hashes = results[0]
    if any((rows, offset, hashes) != (headings, reference_page, page_hashes) for _, rows, offset, hashes in results[1:]):
        raise ValueError('Rise spell sections differ after removing their exact page footer')
    card = cards['Major Image']
    return {
        'schemaVersion': 1,
        'ruleset': '5e-2014',
        'scope': 'published-Rise-of-Tiamat-supplement-spell-sections',
        'sources': [source for source, *_ in results],
        'normalizedSpellPageSha256': page_hashes,
        'spellHeadings': {name: {'spellId': row['spellId'], 'level': row['level'], 'pageOffset': row['page']}
                          for name, row in headings.items()},
        'permanentImageCrossReference': {'label': REFERENCE, 'pageOffset': reference_page, 'spellId': card['id'],
                                         'level': card['level'], 'section': 'higher-slot-casting'},
        'counts': {'spellHeadings': len(headings), 'throughFifthCircle': 33, 'separateCrossReferences': 1},
        'inputSha256': {HELPER: SHARED['digest']((ROOT / HELPER).read_bytes().replace(b'\r\n', b'\n'))},
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    report = build(args.capture, ROOT)
    args.output.write_bytes((json.dumps(report, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    print(json.dumps(report['counts']))

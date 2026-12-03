"""Audit damage evidence for the 24 cantrips in the pinned SRD 5.1 PDF.

This extractor supports these reviewed spell descriptions. Later circles need a
separate review of conditional damage, alternatives and summoned attacks.
"""
import argparse
import hashlib
import json
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE_SHA256 = '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0'
SOURCE_URL = 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf'
DAMAGE_TYPES = (
    'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
    'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
)
TYPED_DAMAGE = re.compile(r'\b\d+d\d+\s+(' + '|'.join(DAMAGE_TYPES) + r')\s+damage\b', re.I)
UNTYPED_CLAUSE = re.compile(r'\b(?:takes?|deals?)\s[^.!?]*\bdamage\b', re.I)
WEAPON_DIE = re.compile(r"\bweapon's damage die becomes a d8\b", re.I)


def normalize(text):
    text = re.sub(r'System\s+Reference\s+Document\s+5\.1\s+\d+', ' ', text)
    return re.sub(r'\s+', ' ', text).replace('’', "'").strip()


def spell_header(row):
    name = re.escape(normalize(row['nameEn']))
    school = re.escape(row['school'])
    level = row['level']
    if level == 0:
        subtitle = school + r'\s+cantrip'
    else:
        suffix = {1: 'st', 2: 'nd', 3: 'rd'}.get(level, 'th')
        subtitle = str(level) + suffix + r'\W*level\s+' + school
    return re.compile(name + r'\s+' + subtitle + r'\s*(?:\(ritual\))?\s*Casting Time:', re.I)


def description(text, row, following):
    start = spell_header(row).search(text)
    if start is None:
        raise ValueError(f"Missing spell header: {row['nameEn']}")
    next_start = spell_header(following).search(text, start.end())
    if next_start is None:
        raise ValueError(f"Missing following spell header: {following['nameEn']}")
    return text[start.end():next_start.start()].strip()


def classify(text):
    types = sorted({match.lower() for match in TYPED_DAMAGE.findall(text)})
    if any(not TYPED_DAMAGE.search(clause) for clause in UNTYPED_CLAUSE.findall(text)):
        raise ValueError('Damage clause needs source review')
    if WEAPON_DIE.search(text):
        if types:
            raise ValueError('Mixed weapon and direct damage needs source review')
        return {'kind': 'weapon-modifier'}
    return {'kind': 'direct', 'types': types} if types else {'kind': 'none'}


def audit(pdf):
    from pypdf import PdfReader

    if hashlib.sha256(pdf.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError('PDF hash differs from the pinned SRD 5.1')
    index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
    if index['sourceSha256'] != SOURCE_SHA256 or index['sourceUrl'] != SOURCE_URL:
        raise ValueError('Spell index is from another source')
    reader = PdfReader(pdf)

    @lru_cache(maxsize=None)
    def page_text(page):
        return normalize(reader.pages[page - 1].extract_text())

    entries = {}
    spells = index['entries']
    for row, following in zip(spells, spells[1:]):
        if row['level'] != 0:
            continue
        page = row['page']
        text = ' '.join(page_text(n) for n in range(page, following['page'] + 1))
        try:
            damage = classify(description(text, row, following))
        except ValueError as error:
            raise ValueError(f"{row['nameEn']} (page {page}): {error}") from error
        entries[row['id']] = {'page': page, 'damage': damage}
    if len(entries) != 24:
        raise ValueError(f'Expected 24 reviewed cantrips, found {len(entries)}')
    return {
        'schemaVersion': 1,
        'ruleset': '5e-2014',
        'sourceUrl': SOURCE_URL,
        'sourceSha256': SOURCE_SHA256,
        'usage': 'cc-by-4.0',
        'scope': 'srd51-cantrips',
        'counts': dict(sorted(Counter(row['damage']['kind'] for row in entries.values()).items())),
        'entries': entries,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    output = parser.add_mutually_exclusive_group()
    output.add_argument('--check', type=Path)
    output.add_argument('--output', type=Path)
    args = parser.parse_args()
    result = audit(args.pdf)
    if args.check:
        if result != json.loads(args.check.read_text(encoding='utf-8')):
            raise SystemExit('Recorded damage evidence differs from the pinned PDF')
        print(f"Verified {len(result['entries'])} cantrips: {result['counts']}")
    else:
        payload = json.dumps(result, indent=2) + '\n'
        if args.output:
            args.output.write_text(payload, encoding='utf-8', newline='\n')
        else:
            print(payload, end='')


if __name__ == '__main__':
    main()

"""Audit damage evidence for SRD 5.1 cantrips and first-level spells.

The supported descriptions were reviewed in the pinned PDF. Later circles need
a separate review of conditional damage, alternatives and summoned attacks.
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
ROLL = r'\d+d\d+(?:\s*\+\s*\d+)?'
TYPE = '|'.join(DAMAGE_TYPES)
TYPED_DAMAGE = re.compile(r'\b' + ROLL + r'\s+(' + TYPE + r')\s+damage\b', re.I)
UNTYPED_CLAUSE = re.compile(r'\b(?:takes?|deals?)\s[^.!?]*\bdamage\b', re.I)
NON_DAMAGE_CLAUSES = re.compile(
    r'\btakes? no (?:falling )?damage\b|'
    r'\btakes? damage, (?:the target can make|or someone uses)\b',
    re.I,
)
HALF_DAMAGE = re.compile(r'\btakes? half as much damage\b', re.I)
WEAPON_DIE = re.compile(r"\bweapon's damage die becomes a d8\b", re.I)
WEAPON_ADDITION = re.compile(
    r'\b(?:your weapon attacks deal|you deal) an extra ' + ROLL
    + r'(?:\s+(' + TYPE + r'))?\s+damage'
    + r'\s+(?:on a hit\b|to the target whenever you hit it with a weapon attack\b)',
    re.I,
)
QUALIFYING_REACTION = re.compile(r'^1 reaction, which you take in response to being damaged by a creature\b', re.I)
SCOPES = {0: ('srd51-cantrips', 24), 1: ('srd51-level-one', 49)}


def normalize(text):
    text = re.sub(r'System\s+Reference\s+Document\s+5\.1\s+\d+', ' ', text)
    uniform = re.sub(r'\s+', ' ', text).replace('’', "'").strip()
    return re.sub(r'\btransmutatio n\b', 'transmutation', uniform)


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
    weapon_bonus = WEAPON_ADDITION.search(text)
    direct_text = WEAPON_ADDITION.sub('', text)
    types = sorted({match.lower() for match in TYPED_DAMAGE.findall(direct_text)})
    candidates = NON_DAMAGE_CLAUSES.sub('', direct_text)
    if types:
        candidates = HALF_DAMAGE.sub('', candidates)
    if any(not TYPED_DAMAGE.search(clause) for clause in UNTYPED_CLAUSE.findall(candidates)):
        raise ValueError('Damage clause needs source review')
    if weapon_bonus or WEAPON_DIE.search(text):
        if types:
            raise ValueError('Mixed weapon and direct damage needs source review')
        weapon_type = weapon_bonus.group(1) if weapon_bonus else None
        return {'kind': 'weapon-modifier', 'types': [weapon_type.lower()]} if weapon_type else {'kind': 'weapon-modifier'}
    if types:
        damage = {'kind': 'direct', 'types': types}
        if QUALIFYING_REACTION.match(text):
            damage['trigger'] = 'response-to-damage'
        return damage
    return {'kind': 'none'}


def audit(pdf, level):
    from pypdf import PdfReader

    if hashlib.sha256(pdf.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError('PDF hash differs from the pinned SRD 5.1')
    index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
    if index['sourceSha256'] != SOURCE_SHA256 or index['sourceUrl'] != SOURCE_URL:
        raise ValueError('Spell index is from another source')
    scope, expected_count = SCOPES[level]
    reader = PdfReader(pdf)

    @lru_cache(maxsize=None)
    def page_text(page):
        return normalize(reader.pages[page - 1].extract_text())

    entries = {}
    spells = index['entries']
    for row, following in zip(spells, spells[1:]):
        if row['level'] != level:
            continue
        page = row['page']
        text = ' '.join(page_text(n) for n in range(page, following['page'] + 1))
        try:
            damage = classify(description(text, row, following))
        except ValueError as error:
            raise ValueError(f"{row['nameEn']} (page {page}): {error}") from error
        entries[row['id']] = {'page': page, 'damage': damage}
    if len(entries) != expected_count:
        raise ValueError(f'Expected {expected_count} reviewed spells in {scope}, found {len(entries)}')
    return {
        'schemaVersion': 1,
        'ruleset': '5e-2014',
        'sourceUrl': SOURCE_URL,
        'sourceSha256': SOURCE_SHA256,
        'usage': 'cc-by-4.0',
        'scope': scope,
        'counts': dict(sorted(Counter(row['damage']['kind'] for row in entries.values()).items())),
        'entries': entries,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('--level', type=int, choices=SCOPES, default=0)
    output = parser.add_mutually_exclusive_group()
    output.add_argument('--check', type=Path)
    output.add_argument('--output', type=Path)
    args = parser.parse_args()
    result = audit(args.pdf, args.level)
    if args.check:
        if result != json.loads(args.check.read_text(encoding='utf-8')):
            raise SystemExit('Recorded damage evidence differs from the pinned PDF')
        print(f"Verified {len(result['entries'])} spells: {result['counts']}")
    else:
        payload = json.dumps(result, indent=2) + '\n'
        if args.output:
            args.output.write_text(payload, encoding='utf-8', newline='\n')
        else:
            print(payload, end='')


if __name__ == '__main__':
    main()

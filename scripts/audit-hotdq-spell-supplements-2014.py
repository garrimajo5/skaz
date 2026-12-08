"""Audit the three public 2014 Hoard supplements against shipped spell cards."""
import argparse
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://media.wizards.com/2014/downloads/dnd/'
SOURCES = (
    ('hotdq-supplement-v1.pdf', 'HoardDragonQueen_Supplement1.pdf',
     'cb4261055f5bb2d225fe4ef66e156e2027886f4d081ed91043a9d291adad2b4c',
     'August 8, 2014 (version 1)', 24, 30, 35, 3),
    ('hotdq-supplement-v0-3.pdf', 'HoardDragonQueen_Supplement_v0.3.pdf',
     'db40a36767d2a26c7d735fdcce1fcd7ec63595a6d72ebc29f6ccfbd7c327cb1d',
     'November 7, 2014 (version 3)', 23, 28, 30, 2),
    ('hotdq-supplement-pf-v0-3.pdf', 'HoardDragonQueen_Supplement_PF_v0.3.pdf',
     '034e67fa431d7fde55e9bcec2c77f91ec10d261505e77e62fff4408b3819c18b',
     'November 7, 2014 (version 3)', 23, 28, 30, 2),
)
HEADING = re.compile(r'^([^\n]+)\n(?:(\d)(?:st|nd|rd|th)-level [a-z]+|[A-Za-z]+ cantrip)'
                     r'(?: \(ritual\))?[^\S\n]*\nCasting Time:', re.M)
STAFF_COSTS = {'Burning Hands': 1, 'Fireball': 3, 'Wall of Fire': 4}
SOURCE_ONLY_IN_AUGUST = {'Counterspell', 'Disguise Self', 'Poison Spray', 'Shatter', 'Wall of Fire'}
REFERENCES = {
    'Antimagic Shell': ('Antimagic Field', 'possible-player-use', r'possible player use.*?antimagic field spell'),
    'Poison Cloud': ('Poison Spray', 'Pharblex-Spattergoo-stat-block', r'pharblex spattergoo.s stat block.*?poison spray spell'),
}
EXPLICIT_ALIASES = {'Evard\u2019s Black Tentacles': 'Black Tentacles'}


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def shipped_cards(repo):
    result = subprocess.run(['node', '--input-type=module', '-e', '''
      import {readFileSync} from 'node:fs';
      import {bundledCatalog} from './server/bundled-catalog.mjs';
      import {isReviewedCatalogEntry, validateCatalog} from './server/catalog.mjs';
      const entries = validateCatalog(bundledCatalog().bundle);
      for (const file of ['phb-2014-low-circle-summaries.json', 'phb-2014-spell-summaries-2-5.json']) {
        const cards = validateCatalog(JSON.parse(readFileSync('catalog/' + file, 'utf8')));
        if (cards.some(card => !isReviewedCatalogEntry(card))) throw Error('Unreviewed PHB card');
        entries.push(...cards);
      }
      process.stdout.write(JSON.stringify(entries.filter(card => card.kind === 'spell' && card.ruleset === '5e-2014')
        .map(card => ({name: card.name.en, id: card.id, level: card.spell.level}))));
    '''], cwd=repo, check=True, capture_output=True)
    rows = json.loads(result.stdout)
    by_name = {row['name']: row for row in rows}
    if len(by_name) != len(rows):
        raise ValueError('Ambiguous shipped spell names')
    return by_name


def read_spell_page(page, references, location):
    typographic_headings = set()

    def visit(text, _matrix, _text_matrix, font, _size):
        if text.strip() and font and str(font.get('/BaseFont', '')).endswith('+MrsEavesSmallCaps'):
            typographic_headings.add(text.strip())

    text = page.extract_text(visitor_text=visit)
    headings = [(name, int(level or '0')) for name, level in HEADING.findall(text)]
    if len(headings) != len(re.findall(r'^Casting Time:', text, re.M)):
        raise ValueError(f'Missed spell heading: {location}')
    if {name for name, _ in headings} != typographic_headings - {'Spells', *references}:
        raise ValueError(f'Unclassified spell heading: {location}')
    return text, headings, typographic_headings.intersection(references)


def add_spell_locators(locators, cards, headings, number):
    for name, level in headings:
        card = cards[EXPLICIT_ALIASES.get(name, name)]
        if name in locators or card['level'] != level:
            raise ValueError(f'Duplicate heading or changed spell level: {name}')
        locators[name] = {'spellId': card['id'], 'level': level, 'page': number}


def inspect_pdf(capture, source, cards):
    filename, locator, sha, release, first, last, expected_count, staff_page = source
    raw = (capture / filename).read_bytes()
    if digest(raw) != sha:
        raise ValueError(f'Unexpected PDF hash: {filename}')
    pages = PdfReader(BytesIO(raw)).pages
    if len(pages) != last or release not in pages[0].extract_text():
        raise ValueError(f'Unexpected PDF version or extent: {filename}')
    if not re.search(r'^Spells$', pages[first - 1].extract_text(), re.M):
        raise ValueError(f'Missing Spells section: {filename}')
    locators = {}
    references = {}
    animal_friendship_page = None
    page_hashes = []
    for number in range(first, last + 1):
        raw_page, headings, cross_references = read_spell_page(
            pages[number - 1], REFERENCES, f'{filename} page {number}')
        page_hashes.append(digest(' '.join(raw_page.split()).encode('utf-8')))
        if any(name == 'Animal Friendship' for name, _ in headings):
            block = raw_page.split('\nAnimal Friendship\n', 1)[1].split('\nAntimagic Shell\n', 1)[0]
            if not re.search(r'one additional beast for each slot level above 1st', ' '.join(block.split())):
                raise ValueError(f'Animal Friendship upcast changed: {filename}')
            animal_friendship_page = number
        for label in sorted(cross_references):
            name, scope, pattern = REFERENCES[label]
            block = raw_page.split('\n' + label + '\n', 1)[1]
            if label in references or not re.match(r'where this spell is referenced .*?' + pattern,
                                                    ' '.join(block.split()), re.I):
                raise ValueError(f'Unconfirmed cross-reference: {filename} {label}')
            references[label] = {'spellId': cards[name]['id'], 'level': cards[name]['level'],
                                 'page': number, 'scope': scope}
        add_spell_locators(locators, cards, headings, number)
    if (len(locators) != expected_count or references.keys() != REFERENCES.keys() or not animal_friendship_page
            or any(row['level'] > 5 for row in locators.values())):
        raise ValueError(f'Unexpected heading count or level: {filename}')
    cost_text = ' '.join(pages[staff_page - 1].extract_text().split())
    costs = {name: int(charges) for name, charges in re.findall(
        r'(Burning Hands|Fireball|Wall of Fire) \((\d) charges?\)', cost_text, re.I)}
    if 'Staff of Fire' not in cost_text or {name.lower(): cost for name, cost in costs.items()} != {
        name.lower(): cost for name, cost in STAFF_COSTS.items()
    }:
        raise ValueError(f'Staff of Fire item references changed: {filename}')
    return {'url': BASE + locator, 'sha256': sha, 'bytes': len(raw), 'release': release,
            'spellPages': [first, last], 'normalizedSpellPageSha256': page_hashes,
            'spellHeadings': dict(sorted(locators.items())), 'spellCrossReferences': references,
            'animalFriendshipUpcastPage': animal_friendship_page, 'staffOfFirePage': staff_page}


def build(capture, repo):
    cards = shipped_cards(repo)
    august, november, printer = [inspect_pdf(capture, source, cards) for source in SOURCES]
    aug_headings, nov_headings, print_headings = (row['spellHeadings'] for row in (august, november, printer))
    identical_fields = ('spellHeadings', 'spellCrossReferences', 'animalFriendshipUpcastPage',
                        'normalizedSpellPageSha256')
    if any(november[field] != printer[field] for field in identical_fields):
        raise ValueError('November color and printer copies disagree')
    for field in identical_fields:
        del printer[field]
    printer['sameSpellSectionAs'] = november['url']
    if aug_headings.keys() - nov_headings.keys() != SOURCE_ONLY_IN_AUGUST or nov_headings.keys() - aug_headings.keys():
        raise ValueError('The supplement heading delta changed')
    return {'schemaVersion': 1, 'ruleset': '5e-2014', 'scope': 'published-Hoard-supplement-spell-sections',
            'sources': [august, november, printer], 'uniqueHeadings': len(aug_headings),
            'spellHeadingsOnlyInAugust': sorted(SOURCE_ONLY_IN_AUGUST),
            'animalFriendshipUpcast': {'additionalBeastsPerLevelAboveFirst': 1},
            'staffOfFireReferences': [{**{key: cards[name][key] for key in ('id', 'level')}, 'charges': cost}
                                      for name, cost in STAFF_COSTS.items()]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--repo', type=Path, default=ROOT)
    args = parser.parse_args()
    report = build(args.capture, args.repo)
    args.output.write_bytes((json.dumps(report, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    print(f"Verified {report['uniqueHeadings']} unique spell headings across {len(report['sources'])} PDFs")

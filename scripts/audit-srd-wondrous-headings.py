"""Check the Wondrous item headings against the pinned SRD 5.1 PDF."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import subprocess

shared = runpy.run_path(str(Path(__file__).with_name('srd51-item-audit-source.py')))
ROOT, SHA256, normalize = shared['ROOT'], shared['SHA256'], shared['normalize']
CATEGORY = re.compile(rf"\bWondrous item, (?:{shared['RARITY']}|varies)\b")
FIRST_PAGE, LAST_PAGE = shared['MAGIC_ITEM_PAGES']
SOURCE_URL = 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf'
HEADING, TYPE = 'GillSans-SemiBold', 'Cambria-Italic'


def alphanumeric(text):
    return ''.join(char.lower() for char in text if char.isalnum())


def heading_before(text, position, expected):
    prefix = text[:position].rstrip()
    start, letters = len(prefix), len(expected)
    while start and letters:
        start -= 1
        if prefix[start].isalnum():
            letters -= 1
    title = prefix[start:]
    if alphanumeric(title) != expected:
        raise ValueError(f'Title does not match the font run: {title}')
    return title


def headings_on_page(page, number):
    spans = []

    def collect(text, _ctm, _tm, font, _size):
        if text.strip():
            base = str(font.get('/BaseFont', '')) if font else ''
            spans.append((base.rsplit('+', 1)[-1], text))

    source = normalize(page.extract_text(visitor_text=collect))
    labels = list(CATEGORY.finditer(source))
    keys = []
    for index, (font, _) in enumerate(spans):
        if font != TYPE or not index or spans[index - 1][0] != HEADING:
            continue
        stop = index
        while stop < len(spans) and spans[stop][0] == TYPE:
            stop += 1
        italic = normalize(''.join(text for _, text in spans[index:stop]))
        if not CATEGORY.match(italic):
            continue
        start = index - 1
        while start >= 0 and spans[start][0] == HEADING and spans[start][1].strip() != str(number):
            start -= 1
        keys.append(alphanumeric(''.join(text for _, text in spans[start+1:index])))
    if len(keys) != len(labels):
        raise ValueError(f'Unmatched Wondrous item heading on page {number}')
    return [{'nameEn': heading_before(source, label.start(), key), 'page': number, 'heading': label[0]}
            for key, label in zip(keys, labels)]


VARIANT_FAMILIES = (
    ('Bag of Tricks', 210, 211, 'Bead of Force Wondrous item,'),
    ('Belt of Giant Strength', 211, 211, 'Berserker Axe Weapon'),
    ('Crystal Ball', 214, 215, 'Cube of Force Wondrous item,'),
    ('Elemental Gem', 220, 220, 'Elven Chain Armor'),
    ('Ioun Stone', 227, 228, 'Iron Bands of Binding Wondrous item,'),
)


def slug(value):
    return value.lower().replace(' ', '-')


def position(key, name, rarity, **properties):
    return {'id': 'srd51:2014:item:' + key, 'nameEn': name, 'rarity': rarity, **properties}


def variants_for(name, text):
    if name == 'Bag of Tricks':
        colors = re.findall(r'\b(Gray|Rust|Tan) Bag of Tricks d8 Creature', text)
        if colors == ['Gray', 'Rust', 'Tan']:
            return [position(slug(color) + '-bag-of-tricks', color + ' Bag of Tricks', 'uncommon') for color in colors]
    elif name == 'Belt of Giant Strength':
        _, marker, table = text.partition('Type Strength Rarity ')
        rows = re.findall(r'\b([A-Z][A-Za-z/]+) giant (\d+) (Rare|Very rare|Legendary)', table)
        if marker and [kind for kind, _, _ in rows] == ['Hill', 'Stone/frost', 'Fire', 'Cloud', 'Storm']:
            return [position(f'belt-of-{slug(kind)}-giant-strength', f'Belt of {kind.title()} Giant Strength',
                             slug(rarity), strength=int(strength))
                    for kinds, strength, rarity in rows for kind in kinds.split('/')]
    elif name == 'Crystal Ball':
        choices = re.findall(r'\bCrystal Ball of (Mind Reading|Telepathy|True Seeing)\.', text)
        if ('very rare or legendary' in text and 'variants are legendary' in text and
                choices == ['Mind Reading', 'Telepathy', 'True Seeing']):
            return [position('crystal-ball', name, 'very-rare')] + [
                position('crystal-ball-of-' + slug(choice), 'Crystal Ball of ' + choice, 'legendary')
                for choice in choices]
    elif name == 'Elemental Gem':
        _, marker, table = text.partition('Gem Summoned Elemental ')
        rows = re.findall(r'\b(Blue sapphire|Yellow diamond|Red corundum|Emerald) (Air|Earth|Fire|Water) elemental', table)
        if marker and [material for material, _ in rows] == ['Blue sapphire', 'Yellow diamond', 'Red corundum', 'Emerald']:
            return [position('elemental-gem-' + slug(material), 'Elemental Gem, ' + material.title(),
                             'uncommon', element=element.lower()) for material, element in rows]
    elif name == 'Ioun Stone':
        rows = re.findall(r'\b([A-Z][A-Za-z ]*?) \((Rare|Very Rare|Legendary)\)\.', text)
        if len(rows) == 14 and len({label for label, _ in rows}) == len(rows):
            return [position('ioun-stone-' + slug(label), 'Ioun Stone, ' + label, slug(rarity))
                    for label, rarity in rows]
    raise ValueError(f'Incomplete SRD variant table: {name}')


def variant_groups(get_page_text):
    groups = []
    for name, first, last, boundary in VARIANT_FAMILIES:
        pages = list(range(first, last + 1))
        text = ' '.join(normalize(get_page_text(number)) for number in pages)
        _, start, rest = text.partition(name + ' Wondrous item,')
        body, end, _ = rest.partition(boundary)
        if not start or not end:
            raise ValueError(f'Missing SRD family boundary: {name}')
        groups.append({'heading': name, 'pages': pages, 'variants': variants_for(name, start + body)})
    return groups


def coverage(headings, cards, groups=()):
    by_name = {row['nameEn']: row for row in headings}
    if len(by_name) != len(headings):
        raise ValueError('Duplicate Wondrous item heading')
    families = {group['heading'] for group in groups}
    expected_variants = {}
    for group in groups:
        page = group['pages'][0]
        if by_name.get(group['heading'], {}).get('page') != page:
            raise ValueError(f'Unknown Wondrous item family: {group["heading"]}')
        for variant in group['variants']:
            if variant['nameEn'] in expected_variants:
                raise ValueError(f'Duplicate Wondrous item variant: {variant["nameEn"]}')
            expected_variants[variant['nameEn']] = (variant['id'], page)
    covered, seen = set(), set()
    for card_id, name, page in cards:
        row = by_name.get(name)
        variant = expected_variants.get(name)
        if variant is not None:
            matches = variant == (card_id, page)
        else:
            matches = row is not None and name not in families and row['page'] == page
        if not matches or name in seen:
            raise ValueError(f'Unexpected Wondrous item card: {card_id}, {name}, page {page}')
        seen.add(name)
        if variant is None:
            covered.add(name)
    for group in groups:
        if all(variant['nameEn'] in seen for variant in group['variants']):
            covered.add(group['heading'])
    return {
        'expectedHeadings': len(headings),
        'preparedHeadings': len(covered),
        'expectedVariants': len(expected_variants),
        'preparedVariants': len(seen & expected_variants.keys()),
        'missing': [row for row in headings if row['nameEn'] not in covered],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    args = parser.parse_args()
    if hashlib.sha256(args.pdf.read_bytes()).hexdigest() != SHA256:
        raise SystemExit('Source hash differs; only the pinned SRD 5.1 is supported.')
    from pypdf import PdfReader

    reader = PdfReader(args.pdf)
    headings = [row for number in range(FIRST_PAGE, LAST_PAGE + 1)
                for row in headings_on_page(reader.pages[number - 1], number)]
    manifest = json.loads((ROOT / 'catalog/srd51-wondrous-headings.json').read_text(encoding='utf-8'))
    if (manifest['sourceSha256'] != SHA256 or manifest['ruleset'] != '5e-2014' or
            manifest['sourceUrl'] != SOURCE_URL or manifest['sourcePageRange'] != [FIRST_PAGE, LAST_PAGE] or
            manifest['headings'] != headings):
        raise SystemExit('Wondrous item headings differ from the pinned source.')
    groups = variant_groups(lambda number: reader.pages[number - 1].extract_text())
    variants = json.loads((ROOT / 'catalog/srd51-wondrous-variants.json').read_text(encoding='utf-8'))
    if variants != {'schemaVersion': 1, 'ruleset': '5e-2014', 'sourceSha256': SHA256, 'groups': groups}:
        raise SystemExit('Wondrous item variants differ from the pinned source.')
    code = (
        "import {bundledCatalog} from './server/bundled-catalog.mjs';"
        "const base=JSON.parse(process.argv[1]);"
        "const items=bundledCatalog().bundle.entries.filter(e=>e.item?.type==='wondrous'"
        "&&e.source.usage==='cc-by-4.0'&&e.source.url.startsWith(base+'#page='));"
        "process.stdout.write(JSON.stringify(items.map(e=>[e.id,e.name.en,Number(e.source.url.split('#page=')[1])])));"
    )
    cards = json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e', code, json.dumps(manifest['sourceUrl'])],
        cwd=ROOT, encoding='utf-8'))
    print(json.dumps(coverage(headings, cards, groups), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()

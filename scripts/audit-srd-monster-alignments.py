"""Produce a versioned alignment index for the 322 bundled SRD 5.1 creatures."""

import argparse
import hashlib
import json
import re
import runpy
import subprocess
from collections import Counter
from pathlib import Path


audit = runpy.run_path(str(Path(__file__).with_name('audit-srd-monsters.py')))
ROOT, SHA256 = audit['ROOT'], audit['SHA256']
PREFIX = 'srd51:2014:monster:'
ALIGNMENTS = (
    'lawful-good', 'neutral-good', 'chaotic-good',
    'lawful-neutral', 'neutral', 'chaotic-neutral',
    'lawful-evil', 'neutral-evil', 'chaotic-evil',
)
COMPACT_CODES = {value.replace('-', ''): value for value in ALIGNMENTS}
RESTRICTIONS = {
    'anychaoticalignment': ('chaotic', True),
    'anyevilalignment': ('evil', True),
    'anynongoodalignment': ('good', False),
    'anynonlawfulalignment': ('lawful', False),
}
SOURCE_URL = 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf'


def classify(value):
    # PDF typography can separate letters, ligatures and hyphens within a word.
    compact = re.sub(r'[\s\-\u00ad\u2010\u2011]+', '', value.lower())
    if compact in COMPACT_CODES:
        return {'kind': 'fixed', 'values': [COMPACT_CODES[compact]]}
    if compact == 'unaligned':
        return {'kind': 'unaligned', 'values': []}
    if compact == 'anyalignment':
        return {'kind': 'any', 'values': list(ALIGNMENTS)}
    if compact in RESTRICTIONS:
        axis, included = RESTRICTIONS[compact]
        values = [code for code in ALIGNMENTS if (axis in code.split('-')) == included]
        return {'kind': 'restricted', 'values': values}
    weighted = re.fullmatch(r'([a-z]+)\((\d+)%\)or([a-z]+)\((\d+)%\)', compact)
    if weighted:
        first, first_pct, second, second_pct = weighted.groups()
        percentages = [int(first_pct), int(second_pct)]
        if (first in COMPACT_CODES and second in COMPACT_CODES and first != second
                and all(percent > 0 for percent in percentages) and sum(percentages) == 100):
            return {'kind': 'weighted', 'values': [COMPACT_CODES[first], COMPACT_CODES[second]],
                    'percentages': percentages}
    raise ValueError(f'Unsupported alignment: {value}')


def from_statblock(text, name):
    _, body = audit['statblock_parts'](text, name)
    lead, marker, _ = body.partition('Armor Class ')
    if not marker or ',' not in lead:
        raise ValueError(f'Missing alignment in statblock: {name}')
    return classify(lead.rsplit(',', 1)[1].strip())


def build(pdf_file):
    if hashlib.sha256(pdf_file.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Source hash differs; only the pinned SRD 5.1 is supported')

    from pypdf import PdfReader

    pdf = PdfReader(pdf_file)
    page_text = {}

    def page(number):
        if number not in page_text:
            page_text[number] = pdf.pages[number - 1].extract_text()
        return page_text[number]

    bundled = """import {bundledCatalog} from './server/bundled-catalog.mjs';
process.stdout.write(JSON.stringify(bundledCatalog().bundle.entries.filter(entry => entry.kind === 'monster')));"""
    cards = json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e', bundled], cwd=ROOT, encoding='utf-8'))
    if len(cards) != 322 or len({card['id'] for card in cards}) != 322:
        raise ValueError('Bundled SRD creature membership changed')

    variants = audit['beast_variant_inventory']({i: page(i) for i in (378, 389, 390, 391)})
    audit['check_beast_variant_cards'](variants, cards)
    inherited_names = {PREFIX + slug: ('giant-rat' if slug == 'diseased-giant-rat' else 'swarm-of-insects')
                       for slug, _ in variants.values()}
    entries = {}
    deferred = []
    for card in cards:
        entry_id = card['id']
        source = card['source']
        match = re.fullmatch(re.escape(SOURCE_URL) + r'#page=(\d+)', source['url'])
        if not entry_id.startswith(PREFIX) or not match or source['usage'] != 'cc-by-4.0':
            raise ValueError(f'Unsupported creature source: {entry_id}')
        number = int(match[1])
        if not 254 <= number <= min(403, len(pdf.pages)):
            raise ValueError(f'Creature page outside the pinned section: {entry_id}')
        if entry_id in inherited_names:
            deferred.append((entry_id, number))
            continue
        text = ' '.join(page(i) for i in range(number, min(number + 1, len(pdf.pages)) + 1))
        try:
            name = card['name']['en']
            stats = audit['statistics'](text, name)
            if any(not audit['source_fields_equal'](value, card['monster'].get(key)) for key, value in stats.items()):
                raise ValueError('Source statblock statistics differ')
            alignment = from_statblock(text, name)
        except ValueError as error:
            raise ValueError(f'{entry_id}, p. {number}: {error}') from error
        entries[entry_id] = {'page': number, 'alignment': alignment}

    for entry_id, number in deferred:
        inherited_from = PREFIX + inherited_names[entry_id]
        entries[entry_id] = {'page': number, 'inheritedFrom': inherited_from,
                             'alignment': entries[inherited_from]['alignment']}

    return {
        'schemaVersion': 1, 'ruleset': '5e-2014', 'sourceUrl': SOURCE_URL,
        'sourceSha256': SHA256, 'usage': 'cc-by-4.0',
        'counts': dict(sorted(Counter(row['alignment']['kind'] for row in entries.values()).items())),
        'entries': dict(sorted(entries.items())),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--write', type=Path)
    group.add_argument('--check', type=Path)
    args = parser.parse_args()
    evidence = build(args.pdf)
    if args.check is not None:
        previous = json.loads(args.check.read_text(encoding='utf-8'))
        if not audit['source_fields_equal'](previous, evidence):
            raise SystemExit('Alignment index differs from the pinned source')
    else:
        with args.write.open('x', encoding='utf-8', newline='\n') as output:
            json.dump(evidence, output, ensure_ascii=False, indent=2)
            output.write('\n')
    print(json.dumps({'entries': len(evidence['entries']), 'counts': evidence['counts']}))


if __name__ == '__main__':
    main()

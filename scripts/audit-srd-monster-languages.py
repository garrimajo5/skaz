"""Verify the language clauses for the bundled SRD 5.1 bestiary."""

import argparse
import hashlib
import json
import re
import runpy
import subprocess
from collections import Counter
from pathlib import Path


audit = runpy.run_path(str(Path(__file__).with_name('audit-srd-monster-alignments.py')))
ROOT, SHA256, SOURCE_URL = audit['ROOT'], audit['SHA256'], audit['SOURCE_URL']
ALIGNMENT_INDEX = ROOT / 'catalog/srd51-monster-alignments.json'
STATBLOCK_PARTS = audit['audit']['statblock_parts']
LANGUAGE_PATCHES = {
    'co mmon': 'common', 'usuall y': 'usually', 'infer nal': 'infernal',
    'inf ernal': 'infernal', 'understand s': 'understands', 'lif e': 'life',
    "c an't": "can't",
}
NAMED = frozenset('abyssal|aquan|auran|blink dog|celestial|common|deep speech|draconic|druidic|'
                  'dwarvish|elvish|giant|giant eagle|giant elk|giant owl|gnoll|gnomish|goblin|ignan|'
                  "infernal|orc|otyugh|primordial|sahuagin|sphinx|sylvan|terran|thieves' cant|"
                  'undercommon|winter wolf|worg'.split('|'))
COUNTS = {'one': 1, 'two': 2, 'four': 4, 'five': 5, 'six': 6}
INHERITED = {
    'the languages of its creator': 'creator',
    'the languages it knew in life': 'in-life',
    'all languages it knew in life': 'in-life',
    'any languages it knew in life': 'in-life',
}


def named_languages(value):
    names = re.split(r',\s*(?:and\s+)?|\s+and\s+', value)
    if not all(name in NAMED for name in names) or len(set(names)) != len(names):
        raise ValueError(f'Unsupported named languages: {value}')
    return [name.replace(' ', '-').replace("'", '') for name in names]


def classify(source_line):
    clause = source_line.lower()
    for before, after in LANGUAGE_PATCHES.items():
        clause = clause.replace(before, after)
    if clause == '—':
        return {'kind': 'none'}
    result = {'kind': 'specified'}

    telepathy = re.search(r'(?:^|, )telepathy (\d+) ft\.(?: \(works only with creatures that understand ([a-z ]+)\))?$', clause)
    if telepathy:
        distance, condition = telepathy.groups()
        result['telepathy'] = {'feet': int(distance)}
        if condition:
            result['telepathy']['requiresUnderstanding'] = named_languages(condition)[0]
        clause = clause[:telepathy.start()]
        if not clause:
            return result

    understands = re.fullmatch(r"(?:(.*?), )?understands (.+) but (?:can't|doesn't) speak(?: (?:it|them))?", clause)
    if understands:
        spoken, understood = understands.groups()
        if spoken:
            result['spoken'] = named_languages(spoken)
        if understood in INHERITED:
            result['understandingDependsOn'] = INHERITED[understood]
        elif understood == 'commands given in any language':
            result['understandsCommandsInAnyLanguage'] = True
        else:
            result['understoodOnly'] = named_languages(understood)
        return result

    shape = re.fullmatch(r"(.+) \(can't speak in (bear|boar|rat|tiger|wolf) form\)", clause)
    if shape:
        result['spoken'] = named_languages(shape[1])
        result['cannotSpeakInForm'] = shape[2]
        return result

    choice = re.fullmatch(r'(?:(.+) plus )?(any|up to) (one|two|four|five|six) (other )?languages?(?: \(usually (common)\))?', clause)
    if choice:
        spoken, mode, count, other, typical = choice.groups()
        if spoken:
            result['spoken'] = named_languages(spoken)
        result['choice'] = {'count' if mode == 'any' else 'maxCount': COUNTS[count]}
        if other:
            result['choice']['otherLanguages'] = True
        if typical:
            result['choice']['typical'] = typical
        return result

    if clause == 'one language known by its creator':
        result['choice'] = {'count': 1, 'from': 'creator'}
    elif clause in INHERITED:
        result['spokenDependsOn'] = INHERITED[clause]
    elif clause == 'all':
        result['speaksAll'] = True
    else:
        result['spoken'] = named_languages(clause)
    return result


def build(pdf_file):
    if hashlib.sha256(pdf_file.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Source hash differs; only the pinned SRD 5.1 is supported')

    from pypdf import PdfReader

    pdf = PdfReader(pdf_file)
    locator = json.loads(ALIGNMENT_INDEX.read_text(encoding='utf-8'))
    if locator['sourceSha256'] != SHA256 or locator['sourceUrl'] != SOURCE_URL:
        raise ValueError('Creature locator differs from the pinned source')
    code = """import {bundledCatalog} from './server/bundled-catalog.mjs';
process.stdout.write(JSON.stringify(bundledCatalog().bundle.entries.filter(e=>e.kind==='monster').map(e=>[e.id,e.name.en,e.source.url])));"""
    cards = json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e', code], cwd=ROOT, encoding='utf-8'))
    by_id = {entry_id: (name, url) for entry_id, name, url in cards}
    if set(by_id) != set(locator['entries']) or len(by_id) != len(cards):
        raise ValueError('Creature locator membership differs from bundled cards')

    texts, parsed = {}, {}
    entries, counts = {}, Counter()

    def page(number):
        if number not in texts:
            texts[number] = pdf.pages[number - 1].extract_text()
        return texts[number]

    for entry_id, row in locator['entries'].items():
        origin = row.get('inheritedFrom', entry_id)
        number = locator['entries'][origin]['page']
        if by_id[entry_id][1] != SOURCE_URL + '#page=' + str(row['page']):
            raise ValueError(f'Mismatched creature page: {entry_id}')
        source_text = ' '.join(page(i) for i in range(number, min(number + 1, len(pdf.pages)) + 1))
        if origin not in parsed:
            _, body = STATBLOCK_PARTS(source_text, by_id[origin][0])
            match = re.search(r'\bLanguages\s+(.*?)\s+Challenge\s+\d', body)
            if not match:
                raise ValueError(f'Missing language clause for {entry_id}, p. {number}')
            try:
                parsed[origin] = classify(match[1].strip())
            except ValueError as error:
                raise ValueError(f'{entry_id}, p. {number}: {error}') from error
        language = parsed[origin]
        entries[entry_id] = {'page': row['page'], 'languages': language}
        if origin != entry_id:
            entries[entry_id]['inheritedFrom'] = origin
        counts[language['kind']] += 1

    return {'schemaVersion': 1, 'ruleset': '5e-2014', 'sourceUrl': SOURCE_URL,
            'sourceSha256': SHA256, 'usage': 'cc-by-4.0',
            'counts': dict(sorted(counts.items())), 'entries': entries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    comparison = parser.add_mutually_exclusive_group(required=True)
    comparison.add_argument('--check', type=Path)
    comparison.add_argument('--write', type=Path)
    args = parser.parse_args()
    evidence = build(args.pdf)
    if args.check:
        old = json.loads(args.check.read_text(encoding='utf-8'))
        if not audit['audit']['source_fields_equal'](old, evidence):
            raise SystemExit('Language index differs from the pinned source')
    else:
        with args.write.open('x', encoding='utf-8', newline='\n') as output:
            json.dump(evidence, output, ensure_ascii=False, indent=2)
            output.write('\n')
    print(json.dumps({'entries':len(evidence['entries']),'counts':evidence['counts']}))


if __name__ == '__main__':
    main()

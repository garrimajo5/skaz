"""Check the Wondrous item headings against the pinned SRD 5.1 PDF."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import subprocess

shared = runpy.run_path(str(Path(__file__).with_name('audit-srd-items.py')))
ROOT, SHA256, normalize = shared['ROOT'], shared['SHA256'], shared['normalize']
CATEGORY = re.compile(rf"\bWondrous item, (?:{shared['RARITY']}|varies)\b")
FIRST_PAGE, LAST_PAGE = shared['ROD_STAFF_PAGES']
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


def coverage(headings, cards):
    by_name = {row['nameEn']: row for row in headings}
    if len(by_name) != len(headings):
        raise ValueError('Duplicate Wondrous item heading')
    covered = set()
    for name, page in cards:
        row = by_name.get(name)
        if not row or row['page'] != page or name in covered:
            raise ValueError(f'Unexpected Wondrous item card: {name}, page {page}')
        covered.add(name)
    return {
        'expectedHeadings': len(headings),
        'preparedHeadings': len(covered),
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
    code = (
        "import {bundledCatalog} from './server/bundled-catalog.mjs';"
        "const base=JSON.parse(process.argv[1]);"
        "const items=bundledCatalog().bundle.entries.filter(e=>e.item?.type==='wondrous'"
        "&&e.source.usage==='cc-by-4.0'&&e.source.url.startsWith(base+'#page='));"
        "process.stdout.write(JSON.stringify(items.map(e=>[e.name.en,Number(e.source.url.split('#page=')[1])])));"
    )
    cards = json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e', code, json.dumps(manifest['sourceUrl'])],
        cwd=ROOT, encoding='utf-8'))
    print(json.dumps(coverage(headings, cards), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()

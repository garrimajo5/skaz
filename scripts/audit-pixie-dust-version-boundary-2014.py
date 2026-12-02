"""Keep the SKT erratum local to its printed sections and separate from Witchlight."""
import argparse
import json
from pathlib import Path
import re
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
ADVENTURES = runpy.run_path(str(ROOT / 'scripts/audit-adventure-item-indexes-2014.py'))
Tree, only, clean, digest, read_page = (ADVENTURES[name] for name in ('Tree', 'only', 'clean', 'digest', 'read_page'))
PUBLISHER = 'https://www.dndbeyond.com'
PDF_URL = 'https://media.wizards.com/2021/dnd/downloads/SKT-Errata.pdf'
DIGITAL = PUBLISHER + '/sources/dnd/sae/storm-kings-thunder'
WITCHLIGHT_MARKET = 'https://marketplace.dndbeyond.com/category/wild-beyond-the-witchlight'
PROPOSALS = 'catalog/item-publication-attribution-proposals-2014.json'
SCOPE = 'catalog/scope-register-2014.json'
REPLACEMENT = 'pixie dust has changed to faerie dust'


def normalized(text):
    return ' '.join(re.sub('[“”"]', '', text).casefold().split())


def report(folder, date):
    texts = {path: (ROOT / path).read_text(encoding='utf-8') for path in (PROPOSALS, SCOPE)}
    group = only((row for row in json.loads(texts[PROPOSALS])['groups'] if row['name'] == 'pixie dust'), 'Pixie Dust merge proposal')
    names = ADVENTURES['observed_names'](json.loads(texts[SCOPE])['records'])
    observations = names['pixie dust']
    if observations != [{'id': row['observationId'], 'sourceIds': row['sourceIds']} for row in group['observations']]:
        raise ValueError('The two source observations changed')
    if observations != [{'id': 'dndsu:items:2415', 'sourceIds': ['132']}, {'id': 'dndsu:items:2839', 'sourceIds': ['151']}]:
        raise ValueError('Unexpected original source scope')

    skt_index, skt_rows = read_page(folder, '12', 1, 1, "Storm King's Thunder", 'storm-kings-thunder')
    if len(skt_rows) != 20 or any(ADVENTURES['key'](row['name']) in ('pixie dust', 'faerie dust') for row in skt_rows):
        raise ValueError('The Storm King filtered item boundary changed')
    witch_pages, witch_rows = [], []
    for page in (1, 2):
        index, rows = read_page(folder, '79', page, 2, 'The Wild Beyond the Witchlight', 'the-wild-beyond-the-witchlight')
        witch_pages.append(index)
        witch_rows.extend(rows)
    if [page['rowCount'] for page in witch_pages] != [20, 6] or len({row['cardUrl'] for row in witch_rows}) != 26:
        raise ValueError('The Witchlight filtered item boundary changed')
    pixie = only((row for row in witch_rows if row['name'] == 'Pixie Dust'), 'Witchlight Pixie Dust card')
    if pixie['itemId'] != '3895572':
        raise ValueError('The Witchlight Pixie Dust ID changed')
    route = json.loads((folder / 'witchlight-route.json').read_text(encoding='utf-8-sig'))
    if (route['requestedUrl'] != pixie['cardUrl'] or route['status'] != 303 or route['bodyRead'] is not False
            or route['redirectUrl'] != WITCHLIGHT_MARKET):
        raise ValueError('The Witchlight route evidence changed')

    raw = (folder / 'skt-digital-errata.html').read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    article = only(tree.root.find(lambda n: n.has('p-article-content')), 'publisher errata article')
    contents = list(article.find(lambda n: n.tag in ('h2', 'h3', 'p')))
    sections = []
    for name in ('Treasure', 'Development'):
        location = only((i for i, n in enumerate(contents) if n.attrs.get('id') == name and clean(n) == name + ' (p. 35)'),
                        'book section ' + name)
        chapter = only((n for n in contents[:location] if n.tag == 'h2' and clean(n) == 'Chapter 1'), 'Chapter 1 heading')
        last_chapter = [n for n in contents[:location] if n.tag == 'h2'][-1]
        paragraph = contents[location + 1]
        if last_chapter is not chapter or paragraph.tag != 'p' or REPLACEMENT not in normalized(clean(paragraph)):
            raise ValueError('The digital renaming scope changed')
        sections.append({'section': name, 'chapter': 1, 'printedPage': 35, 'url': DIGITAL + '#' + name})

    pdf = folder / 'skt-errata.pdf'
    pages = PdfReader(pdf).pages
    page = normalized(pages[0].extract_text()).replace('’', "'")
    if len(pages) != 4 or "storm king's thunder" not in page or 'version 2.0' not in page:
        raise ValueError('Unexpected SKT errata PDF version')
    for section in sections:
        printed_heading = section['section'].casefold() + ' (p. 35).'
        expected_sentence = printed_heading + ' throughout this section, ' + REPLACEMENT
        if expected_sentence not in page:
            raise ValueError(f'The PDF renaming scope changed: {section["section"]}')

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014',
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'stormKingsThunder': {
            'observation': observations[0], 'index': skt_index, 'exactDustCardFoundInFilter': False,
            'errata': {'url': PDF_URL, 'sha256': digest(pdf.read_bytes()), 'version': '2.0', 'pdfPage': 1,
                       'digitalUrl': DIGITAL, 'digitalSha256': digest(raw), 'oldName': 'pixie dust',
                       'replacementName': 'faerie dust', 'scope': sections},
        },
        'witchlight': {'observation': observations[1], 'indexPages': witch_pages, 'card': pixie, 'access': route},
        'printedEffectsCompared': False, 'universalAliasAccepted': False, 'canonicalId': None,
        'reusePermission': 'not-established', 'approvedDenominator': None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture_directory', type=Path)
    parser.add_argument('--checked-on', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(args.capture_directory.resolve()):
        parser.error('Output must stay separate from the captured files')
    result = report(args.capture_directory, args.checked_on)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print('Two scoped SKT renamings; the separate Witchlight card keeps its Pixie Dust name')


if __name__ == '__main__':
    main()

"""Reproduce the Ioun Stone publication boundary from anonymous captures and SRD 5.1."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
PUBLISHER = 'https://www.dndbeyond.com'
MARKET = 'https://marketplace.dndbeyond.com'
PREVIEWS = 'https://d1vzi28wh99zvq.cloudfront.net/pdf_previews/'
SRD_SHA = '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0'
SHARED = runpy.run_path(str(ROOT / 'scripts/audit-fiendish-folio-index.py'))
Tree, only, clean = (SHARED[key] for key in ('Tree', 'only', 'clean'))

PUBLICATIONS = {
    'llok': ('153', 'Lost Laboratory of Kwalish', 'Appendix D: Magic Items',
             '/compendium/adventures/llok/magic-items', 'SRC-00040', '258047', 6, 'appendix d'),
    'imr': ('161', 'Infernal Machine Rebuild', 'Appendix C: New Magic and Special Items',
            '/sources/imr/new-magic-and-special-items', 'SRC-00056', '294711', 5, 'appendix c'),
}
# IDs come from the publisher index. One reference observation contains all three source claims.
VARIANTS = (
    ('Historical Knowledge', '354050', 'llok', 27),
    ('Language Knowledge', '354061', 'llok', 27),
    ('Natural Knowledge', '354054', 'llok', 27),
    ('Religious Knowledge', '354058', 'llok', 28),
    ('Self-Preservation', '354066', 'llok', 28),
    ('Supreme Intellect', '354047', 'llok', 28),
    ('Vitality', '1145872', 'imr', 28),
)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def read_capture(folder, filename, requested, redirect=None):
    raw = json.loads((folder / (filename + '.capture.json')).read_text(encoding='utf-8'))
    if raw.get('requestedUrl') != requested or raw.get('retried') is not False:
        raise ValueError(f'Unexpected capture request: {filename}')
    receipt = {key: raw[key] for key in ('requestedUrl', 'finalUrl', 'status', 'outcome')}
    if redirect is not None:
        if raw['finalUrl'] != redirect or raw['status'] != 200:
            raise ValueError(f'Publisher redirect changed: {filename}')
        if raw['outcome'] != 'capture-error' or raw.get('errorType') != 'TimeoutError' or raw['bodyFile']:
            raise ValueError(f'Publisher capture outcome changed: {filename}')
        return {**receipt, 'bodyRead': False, 'errorType': raw['errorType']}, None

    contents = (folder / filename).read_bytes()
    if (raw.get('bodyFile') != filename or raw['finalUrl'] != requested or raw['status'] != 200
            or raw['outcome'] != 'complete' or raw['bytes'] != len(contents)
            or raw['sha256'] != sha256(contents)):
        raise ValueError(f'Publisher capture integrity mismatch: {filename}')
    tree = Tree()
    tree.feed(contents.decode('utf-8'))
    return {**receipt, 'bytes': len(contents), 'sha256': raw['sha256']}, tree.root


def pdf_text(file):
    return [' '.join(page.extract_text().casefold().split()) for page in PdfReader(file).pages]


def variant_slug(name):
    return name.lower().replace(' ', '-')


def srd_name_pages(pages, name, rarity):
    candidates = (f'Ioun Stone of {name}', f'{name} ({rarity})', f'{name}. ({rarity})')
    terms = [candidate.casefold() for candidate in candidates]
    return [number for number, body in enumerate(pages, 1) if any(term in body for term in terms)]


def report(folder, srd, checked_on):
    srd_hash = sha256(srd.read_bytes())
    if srd_hash != SRD_SHA:
        raise ValueError('Expected the pinned SRD 5.1 CC PDF')
    listing_receipts, listings = {}, {}
    for page in (27, 28):
        listing_receipts[str(page)], root = read_capture(
            folder, f'list-{page}.html', f'{PUBLISHER}/magic-items?page={page}')
        listings[page] = only(root.find(lambda n: n.tag == 'ul' and n.has('rpgmagic-item-listing')), 'item listing')

    parents, parent_bodies = {}, {}
    for year, item_id in (('2014', '5415'), ('2024', '9228804')):
        url = f'{PUBLISHER}/magic-items/{item_id}-ioun-stone'
        receipt, root = read_capture(folder, f'parent-{year}.html', url)
        detail = only(root.find(lambda n: n.has('item-details')), 'Ioun Stone card')
        source_label = clean(only(detail.find(lambda n: n.has('item-source')), 'source label'))
        body = only(detail.find(lambda n: n.has('more-info-content')), 'publisher card text')
        if year == '2014' and source_label != 'Basic Rules (2014), pg. 176':
            raise ValueError('2014 card source attribution changed')
        if year == '2024' and ('pg. 273' not in source_label or 'Magic action' not in clean(body)):
            raise ValueError('2024 card source evidence changed')
        parents[year] = {'itemId': item_id, 'sourceLabel': source_label, 'capture': receipt}
        parent_bodies[year] = body
    original = parent_bodies['2014']
    llok_source = only(original.find(lambda n: n.tag == 'a' and clean(n) == PUBLICATIONS['llok'][1]),
                       'Kwalish attribution in the official card body').attrs['href']
    if llok_source != PUBLISHER + '/sources/llok':
        raise ValueError('Unexpected named Kwalish source link')
    parents['2014']['namedSupplementInBody'] = PUBLICATIONS['llok'][1]
    parents['2014']['supplementSourceUrl'] = llok_source
    paragraphs = list(original.find(lambda n: n.tag == 'p'))
    attribution = only((index for index, n in enumerate(paragraphs)
                        if any(n.find(lambda a: a.tag == 'a' and a.attrs.get('href') == llok_source))),
                       'Kwalish attribution paragraph')

    publications = {}
    for code, (source_id, title, appendix, path, product, preview_id, count, locator) in PUBLICATIONS.items():
        contents, root = read_capture(folder, f'{code}-contents.html', f'{PUBLISHER}/sources/dnd/{code}')
        matches = root.find(lambda n: n.tag == 'a' and clean(n) == appendix)
        if only(matches, appendix).attrs['href'] != PUBLISHER + path:
            raise ValueError(f'Appendix locator changed: {code}')
        access, _ = read_capture(folder, f'{code}-appendix.html', PUBLISHER + path, f'{MARKET}/adventures/{product}')
        preview = folder / f'{code}-preview.pdf'
        preview_pages = pdf_text(preview)
        if len(preview_pages) != count or locator not in preview_pages[1]:
            raise ValueError(f'Public sample boundary changed: {code}')
        publications[code] = {
            'sourceId': source_id, 'title': title, 'contents': contents, 'appendixLabel': appendix,
            'appendixAccess': access, 'productCode': product,
            'preview': {'url': PREVIEWS + preview_id + '-sample.pdf', 'sha256': sha256(preview.read_bytes()),
                        'pages': count, 'appendixReferencePage': 2, 'appendixBodyReviewed': False},
        }

    variants = []
    for name, card_id, code, page in VARIANTS:
        slug = variant_slug(name)
        card_path = f'/magic-items/{card_id}-ioun-stone-of-{slug}'
        row = only(listings[page].find(lambda n: n.has('info') and n.attrs.get('data-type') == 'magic-items'
                   and any(n.find(lambda a: a.tag == 'a' and a.attrs.get('href') == card_path))), name + ' index row')
        heading = only(row.find(lambda n: n.tag == 'a' and n.attrs.get('href') == card_path), name + ' index heading')
        rarity = 'Very Rare' if code == 'imr' else 'Rare'
        if (clean(heading) != f'Ioun Stone of {name}'
                or clean(only(row.find(lambda n: n.has('rarity')), 'rarity')) != rarity
                or clean(only(row.find(lambda n: n.has('requires-attunement')), 'attunement')) != 'Required'
                or clean(only(row.find(lambda n: n.has('item-type')), 'item type')) != 'Wondrous Item'):
            raise ValueError(f'Publisher index metadata changed: {name}')
        card, _ = read_capture(folder, f'{slug}.html', PUBLISHER + card_path,
                               f"{MARKET}/category/{publications[code]['productCode']}")
        def links_to_card(n):
            return n.tag == 'a' and n.attrs.get('href') == card_path

        body_links = list(original.find(links_to_card))
        variant_paragraphs = [n for n in paragraphs[attribution + 1:] if any(n.find(links_to_card))]
        if code == 'llok':
            paragraph = only(variant_paragraphs, name + ' rules paragraph below the supplement attribution')
            if len(body_links) != 1 or clean(body_links[0]) != name or len(clean(paragraph)) <= len(name) + 10:
                raise ValueError(f'Official body evidence changed: {name}')
        elif body_links:
            raise ValueError(f'New official body evidence: {name}')
        if any(parent_bodies['2024'].find(links_to_card)):
            raise ValueError(f'Unexpected corresponding link on the 2024 card: {name}')
        variants.append({
            'name': clean(heading), 'sourceId': publications[code]['sourceId'], 'listingPage': page,
            'itemId': card_id, 'cardAccess': card, 'rarity': rarity, 'attunement': 'Required',
            'officialRulesWitness': '2014-parent-card' if body_links else None, 'originalAppendixReviewed': False,
            'reusePermission': 'not-established', 'catalogId': None,
        })

    srd_pages = pdf_text(srd)
    if len(srd_pages) != 403:
        raise ValueError('Unexpected SRD 5.1 page count')
    intellect = srd_name_pages(srd_pages, 'Intellect', 'Very Rare')
    if not {227, 228}.intersection(intellect):
        raise ValueError('SRD search positive control did not match the Intellect heading')
    for variant, (name, _, _, _) in zip(variants, VARIANTS):
        hits = srd_name_pages(srd_pages, name, variant['rarity'])
        if hits:
            raise ValueError(f'SRD search hit needs source review: {name} {hits}')
        variant['srdExactNamePages'] = hits

    return {
        'schemaVersion': 1, 'checkedOn': checked_on, 'ruleset': '5e-2014',
        'referenceObservation': 'dndsu:items:79', 'observedSourceIds': ['101', '161', '153'],
        'listingCaptures': listing_receipts, 'parents': parents, 'publications': publications, 'variants': variants,
        'srd': {'url': 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf',
                'sha256': srd_hash, 'pages': len(srd_pages), 'familyPages': [227, 228], 'intellectHeadingPages': intellect,
                'search': 'Full digital titles and variant plus rarity, casefolded and whitespace-normalized.'},
        'acceptedCanonicalVariants': 0, 'approvedDenominator': None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('captures', type=Path)
    parser.add_argument('srd', type=Path)
    parser.add_argument('--checked-on', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(args.captures.resolve()) or args.output.resolve() == args.srd.resolve():
        parser.error('Output must stay separate from the evidence inputs')
    evidence = report(args.captures, args.srd, args.checked_on)
    args.output.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(f"{len(evidence['variants'])} index rows, six in the official 2014 card body, zero runtime variants added")


if __name__ == '__main__':
    main()

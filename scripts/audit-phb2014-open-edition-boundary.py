"""Check whether open publisher sources cover the 42 missing PHB 2014 spells."""
import argparse
import hashlib
import json
import re
import unicodedata
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BASIC_URL = 'https://media.wizards.com/2018/dnd/downloads/DnD_BasicRules_2018.pdf'
BASIC_SHA256 = '7a0c5d8bf52d15092f156d78418aa3d43307e271f810d2f06bf2f0258e9288a3'
BASIC_FIRST_PAGE = 87
BASIC_LAST_PAGE = 108
BASIC_HEADING = re.compile(
    r'^([^\n]+)\n(?:\d+(?:st|nd|rd|th)-level [a-z]+|[a-z]+ cantrip)'
    r'(?: \(ritual\))?\s*\n\s*Casting Time:', re.I | re.M,
)
NEW_EDITION_URL = 'https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf'
# All exact matches in the publisher's new-spell additions list, with the
# one-based PDF page of the actual description, not its class-list mention.
NEW_EDITION_PAGES = {
    'Aura of Life': 111,
    'Chromatic Orb': 115,
    'Dissonant Whispers': 124,
    'Ensnaring Strike': 128,
    'Hex': 140,
    'Phantasmal Force': 151,
    'Power Word Heal': 154,
    'Ray of Sickness': 158,
    'Searing Smite': 160,
    'Tsunami': 171,
}


def title_key(name):
    """Match spelling independently of typography, without inferring aliases."""
    return re.sub(r'[^a-z0-9]+', '', unicodedata.normalize('NFKC', name).casefold())


def basic_headings(pdf):
    from pypdf import PdfReader

    if hashlib.sha256(pdf.read_bytes()).hexdigest() != BASIC_SHA256:
        raise ValueError('Basic Rules PDF differs from the pinned publisher copy')
    reader = PdfReader(pdf)
    headings = {}
    for page in range(BASIC_FIRST_PAGE, BASIC_LAST_PAGE + 1):
        text = reader.pages[page - 1].extract_text()
        if 'Chapter 11: Spells' not in text.splitlines()[0]:
            raise ValueError(f'Unexpected heading on Basic Rules page {page}')
        for name in BASIC_HEADING.findall(text):
            key = title_key(name)
            if key in headings:
                raise ValueError(f'Duplicate Basic Rules spell heading: {name}')
            headings[key] = page
    controls = {'acid splash': 87, 'delayed blast fireball': 91, 'fireball': 94, 'wall of stone': 108}
    if len(headings) != 127 or any(headings.get(title_key(name)) != page for name, page in controls.items()):
        raise ValueError('Basic Rules spell chapter controls do not match')
    return headings


def report(gap, headings):
    records = gap['open']
    if (len(records) != 42 or len({row['observationId'] for row in records}) != 42
            or len({title_key(row['name']) for row in records}) != 42
            or gap['namedPublisherTextReusePermission'] != 'not-established'):
        raise ValueError('PHB gap or its rights decision changed. Review before generating the report.')
    newer_by_title = {title_key(name): page for name, page in NEW_EDITION_PAGES.items()}
    basic_hits = {}
    newer_hits = {}
    missing = []
    for row in records:
        key = title_key(row['name'])
        observation_id = row['observationId']
        if key in headings:
            basic_hits[observation_id] = headings[key]
        else:
            missing.append(observation_id)
        if key in newer_by_title:
            newer_hits[observation_id] = newer_by_title[key]
    if basic_hits or len(newer_hits) != len(newer_by_title):
        raise ValueError('Heading matches changed. Review the open sources before generating the report.')
    return {
        'schemaVersion': 1,
        'target': 'Player’s Handbook (2014)',
        'ruleset': '5e-2014',
        'sourceRegistry': 'catalog/d07-phb2014-srd-spell-gap.json',
        'counts': {'phbMissing': len(records), 'basicRulesHeadingMatches': len(basic_hits),
                   'newEditionAdditionMatches': len(newer_hits), 'approved2014TextImports': 0},
        'basicRules2018': {
            'url': BASIC_URL,
            'sha256': BASIC_SHA256,
            'firstSpellDescriptionPdfPage': BASIC_FIRST_PAGE,
            'lastSpellDescriptionPdfPage': BASIC_LAST_PAGE,
            'uniqueDescriptionHeadings': len(headings),
            'matchingMethod': 'normalized-exact-description-heading',
            'noMatchingHeading': missing,
            'noticePdfPage': 109,
            'noticeScope': 'personal-printing-and-photocopying',
        },
        'srd521': {
            'url': NEW_EDITION_URL,
            'additionsUrl': 'https://www.dndbeyond.com/srd',
            'ruleset': '5e-2024',
            'usage': 'cc-by-4.0',
            'matchingMethod': 'publisher-spell-additions-and-description-page',
            'descriptionPagesByObservation': newer_hits,
        },
        'publisherCitationGuidance': 'https://www.dndbeyond.com/creator-faq',
        'fanContentPolicy': 'https://company.wizards.com/en/legal/fancontentpolicy',
        'importDecision': 'reference-only-phb-2014-text-reuse-not-established',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('basic_pdf', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    gap = json.loads((ROOT / 'catalog/d07-phb2014-srd-spell-gap.json').read_text(encoding='utf-8'))
    result = report(gap, basic_headings(args.basic_pdf))
    target = ROOT / 'catalog/d07-phb2014-open-edition-boundary.json'
    if args.check:
        if result != json.loads(target.read_text(encoding='utf-8')):
            raise SystemExit('Recorded PHB source boundary differs from the evidence')
        print(result['counts'])
    else:
        target.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')


if __name__ == '__main__':
    main()

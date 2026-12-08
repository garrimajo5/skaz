"""Pin 2014 PHB spell corrections through fifth circle against SRD 5.1."""
import argparse
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
SRD_INDEX = 'catalog/srd51-spells.index.json'
EXTRACTOR = 'scripts/extract-srd-spell-bodies.py'
ERRATA_SHA = '0c49e2c9c90c9dede38346874c8fda9ff39ce8a715d71aedc5bd1d1e4321014e'
SPELL_LIST_ROWS = {('Paladin Spells', 209), ('Wizard Spells', 211)}
ERRATA_ALIASES = {'Mordenkainen’s Magnificent Mansion': 'Magnificent Mansion'}
CORRECTION = re.compile(r'^[^\S\n]*(?:\[New\]\s+)?([A-Z][A-Za-z’\- ]+)\(p(?:p)?\.\s*(\d+)[^)]*\)\.', re.M)

# Names, printed page, PDF page, selected difference, source markers, and disposition.
SELECTION = (
    ('Acid Splash', 211, 4, 'target-visibility', ('one creature you can see', 'two creatures you can see'),
     ('Choose one creature within range',), 'in-card-2014-variant'),
    ('Call Lightning', 220, 4, 'cloud-distance-and-strike-location', ('100 feet', 'under the cloud'),
     ('100 feet directly above you', 'point you can see within range'), 'in-card-2014-variant'),
    ('Color Spray', 222, 4, 'blindness-end-time', ('until the end of your next turn',),
     ('until the spell ends',), 'in-card-2014-variant'),
    ('Contagion', 227, 4, 'poisoned-before-disease', ('target is poisoned', 'fails three of these saves'),
     ('on a hit, you afflict', 'three of these saving throws'), 'in-card-2014-variant'),
    ('Find Familiar', 240, 4, 'equipment-on-dismissal', ('wearing or carrying',),
     ('drops to 0 hit points', 'pocket dimension'), 'in-card-2014-variant'),
    ('Find Steed', 240, 5, 'reciprocal-telepathy', ('communicate with each other',),
     ('communicate with it', '1 mile'), 'in-card-2014-variant'),
    ('Glyph of Warding', 245, 5, 'surface-or-object-movement', ('surface or object is moved', '10 feet'),
     ('object is moved', '10 feet'), 'explicitly-adopted-in-ward-and-slow'),
    ('Levitate', 255, 5, 'loose-object', ('loose object',),
     ('object of your choice',), 'in-card-2014-variant'),
    ('Mass Cure Wounds', 258, 5, 'school-evocation', ('evo- cation', 'conjuration'),
     ('level evocation',), 'already-in-srd-card'),
    ('Moonbeam', 261, 5, 'movement-up-to-sixty', ('up to 60 feet',),
     ('move the beam 60 feet',), 'already-in-current-card'),
    ('Phantasmal Killer', 265, 5, 'repeat-save-at-end', ('at the end of its turns',),
     ('end of each of the target',), 'already-in-srd-card'),
    ('Polymorph', 266, 5, 'zero-hit-point-target', ('0 hit points',),
     ('creature with 0 hit points',), 'already-in-srd-card'),
    ('Revivify', 272, 5, 'school-necromancy', ('necromancy', 'conjuration'),
     ('level necromancy', 'diamonds worth 300'), 'already-in-srd-card'),
    ('Sanctuary', 273, 5, 'damage-ends-ward', ('deals damage to another creature',),
     ('casts a spell that affects an enemy',), 'in-card-2014-variant'),
    ('Sleet Storm', 276, 5, 'concentration-save-at-start', ('starts its turn in the spell',),
     ('is concentrating in the spell',), 'in-card-2014-variant'),
    ('Slow', 277, 5, 'repeat-save-each-turn', ('the end of each of its turns',),
     ('at the end of its turn', 'the spell is wasted'), 'already-in-current-card'),
    ('Unseen Servant', 284, 5, 'medium-force', ('medium force',),
     ('mindless, shapeless force',), 'in-card-2014-variant'),
)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def normalized(text):
    return ' '.join(text.replace('\u2019', "'").split()).casefold()


def check_markers(text, markers, subject):
    observed = normalized(text)
    for marker in markers:
        if normalized(marker) not in observed:
            raise ValueError(f'Source marker changed: {subject}: {marker}')


def correction_blocks(text):
    headings = list(CORRECTION.finditer(text))
    return {
        (heading.group(1).strip(), int(heading.group(2))):
        text[heading.end():headings[i + 1].start() if i + 1 < len(headings) else len(text)]
        for i, heading in enumerate(headings)
    }


def split_before_heading(text, heading):
    sections = re.split(r'^\s*' + re.escape(heading) + r'\s*$', text, flags=re.M)
    if len(sections) != 2:
        raise ValueError(f'Unexpected PHB errata section boundary: {heading}')
    return sections


def build(srd, errata, repo):
    extractor = runpy.run_path(str(repo / EXTRACTOR))
    srd_index_raw = (repo / SRD_INDEX).read_bytes().replace(b'\r\n', b'\n')
    srd_index = json.loads(srd_index_raw)
    srd_raw = srd.read_bytes()
    errata_raw = errata.read_bytes()
    if digest(srd_raw) != extractor['SHA256'] or digest(errata_raw) != ERRATA_SHA:
        raise ValueError('Unexpected SRD or PHB errata PDF hash')
    srd_pages = PdfReader(BytesIO(srd_raw)).pages
    srd_bodies = {row['nameEn']: row for row in extractor['extract_bodies'](
        {page: srd_pages[page - 1].extract_text() for page in range(114, 195)}, srd_index['entries'])}
    errata_pdf = PdfReader(BytesIO(errata_raw)).pages
    if len(errata_pdf) != 5 or 'Version 3.0' not in errata_pdf[0].extract_text():
        raise ValueError('Unexpected PHB errata edition or extent')
    earlier, page_four_spells = split_before_heading(errata_pdf[3].extract_text(), 'Spells')
    page_five_spells, _ = split_before_heading(errata_pdf[4].extract_text(), 'Appendix A: Conditions')
    corrections = {4: correction_blocks(page_four_spells), 5: correction_blocks(page_five_spells)}
    spell_headings = {
        (name, book_page, pdf_page): srd_bodies[ERRATA_ALIASES.get(name, name)]['level']
        for pdf_page, rows in corrections.items() for name, book_page in rows
        if (name, book_page) not in SPELL_LIST_ROWS
    }
    through_fifth = {key for key, level in spell_headings.items() if level <= 5}
    if len(spell_headings) != 28 or through_fifth != {row[:3] for row in SELECTION}:
        raise ValueError('PHB spell section coverage changed')
    darkvision = correction_blocks(earlier)['Darkvision', 183]
    check_markers(darkvision, ('dim light as if it were bright light', 'darkness as if it were dim light',
                              'lightly obscured'), 'Darkvision adventuring rule')
    witnesses = []
    for name, book_page, pdf_page, difference, errata_markers, srd_markers, disposition in SELECTION:
        srd_row = srd_bodies[name]
        errata_block = corrections[pdf_page][name, book_page]
        check_markers(errata_block, errata_markers, name + ' errata')
        check_markers(srd_row['body'], srd_markers, name + ' SRD')
        if srd_row['level'] > 5:
            raise ValueError(f'Outside selected playable circles: {name}')
        witnesses.append({'spellId': srd_row['id'], 'level': srd_row['level'], 'srdPages': srd_row['pages'],
                          'playerHandbookPage': book_page, 'errataPdfPage': pdf_page, 'difference': difference,
                          'srdBodySha256': digest(srd_row['body'].encode('utf-8')),
                          'errataBlockSha256': digest(normalized(errata_block).encode('utf-8')),
                          'disposition': disposition})
    return {
        'schemaVersion': 1, 'ruleset': '5e-2014', 'scope': 'phb-spell-section-errata-through-fifth-circle',
        'sources': {'srd': {'url': srd_index['sourceUrl'], 'sha256': digest(srd_raw)},
                    'errata': {'url': 'https://media.wizards.com/2021/dnd/downloads/PH-Errata.pdf',
                               'sha256': ERRATA_SHA, 'version': '3.0 (2021), Player Handbook 2014'}},
        'spellSectionCounts': {'spellHeadings': len(spell_headings), 'throughFifthCircle': len(through_fifth),
                               'higherCircle': len(spell_headings) - len(through_fifth),
                               'spellListHeadings': len(SPELL_LIST_ROWS)},
        'darkvisionAdventuringRule': {'mechanicId': 'srd51:2014:mechanic:darkvision',
                                     'errataPdfPage': 4, 'playerHandbookPage': 183,
                                     'errataBlockSha256': digest(normalized(darkvision).encode('utf-8'))},
        'witnesses': witnesses, 'selectedCount': len(witnesses), 'inputSha256': {SRD_INDEX: digest(srd_index_raw)},
        'extractorSha256': digest((repo / EXTRACTOR).read_bytes().replace(b'\r\n', b'\n')),
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('srd', type=Path)
    parser.add_argument('errata', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    report = build(args.srd, args.errata, ROOT)
    args.output.write_bytes((json.dumps(report, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    print(f"Verified {report['selectedCount']} selected PHB spell errata")

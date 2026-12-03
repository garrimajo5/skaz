"""Reproduce the 2014 habitat indexes from anonymous publisher captures."""
import argparse
from collections import defaultdict
from dataclasses import dataclass, field
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'catalog'
PUBLISHER = 'https://www.dndbeyond.com'
LEGACY_CARDS = {
    'ettin': '16860-ettin',
    'cloud-giant': '16827-cloud-giant',
    'fire-giant': '16862-fire-giant',
    'frost-giant': '16867-frost-giant',
    'hill-giant': '16923-hill-giant',
    'stone-giant': '17024-stone-giant',
    'storm-giant': '17026-storm-giant',
    'ogre': '16969-ogre',
    'oni': '16971-oni',
    'troll': '17040-troll',
}
FEY_LEGACY_CARDS = {
    'dryad': '16849-dryad',
    'green-hag': '16911-green-hag',
    'sea-hag': '17008-sea-hag',
    'satyr': '17005-satyr',
    'sprite': '17020-sprite',
    'blink-dog': '16809-blink-dog',
}
PLANT_LEGACY_CARDS = {
    'shrieker': '17013-shrieker',
    'violet-fungus': '17046-violet-fungus',
    'shambling-mound': '17011-shambling-mound',
    'treant': '17037-treant',
    'awakened-shrub': '16791-awakened-shrub',
    'awakened-tree': '16792-awakened-tree',
}
OOZE_LEGACY_CARDS = {
    'black-pudding': '16808-black-pudding',
    'gelatinous-cube': '16869-gelatinous-cube',
    'gray-ooze': '16909-gray-ooze',
    'ochre-jelly': '16967-ochre-jelly',
}
CELESTIAL_LEGACY_CARDS = {
    'deva': '16840-deva',
    'planetar': '16980-planetar',
    'solar': '17016-solar',
    'couatl': '16832-couatl',
    'pegasus': '16977-pegasus',
    'unicorn': '17042-unicorn',
}
CONSTRUCT_LEGACY_CARDS = {
    'animated-armor': '16786-animated-armor',
    'flying-sword': '16865-flying-sword',
    'rug-of-smothering': '17000-rug-of-smothering',
    'clay-golem': '16825-clay-golem',
    'flesh-golem': '16863-flesh-golem',
    'iron-golem': '16935-iron-golem',
    'stone-golem': '17025-stone-golem',
    'homunculus': '16926-homunculus',
    'shield-guardian': '17012-shield-guardian',
}
ABERRATION_LEGACY_CARDS = {
    'aboleth': '16762-aboleth',
    'chuul': '16824-chuul',
    'cloaker': '16826-cloaker',
    'gibbering-mouther': '16901-gibbering-mouther',
    'otyugh': '16973-otyugh',
}
UNDEAD_LEGACY_CARDS = {
    'ghost': '16871-ghost',
    'ghast': '16870-ghast',
    'ghoul': '16872-ghoul',
    'lich': '16943-lich',
    'mummy': '16961-mummy',
    'mummy-lord': '16962-mummy-lord',
    'shadow': '17010-shadow',
    'skeleton': '17015-skeleton',
    'minotaur-skeleton': '16959-minotaur-skeleton',
    'warhorse-skeleton': '17050-warhorse-skeleton',
    'specter': '17017-specter',
    'vampire': '17043-vampire',
    'vampire-spawn': '17044-vampire-spawn',
    'wight': '17059-wight',
    'will-o-wisp': '17060-will-o-wisp',
    'wraith': '17064-wraith',
    'zombie': '17077-zombie',
    'ogre-zombie': '16970-ogre-zombie',
}
PUBLISHER_NAMES = {'srd51:2014:monster:will-o-wisp': "Will-o'-Wisp"}
PUBLISHER_MONSTER_TYPES = {'srd51:2014:monster:vampire': 'undead (shapechanger)'}
CARDS_WITHOUT_HABITAT = frozenset((
    'deva', 'planetar', 'solar', 'animated-armor', 'flying-sword',
    'rug-of-smothering', 'clay-golem', 'flesh-golem', 'iron-golem',
    'stone-golem', 'homunculus', 'lich', 'ogre-zombie', 'warhorse-skeleton',
))
HABITATS = set('arctic coastal desert forest grassland hill mountain swamp underdark underwater urban'.split())
FIELDS = {
    'page-title': 'title',
    'mon-stat-block__name-link': 'card',
    'mon-stat-block__meta': 'meta',
    'mon-stat-block__attribute': 'attributes',
    'mon-stat-block__tidbit': 'tidbits',
    'ability-block__stat': 'abilities',
    'monster-source': 'source',
    'environment-tags': 'habitatGroup',
    'environment-tag': 'habitats',
}
PACKS = ('srd51-giants', 'srd51-giant-kin', 'srd51-encounter-monsters', 'srd51-encounter-threats')


@dataclass
class Field:
    key: str
    tag: str
    href: str | None
    depth: int = 1
    text: list[str] = field(default_factory=list)


class Card(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = []
        self.fields = defaultdict(list)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        for capture in self.active:
            if capture.tag == tag:
                capture.depth += 1
        for css in attrs.get('class', '').split():
            key = FIELDS.get(css)
            if key == 'habitats' and not any(item.key == 'habitatGroup' for item in self.active):
                continue
            if key:
                self.active.append(Field(key, tag, attrs.get('href')))
        if attrs.get('id') == 'legacy-badge':
            self.active.append(Field('legacy', tag, None))

    def handle_endtag(self, tag):
        for capture in self.active[:]:
            if capture.tag != tag:
                continue
            capture.depth -= 1
            if capture.depth == 0:
                value = ' '.join(''.join(capture.text).split())
                self.fields[capture.key].append((value, capture.href))
                self.active.remove(capture)

    def handle_data(self, data):
        for capture in self.active:
            capture.text.append(data)

    def only(self, key):
        values = self.fields[key]
        if len(values) != 1:
            raise ValueError(f'Expected one publisher field: {key}')
        return values[0]

    def match(self, key, pattern):
        values = [re.fullmatch(pattern, value) for value, _ in self.fields[key]]
        matches = [match for match in values if match]
        if len(matches) != 1:
            raise ValueError(f'Expected one publisher value for {pattern}')
        return matches[0].group(1)


def inspect_card(html, path, entry, *, allow_missing_habitat=False):
    card = Card()
    card.feed(html)
    card.close()
    if card.active or card.only('legacy')[0] != 'Legacy':
        raise ValueError(f'Incomplete card or missing legacy badge: {path}')
    name = entry['name']['en']
    publisher_name = PUBLISHER_NAMES.get(entry['id'], name)
    if card.only('title')[0] != publisher_name or card.only('card') != (publisher_name, path):
        raise ValueError(f'Publisher title or identity differs: {path}')
    source = re.fullmatch(r'Basic Rules \(2014\), pg\. (\d+)', card.only('source')[0])
    if not source:
        raise ValueError(f'Expected the 2014 Basic Rules source: {path}')
    monster = entry['monster']
    publisher_type = PUBLISHER_MONSTER_TYPES.get(entry['id'], monster['type'])
    if card.only('meta')[0].split(',', 1)[0].lower() != f"{monster['size']} {publisher_type}":
        raise ValueError(f'Type or size differs: {path}')
    fields = {
        'armorClass': ('attributes', r'Armor Class (\d+).*'),
        'hitPoints': ('attributes', r'Hit Points (\d+).*'),
        'challenge': ('tidbits', r'Challenge ([\d/]+).*'),
    }
    for key, (section, pattern) in fields.items():
        if card.match(section, pattern) != str(monster[key]):
            raise ValueError(f'{key} differs for {name}')
    for ability, value in monster['abilities'].items():
        if card.match('abilities', rf'{ability.upper()} (\d+).*') != str(value):
            raise ValueError(f'{ability} differs for {name}')
    if int(card.match('attributes', r'Speed (\d+) ft\..*')) != monster['speed']['walk']:
        raise ValueError(f'Walking speed differs for {name}')

    if allow_missing_habitat and not card.fields['habitatGroup'] and not card.fields['habitats']:
        return int(source.group(1)), []

    if not card.only('habitatGroup')[0].startswith('Habitat:'):
        raise ValueError(f'Publisher habitat heading differs: {path}')
    habitats = [label.lower() for label, _ in card.fields['habitats']]
    if not habitats or len(set(habitats)) != len(habitats) or not set(habitats) <= HABITATS:
        raise ValueError(f'Unknown or ambiguous habitat labels for {name}')
    return int(source.group(1)), habitats


def audit(folder, creature_type='giant'):
    if creature_type == 'giant':
        inventory_file = 'srd51-giant-inventory.json'
        cards, packs, scope = LEGACY_CARDS, PACKS, 'srd51Giants'
    elif creature_type in ('fey', 'plant'):
        inventory_file = 'srd51-fey-plant-inventory.json'
        cards, scope, packs = {
            'fey': (FEY_LEGACY_CARDS, 'srd51Fey', ('srd51-forest',)),
            'plant': (PLANT_LEGACY_CARDS, 'srd51Plants',
                      ('srd51-forest', 'srd51-elementals', 'srd51-encounter-threats')),
        }[creature_type]
    elif creature_type == 'ooze':
        inventory_file = 'srd51-oozes.coverage.json'
        cards, packs, scope = OOZE_LEGACY_CARDS, ('srd51-oozes', 'srd51-dungeon-crawlers'), 'srd51Oozes'
    elif creature_type == 'celestial':
        inventory_file = 'srd51-celestial-inventory.json'
        cards, packs, scope = CELESTIAL_LEGACY_CARDS, ('srd51-angels', 'srd51-celestials'), 'srd51Celestials'
    elif creature_type == 'construct':
        inventory_file = 'srd51-constructs-inventory.json'
        cards, scope = CONSTRUCT_LEGACY_CARDS, 'srd51Constructs'
        packs = ('srd51-animated-objects', 'srd51-golems', 'srd51-utility-constructs')
    elif creature_type == 'aberration':
        inventory_file = 'srd51-aberration-inventory.json'
        cards, scope = ABERRATION_LEGACY_CARDS, 'srd51Aberrations'
        packs = ('srd51-aberrations', 'srd51-dungeon-crawlers')
    elif creature_type == 'undead':
        inventory_file = 'srd51-undead-inventory.json'
        cards, scope = UNDEAD_LEGACY_CARDS, 'srd51Undead'
        packs = ('srd51-created-undead', 'srd51-encounter-monsters', 'srd51-monsters',
                 'srd51-shadow-undead', 'srd51-spirits', 'srd51-undead-elites',
                 'srd51-undead-rulers', 'srd51-undead-variants')
    else:
        raise ValueError(f'Unsupported creature type: {creature_type}')

    inventory = json.loads((CATALOG / inventory_file).read_bytes())
    if creature_type == 'ooze':
        indexed = [dict(row, page=row['pages'][0]) for row in inventory['entries']]
        expected_count = inventory['expectedSubsetCount']
    elif creature_type == 'undead':
        indexed, expected_count = inventory['entries'], inventory['expectedCount']
    else:
        section = next(row for row in inventory['sections'] if row['monsterType'] == creature_type)
        indexed, expected_count = section['entries'], section['expectedCount']
    if (len(indexed) != expected_count or len(indexed) != len(cards) or
            {row['id'].rsplit(':', 1)[1] for row in indexed} != set(cards)):
        raise ValueError(f'The evidence must cover the exact {creature_type} inventory')
    ids = {row['id'] for row in indexed}
    entries = {}
    for pack in packs:
        for entry in json.loads((CATALOG / (pack + '.json')).read_bytes())['entries']:
            if entry['id'] not in ids:
                continue
            if entry['id'] in entries:
                raise ValueError(f"Duplicated SRD card: {entry['id']}")
            entries[entry['id']] = entry
    if set(entries) != ids:
        raise ValueError(f'Missing SRD cards: {sorted(ids - set(entries))}')
    captures = json.loads((folder / 'capture.json').read_bytes())
    results = {}
    dates = set()
    for row in indexed:
        entry = entries[row['id']]
        if (entry['ruleset'] != '5e-2014' or entry['name']['en'] != row['nameEn'] or
                entry['monster']['type'] != creature_type or
                entry['source']['url'] != f"{inventory['sourceUrl']}#page={row['page']}"):
            raise ValueError(f"Unexpected SRD card provenance: {row['id']}")
        slug = row['id'].rsplit(':', 1)[1]
        filename = slug + '.html'
        path = '/monsters/' + cards[slug]
        url = PUBLISHER + path
        raw = (folder / filename).read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        capture = captures[filename]
        if (capture['outcome'] != 'complete' or capture['status'] != 200 or
                capture['requestedUrl'] != url or capture['finalUrl'] != url or
                capture['bodyFile'] != filename or capture['bytes'] != len(raw) or capture['sha256'] != digest):
            raise ValueError(f'Publisher capture differs from the verified receipt: {filename}')
        source_page, habitats = inspect_card(
            raw.decode('utf-8'), path, entry,
            allow_missing_habitat=slug in CARDS_WITHOUT_HABITAT,
        )
        dates.add(capture['capturedAt'][:10])
        results[row['id']] = {
            'page': row['page'],
            'habitats': habitats,
            'publisher': {'url': url, 'page': source_page, 'sha256': digest, 'bytes': len(raw)},
        }
    if len(dates) != 1:
        raise ValueError('Expected a single dated source batch')
    return {
        'schemaVersion': 1,
        'ruleset': '5e-2014',
        'sourceUrl': inventory['sourceUrl'],
        'scope': scope,
        'checkedOn': dates.pop(),
        'entries': results,
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('evidence', type=Path)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--type', choices=('giant', 'fey', 'plant', 'ooze', 'celestial', 'construct', 'aberration', 'undead'), default='giant')
    args = parser.parse_args()
    result = audit(args.evidence, args.type)
    if args.check:
        report = CATALOG / f'srd51-{args.type}-habitats.json'
        if result != json.loads(report.read_bytes()):
            raise SystemExit('The checked-in habitat index differs')
        print(f"Verified {len(result['entries'])} {args.type} habitat records")
    else:
        print(json.dumps(result, indent=2))

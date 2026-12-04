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
FIEND_LEGACY_CARDS = {
    'balor': '16797-balor',
    'dretch': '16846-dretch',
    'glabrezu': '16902-glabrezu',
    'hezrou': '16922-hezrou',
    'marilith': '16952-marilith',
    'nalfeshnee': '16963-nalfeshnee',
    'quasit': '16988-quasit',
    'vrock': '17047-vrock',
    'barbed-devil': '16800-barbed-devil',
    'bearded-devil': '16803-bearded-devil',
    'bone-devil': '16813-bone-devil',
    'chain-devil': '16822-chain-devil',
    'erinyes': '16858-erinyes',
    'horned-devil': '16927-horned-devil',
    'ice-devil': '16931-ice-devil',
    'imp': '16933-imp',
    'lemure': '16942-lemure',
    'pit-fiend': '16979-pit-fiend',
    'night-hag': '16965-night-hag',
    'hell-hound': '16921-hell-hound',
    'nightmare': '16964-nightmare',
    'rakshasa': '16990-rakshasa',
    'succubus-incubus': '17027-succubus',
}
DRAGON_LEGACY_CARDS = {
    'ancient-black-dragon': '16775-ancient-black-dragon',
    'adult-black-dragon': '16764-adult-black-dragon',
    'young-black-dragon': '17067-young-black-dragon',
    'black-dragon-wyrmling': '16807-black-dragon-wyrmling',
    'ancient-blue-dragon': '16776-ancient-blue-dragon',
    'adult-blue-dragon': '16765-adult-blue-dragon',
    'young-blue-dragon': '17068-young-blue-dragon',
    'blue-dragon-wyrmling': '16811-blue-dragon-wyrmling',
    'ancient-green-dragon': '16781-ancient-green-dragon',
    'adult-green-dragon': '16770-adult-green-dragon',
    'young-green-dragon': '17073-young-green-dragon',
    'green-dragon-wyrmling': '16910-green-dragon-wyrmling',
    'ancient-red-dragon': '16782-ancient-red-dragon',
    'adult-red-dragon': '16771-adult-red-dragon',
    'young-red-dragon': '17074-young-red-dragon',
    'red-dragon-wyrmling': '16993-red-dragon-wyrmling',
    'ancient-white-dragon': '16784-ancient-white-dragon',
    'adult-white-dragon': '16773-adult-white-dragon',
    'young-white-dragon': '17076-young-white-dragon',
    'white-dragon-wyrmling': '17058-white-dragon-wyrmling',
    'ancient-brass-dragon': '16777-ancient-brass-dragon',
    'adult-brass-dragon': '16766-adult-brass-dragon',
    'young-brass-dragon': '17069-young-brass-dragon',
    'brass-dragon-wyrmling': '16814-brass-dragon-wyrmling',
    'ancient-bronze-dragon': '16778-ancient-bronze-dragon',
    'adult-bronze-dragon': '16767-adult-bronze-dragon',
    'young-bronze-dragon': '17070-young-bronze-dragon',
    'bronze-dragon-wyrmling': '16815-bronze-dragon-wyrmling',
    'ancient-copper-dragon': '16779-ancient-copper-dragon',
    'adult-copper-dragon': '16768-adult-copper-dragon',
    'young-copper-dragon': '17071-young-copper-dragon',
    'copper-dragon-wyrmling': '16831-copper-dragon-wyrmling',
    'ancient-gold-dragon': '16780-ancient-gold-dragon',
    'adult-gold-dragon': '16769-adult-gold-dragon',
    'young-gold-dragon': '17072-young-gold-dragon',
    'gold-dragon-wyrmling': '17098-gold-dragon-wyrmling',
    'ancient-silver-dragon': '16783-ancient-silver-dragon',
    'adult-silver-dragon': '16772-adult-silver-dragon',
    'young-silver-dragon': '17075-young-silver-dragon',
    'silver-dragon-wyrmling': '17014-silver-dragon-wyrmling',
    'dragon-turtle': '16845-dragon-turtle',
    'pseudodragon': '16986-pseudodragon',
    'wyvern': '17065-wyvern',
}
ELEMENTAL_LEGACY_CARDS = {
    'azer': '16794-azer',
    'air-elemental': '16774-air-elemental',
    'earth-elemental': '16853-earth-elemental',
    'fire-elemental': '16861-fire-elemental',
    'water-elemental': '17051-water-elemental',
    'gargoyle': '16868-gargoyle',
    'djinni': '16842-djinni',
    'efreeti': '16854-efreeti',
    'invisible-stalker': '16934-invisible-stalker',
    'magmin': '16949-magmin',
    'dust-mephit': '16851-dust-mephit',
    'ice-mephit': '16932-ice-mephit',
    'magma-mephit': '16948-magma-mephit',
    'steam-mephit': '17022-steam-mephit',
    'salamander': '17004-salamander',
    'xorn': '17066-xorn',
}
HUMANOID_LEGACY_CARDS = {
    'bugbear': '16817-bugbear',
    'duergar': '16850-duergar',
    'drow': '17133-drow',
    'gnoll': '16904-gnoll',
    'deep-gnome': '17211-deep-gnome-svirfneblin',
    'goblin': '16907-goblin',
    'grimlock': '16914-grimlock',
    'half-red-dragon-veteran': '16918-half-red-dragon-veteran',
    'hobgoblin': '16925-hobgoblin',
    'kobold': '16939-kobold',
    'lizardfolk': '16946-lizardfolk',
    'werebear': '17053-werebear',
    'wereboar': '17054-wereboar',
    'wererat': '17055-wererat',
    'weretiger': '17056-weretiger',
    'werewolf': '17057-werewolf',
    'merfolk': '16955-merfolk',
    'orc': '16972-orc',
    'sahuagin': '17003-sahuagin',
}
NPC_LEGACY_CARDS = {
    'acolyte': '16763-acolyte',
    'archmage': '16789-archmage',
    'assassin': '16790-assassin',
    'bandit': '16798-bandit',
    'bandit-captain': '16799-bandit-captain',
    'berserker': '16805-berserker',
    'commoner': '16829-commoner',
    'cult-fanatic': '16836-cult-fanatic',
    'cultist': '16835-cultist',
    'druid': '16848-druid',
    'gladiator': '16903-gladiator',
    'guard': '16915-guard',
    'knight': '16938-knight',
    'mage': '16947-mage',
    'noble': '16966-noble',
    'scout': '17007-scout',
    'spy': '17021-spy',
    'thug': '17035-thug',
    'tribal-warrior': '17038-tribal-warrior',
    'veteran': '17045-veteran',
}
MONSTROSITY_LEGACY_CARDS = {
    'ankheg': '16787-ankheg',
    'basilisk': '16801-basilisk',
    'behir': '16804-behir',
    'bulette': '16818-bulette',
    'centaur': '16821-centaur',
    'chimera': '16823-chimera',
    'cockatrice': '16828-cockatrice',
    'darkmantle': '16837-darkmantle',
    'doppelganger': '16843-doppelganger',
    'drider': '16847-drider',
    'ettercap': '16859-ettercap',
    'gorgon': '16908-gorgon',
    'grick': '16912-grick',
    'griffon': '16913-griffon',
    'harpy': '16919-harpy',
    'hippogriff': '16924-hippogriff',
    'hydra': '16929-hydra',
    'kraken': '16940-kraken',
    'lamia': '16941-lamia',
    'manticore': '16951-manticore',
    'medusa': '16954-medusa',
    'merrow': '16956-merrow',
    'mimic': '16957-mimic',
    'minotaur': '16958-minotaur',
    'guardian-naga': '16916-guardian-naga',
    'spirit-naga': '17019-spirit-naga',
    'owlbear': '16975-owlbear',
    'purple-worm': '16987-purple-worm',
    'remorhaz': '16995-remorhaz',
    'roc': '16998-roc',
    'roper': '16999-roper',
    'rust-monster': '17001-rust-monster',
    'androsphinx': '16785-androsphinx',
    'gynosphinx': '16917-gynosphinx',
    'tarrasque': '17034-tarrasque',
    'death-dog': '16838-death-dog',
    'phase-spider': '16978-phase-spider',
    'winter-wolf': '17061-winter-wolf',
    'worg': '17063-worg',
}
BEAST_LEGACY_CARDS = {
    'plesiosaurus': '16981-plesiosaurus',
    'triceratops': '17039-triceratops',
    'tyrannosaurus-rex': '17041-tyrannosaurus-rex',
    'stirge': '17023-stirge',
    'ape': '16788-ape',
    'axe-beak': '16793-axe-beak',
    'baboon': '16795-baboon',
    'badger': '16796-badger',
    'bat': '16802-bat',
    'black-bear': '16806-black-bear',
    'blood-hawk': '16810-blood-hawk',
    'boar': '16812-boar',
    'brown-bear': '16816-brown-bear',
    'camel': '16819-camel',
    'cat': '16820-cat',
    'constrictor-snake': '16830-constrictor-snake',
    'crab': '16833-crab',
    'crocodile': '16834-crocodile',
    'deer': '16839-deer',
    'dire-wolf': '16841-dire-wolf',
    'draft-horse': '16844-draft-horse',
    'eagle': '16852-eagle',
    'elephant': '16855-elephant',
    'elk': '16857-elk',
    'flying-snake': '16864-flying-snake',
    'frog': '16866-frog',
    'giant-ape': '16873-giant-ape',
    'giant-badger': '16874-giant-badger',
    'giant-bat': '16875-giant-bat',
    'giant-boar': '16876-giant-boar',
    'giant-centipede': '16877-giant-centipede',
    'giant-constrictor-snake': '16878-giant-constrictor-snake',
    'giant-crab': '16879-giant-crab',
    'giant-crocodile': '16880-giant-crocodile',
    'giant-eagle': '16881-giant-eagle',
    'giant-elk': '16882-giant-elk',
    'giant-fire-beetle': '16883-giant-fire-beetle',
    'giant-frog': '16884-giant-frog',
    'giant-goat': '16885-giant-goat',
    'giant-hyena': '16886-giant-hyena',
    'giant-lizard': '16887-giant-lizard',
    'giant-octopus': '16888-giant-octopus',
    'giant-owl': '16889-giant-owl',
    'giant-poisonous-snake': '16890-giant-poisonous-snake',
    'giant-rat': '16891-giant-rat',
    'giant-scorpion': '16892-giant-scorpion',
    'giant-sea-horse': '16893-giant-sea-horse',
    'giant-shark': '16894-giant-shark',
    'giant-spider': '16895-giant-spider',
    'giant-toad': '16896-giant-toad',
    'giant-vulture': '16897-giant-vulture',
    'giant-wasp': '16898-giant-wasp',
    'giant-weasel': '16899-giant-weasel',
    'giant-wolf-spider': '16900-giant-wolf-spider',
    'goat': '16906-goat',
    'hawk': '16920-hawk',
    'hunter-shark': '16928-hunter-shark',
    'hyena': '16930-hyena',
    'jackal': '16936-jackal',
    'killer-whale': '16937-killer-whale',
    'lion': '16944-lion',
    'lizard': '16945-lizard',
    'mammoth': '16950-mammoth',
    'mastiff': '16953-mastiff',
    'mule': '16960-mule',
    'octopus': '16968-octopus',
    'owl': '16974-owl',
    'panther': '16976-panther',
    'poisonous-snake': '16982-poisonous-snake',
    'polar-bear': '16983-polar-bear',
    'pony': '16984-pony',
    'quipper': '16989-quipper',
    'rat': '16991-rat',
    'raven': '16992-raven',
    'reef-shark': '16994-reef-shark',
    'rhinoceros': '16996-rhinoceros',
    'riding-horse': '16997-riding-horse',
    'saber-toothed-tiger': '17002-saber-toothed-tiger',
    'scorpion': '17006-scorpion',
    'sea-horse': '17009-sea-horse',
    'spider': '17018-spider',
    'swarm-of-bats': '17028-swarm-of-bats',
    'swarm-of-insects': '17029-swarm-of-insects',
    'swarm-of-poisonous-snakes': '17030-swarm-of-poisonous-snakes',
    'swarm-of-quippers': '17031-swarm-of-quippers',
    'swarm-of-rats': '17032-swarm-of-rats',
    'swarm-of-ravens': '17033-swarm-of-ravens',
    'tiger': '17036-tiger',
    'vulture': '17048-vulture',
    'warhorse': '17049-warhorse',
    'weasel': '17052-weasel',
    'wolf': '17062-wolf',
}
PUBLISHER_NAMES = {
    'srd51:2014:monster:will-o-wisp': "Will-o'-Wisp",
    'srd51:2014:monster:succubus-incubus': 'Succubus',
}
PUBLISHER_MONSTER_TYPES = {
    **{f'srd51:2014:monster:{kind}': 'humanoid (any race)' for kind in NPC_LEGACY_CARDS},
    'srd51:2014:monster:vampire': 'undead (shapechanger)',
    'srd51:2014:monster:balor': 'fiend (demon)',
    'srd51:2014:monster:dretch': 'fiend (demon)',
    'srd51:2014:monster:glabrezu': 'fiend (demon)',
    'srd51:2014:monster:hezrou': 'fiend (demon)',
    'srd51:2014:monster:marilith': 'fiend (demon)',
    'srd51:2014:monster:nalfeshnee': 'fiend (demon)',
    'srd51:2014:monster:quasit': 'fiend (demon, shapechanger)',
    'srd51:2014:monster:vrock': 'fiend (demon)',
    'srd51:2014:monster:barbed-devil': 'fiend (devil)',
    'srd51:2014:monster:bearded-devil': 'fiend (devil)',
    'srd51:2014:monster:bone-devil': 'fiend (devil)',
    'srd51:2014:monster:chain-devil': 'fiend (devil)',
    'srd51:2014:monster:erinyes': 'fiend (devil)',
    'srd51:2014:monster:horned-devil': 'fiend (devil)',
    'srd51:2014:monster:ice-devil': 'fiend (devil)',
    'srd51:2014:monster:imp': 'fiend (devil)',
    'srd51:2014:monster:lemure': 'fiend (devil)',
    'srd51:2014:monster:pit-fiend': 'fiend (devil)',
    'srd51:2014:monster:succubus-incubus': 'fiend (shapechanger)',
    'srd51:2014:monster:bugbear': 'humanoid (goblinoid)',
    'srd51:2014:monster:duergar': 'humanoid (dwarf)',
    'srd51:2014:monster:drow': 'humanoid (elf)',
    'srd51:2014:monster:gnoll': 'humanoid (gnoll)',
    'srd51:2014:monster:deep-gnome': 'humanoid (gnome)',
    'srd51:2014:monster:goblin': 'humanoid (goblinoid)',
    'srd51:2014:monster:grimlock': 'humanoid (grimlock)',
    'srd51:2014:monster:half-red-dragon-veteran': 'humanoid (human)',
    'srd51:2014:monster:hobgoblin': 'humanoid (goblinoid)',
    'srd51:2014:monster:kobold': 'humanoid (kobold)',
    'srd51:2014:monster:lizardfolk': 'humanoid (lizardfolk)',
    'srd51:2014:monster:werebear': 'humanoid (human, shapechanger)',
    'srd51:2014:monster:wereboar': 'humanoid (human, shapechanger)',
    'srd51:2014:monster:wererat': 'humanoid (human, shapechanger)',
    'srd51:2014:monster:weretiger': 'humanoid (human, shapechanger)',
    'srd51:2014:monster:werewolf': 'humanoid (human, shapechanger)',
    'srd51:2014:monster:merfolk': 'humanoid (merfolk)',
    'srd51:2014:monster:orc': 'humanoid (orc)',
    'srd51:2014:monster:sahuagin': 'humanoid (sahuagin)',
    'srd51:2014:monster:doppelganger': 'monstrosity (shapechanger)',
    'srd51:2014:monster:mimic': 'monstrosity (shapechanger)',
    'srd51:2014:monster:kraken': 'monstrosity (titan)',
    'srd51:2014:monster:tarrasque': 'monstrosity (titan)',
    **{f'srd51:2014:monster:swarm-of-{kind}': 'swarm of tiny beasts'
       for kind in ('bats', 'insects', 'poisonous-snakes', 'quippers', 'rats', 'ravens')},
}
CARDS_WITHOUT_HABITAT = frozenset((
    'deva', 'planetar', 'solar', 'animated-armor', 'flying-sword',
    'rug-of-smothering', 'clay-golem', 'flesh-golem', 'iron-golem',
    'stone-golem', 'homunculus', 'lich', 'ogre-zombie', 'warhorse-skeleton',
    'balor', 'dretch', 'glabrezu', 'hezrou', 'marilith', 'nalfeshnee', 'quasit', 'vrock',
    'barbed-devil', 'bearded-devil', 'bone-devil', 'chain-devil', 'erinyes', 'horned-devil',
    'ice-devil', 'imp', 'lemure', 'pit-fiend', 'night-hag', 'nightmare',
    'black-dragon-wyrmling', 'blue-dragon-wyrmling', 'green-dragon-wyrmling',
    'red-dragon-wyrmling', 'white-dragon-wyrmling',
    'brass-dragon-wyrmling', 'bronze-dragon-wyrmling', 'copper-dragon-wyrmling', 'silver-dragon-wyrmling',
    'azer', 'magmin', 'half-red-dragon-veteran', 'bat', 'frog', 'hawk', 'lizard', 'sea-horse', 'spider', 'weasel',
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
    # Some layouts repeat the same page heading. The stat block link remains unique.
    if ({text for text, _ in card.fields['title']} != {publisher_name} or
            card.only('card') != (publisher_name, path)):
        raise ValueError(f'Publisher title or identity differs: {path}')
    source = re.fullmatch(r'Basic Rules \(2014\), pg\. (\d+)', card.only('source')[0])
    if not source:
        raise ValueError(f'Expected the 2014 Basic Rules source: {path}')
    monster = entry['monster']
    publisher_type = PUBLISHER_MONSTER_TYPES.get(entry['id'], monster['type'])
    if card.only('meta')[0].rsplit(',', 1)[0].lower() != f"{monster['size']} {publisher_type}":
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
    elif creature_type == 'fiend':
        inventory_file = 'srd51-fiend-inventory.json'
        cards, scope = FIEND_LEGACY_CARDS, 'srd51Fiends'
        packs = ('srd51-demon-casters', 'srd51-demon-commanders', 'srd51-demon-horrors',
                 'srd51-devil-enforcers', 'srd51-devil-guards', 'srd51-devil-warriors',
                 'srd51-dungeon-encounters', 'srd51-fiend-intrigues', 'srd51-lesser-fiends',
                 'srd51-night-fiends', 'srd51-pit-fiend')
    elif creature_type == 'dragon':
        inventory_file = 'srd51-dragon-inventory.json'
        cards, scope = DRAGON_LEGACY_CARDS, 'srd51Dragons'
        packs = ('srd51-chromatic-adults', 'srd51-chromatic-ancients', 'srd51-chromatic-young',
                 'srd51-metallic-adults', 'srd51-metallic-ancients', 'srd51-metallic-young', 'srd51-dragon-kin')
    elif creature_type == 'elemental':
        inventory_file = 'srd51-elemental-inventory.json'
        cards, scope = ELEMENTAL_LEGACY_CARDS, 'srd51Elementals'
        packs = ('srd51-djinni', 'srd51-dust-mephit', 'srd51-efreeti', 'srd51-elementals',
                 'srd51-encounter-threats', 'srd51-ice-mephit', 'srd51-invisible-stalker',
                 'srd51-magma-mephit', 'srd51-magmin', 'srd51-salamander', 'srd51-steam-mephit',
                 'srd51-stone-encounters', 'srd51-xorn')
    elif creature_type == 'humanoid':
        inventory_file = 'srd51-humanoid-inventory.json'
        cards, scope = HUMANOID_LEGACY_CARDS, 'srd51Humanoids'
        packs = ('srd51-deep-gnome', 'srd51-drow', 'srd51-duergar', 'srd51-encounter-monsters',
                 'srd51-grimlock', 'srd51-half-red-dragon-veteran', 'srd51-humanoid-encounters',
                 'srd51-merfolk', 'srd51-monsters', 'srd51-sahuagin', 'srd51-werebear',
                 'srd51-wereboar', 'srd51-wererat', 'srd51-weretiger', 'srd51-werewolf')
    elif creature_type == 'npc':
        inventory_file = 'srd51-npc-inventory.json'
        cards, scope = NPC_LEGACY_CARDS, 'srd51Npcs'
        packs = ('srd51-common-npcs', 'srd51-npc-roles', 'srd51-npc-leaders',
                 'srd51-npc-casters', 'srd51-npc-specialists')
    elif creature_type == 'monstrosity':
        inventory_file = 'srd51-monstrosity-inventory.json'
        cards, scope = MONSTROSITY_LEGACY_CARDS, 'srd51Monstrosities'
        packs = ('srd51-androsphinx', 'srd51-behir', 'srd51-bulette', 'srd51-centaur',
                 'srd51-chimera', 'srd51-cockatrice', 'srd51-darkmantle', 'srd51-death-dog',
                 'srd51-doppelganger', 'srd51-drider', 'srd51-dungeon-crawlers', 'srd51-dungeon-encounters',
                 'srd51-encounter-threats', 'srd51-feather-token', 'srd51-gorgon', 'srd51-grick',
                 'srd51-griffon', 'srd51-guardian-naga', 'srd51-gynosphinx', 'srd51-hippogriff',
                 'srd51-hydra', 'srd51-kraken', 'srd51-lamia', 'srd51-manticore',
                 'srd51-medusa', 'srd51-merrow', 'srd51-owlbear', 'srd51-purple-worm',
                 'srd51-remorhaz', 'srd51-spirit-naga', 'srd51-stone-encounters', 'srd51-tarrasque',
                 'srd51-winter-wolf', 'srd51-worg')
    elif creature_type == 'beast':
        inventory_file = 'srd51-beast-inventory.json'
        cards, scope = BEAST_LEGACY_CARDS, 'srd51Beasts'
        packs = ('srd51-axe-beak', 'srd51-black-bear', 'srd51-blood-hawk',
                 'srd51-boar', 'srd51-constrictor-snake', 'srd51-crocodile', 'srd51-deer',
                 'srd51-draft-horse', 'srd51-dungeon-crawlers', 'srd51-eagle', 'srd51-encounter-monsters',
                 'srd51-familiar-forms', 'srd51-flying-snake', 'srd51-giant-ape',
                 'srd51-giant-badger', 'srd51-giant-bat', 'srd51-giant-boar', 'srd51-giant-centipede',
                 'srd51-giant-constrictor-snake', 'srd51-giant-crab', 'srd51-giant-crocodile',
                 'srd51-giant-eagle', 'srd51-giant-elk', 'srd51-giant-fire-beetle', 'srd51-giant-frog',
                 'srd51-giant-goat', 'srd51-giant-hyena', 'srd51-giant-lizard', 'srd51-giant-octopus',
                 'srd51-giant-owl', 'srd51-giant-poisonous-snake', 'srd51-giant-rat',
                 'srd51-giant-sea-horse', 'srd51-giant-shark', 'srd51-plesiosaurus', 'srd51-small-beasts', 'srd51-steeds', 'srd51-stirge',
                 'srd51-triceratops', 'srd51-tyrannosaurus-rex', 'srd51-wonder',
                 'srd51-giant-toad', 'srd51-giant-vulture', 'srd51-giant-wasp', 'srd51-giant-weasel',
                 'srd51-giant-wolf-spider', 'srd51-goat', 'srd51-hunter-shark', 'srd51-hyena',
                 'srd51-jackal', 'srd51-killer-whale', 'srd51-lion', 'srd51-mammoth', 'srd51-mule',
                 'srd51-panther', 'srd51-polar-bear', 'srd51-reef-shark', 'srd51-summoned-forms',
                 'srd51-saber-toothed-tiger', 'srd51-scorpion', 'srd51-swarm-of-bats',
                 'srd51-swarm-of-insects', 'srd51-swarm-of-poisonous-snakes', 'srd51-swarm-of-quippers',
                 'srd51-swarm-of-rats', 'srd51-swarm-of-ravens', 'srd51-tiger', 'srd51-vulture')
    else:
        raise ValueError(f'Unsupported creature type: {creature_type}')

    inventory = json.loads((CATALOG / inventory_file).read_bytes())
    if creature_type == 'ooze':
        indexed = [dict(row, page=row['pages'][0]) for row in inventory['entries']]
        expected_count = inventory['expectedSubsetCount']
    elif creature_type in ('undead', 'npc'):
        indexed, expected_count = inventory['entries'], inventory['expectedCount']
    else:
        section = next(row for row in inventory['sections'] if row['monsterType'] == creature_type)
        indexed, expected_count = section['entries'], section['expectedCount']
    if len(indexed) != expected_count:
        raise ValueError(f'The {creature_type} inventory count differs')
    if creature_type == 'npc':
        # The 2014 digital Priest walks 30 feet, compared with 25 in the pinned PDF.
        indexed = [row for row in indexed if row['id'] != 'srd51:2014:monster:priest']
    if (len(indexed) != len(cards) or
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
    wanted_type = 'humanoid' if creature_type == 'npc' else creature_type
    for row in indexed:
        entry = entries[row['id']]
        if (entry['ruleset'] != '5e-2014' or entry['name']['en'] != row['nameEn'] or
                entry['monster']['type'] != wanted_type or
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
    parser.add_argument('--type', choices=('giant', 'fey', 'plant', 'ooze', 'celestial', 'construct', 'aberration', 'undead', 'fiend', 'dragon', 'elemental', 'humanoid', 'monstrosity', 'beast', 'npc'), default='giant')
    args = parser.parse_args()
    result = audit(args.evidence, args.type)
    if args.check:
        report = CATALOG / f'srd51-{args.type}-habitats.json'
        if result != json.loads(report.read_bytes()):
            raise SystemExit('The checked-in habitat index differs')
        print(f"Verified {len(result['entries'])} {args.type} habitat records")
    else:
        print(json.dumps(result, indent=2))

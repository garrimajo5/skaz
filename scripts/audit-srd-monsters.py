"""Read-only comparison of bundled monster statistics with the pinned SRD PDF.

Checks declared statistics, spells, attacks, dragon breaths/traits and dragon legendary/Change Shape fields; other effects remain manual.
Requires pypdf and the application's Node.js runtime.
"""
import argparse
import hashlib
import json
import re
import runpy
import subprocess
from collections import Counter
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name('audit-srd-spell-cards.py')))
normalize, ROOT, SHA256 = shared['normalize'], shared['ROOT'], shared['SHA256']
SIZES = 'Tiny|Small|Medium|Large|Huge|Gargantuan'
TYPES = 'aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead'


HUMANOID_HEADINGS = {
    'Elf, Drow': ('drow', 'Drow'),
    'Gnome, Deep (Svirfneblin)': ('deep-gnome', 'Deep Gnome (Svirfneblin)'),
}
HUMANOID_SOURCE_NAMES = {name: heading for heading, (_, name) in HUMANOID_HEADINGS.items()}
LYCANTHROPE_FORM_SPEEDS = {
    'Werebear': ' (40 ft., climb 30 ft. in bear or hybrid form)',
    'Wereboar': ' (40 ft. in boar form)',
    'Weretiger': ' (40 ft. in tiger form)',
    'Werewolf': ' (40 ft. in wolf form)',
}


def source_fields_equal(expected,declared):
    """JSON audit declarations preserve integer/boolean/null types recursively."""
    if type(expected) is not type(declared):return False
    if isinstance(expected,dict):
        return expected.keys()==declared.keys() and all(source_fields_equal(v,declared[k]) for k,v in expected.items())
    if isinstance(expected,list):
        return len(expected)==len(declared) and all(source_fields_equal(a,b) for a,b in zip(expected,declared))
    return expected==declared


def statblock_parts(text, name):
    # The pinned PDF encodes some hyphens as ASCII + soft hyphen + U+2010.
    clean = lambda value: re.sub(r'[-\u00ad\u2010\u2011]+', '-', normalize(value).replace('ft .','ft.'))
    text = clean(text)
    creature_type = TYPES + '|swarm of Tiny beasts'
    heading = re.search(re.escape(clean(HUMANOID_SOURCE_NAMES.get(name,name))) + r'\s+(' + SIZES + r')\s+(' + creature_type + r')\b', text)
    if not heading:
        raise ValueError('Missing creature heading: ' + name)
    body = text[heading.end():]
    # Never borrow a missing field from the next statblock.
    next_block = re.search(r'\b(?:' + SIZES + r')\s+(?:' + creature_type + r')\b', body)
    if next_block:
        body = body[:next_block.start()]
    return heading, body


def statistics(text, name):
    heading, body = statblock_parts(text, name)

    def field(pattern, label):
        found = re.search(pattern, body)
        if not found:
            raise ValueError('Missing ' + label + ' for ' + name)
        return found
    ac = int(field(r'Armor Class (\d+)', 'AC')[1])
    hp = int(field(r'Hit Points (\d+)', 'HP')[1])
    speed_text = field(r'Speed (.*?) STR DEX CON INT WIS CHA', 'speed')[1]
    # The card stores the human form's speed. Conditional speeds remain in its rules text.
    form_speed = LYCANTHROPE_FORM_SPEEDS.get(name)
    if form_speed:
        if not speed_text.endswith(form_speed):
            raise ValueError('Missing or changed form speed for ' + name)
        speed_text = speed_text[:-len(form_speed)]
    # Hover is retained in the authored trait text; the numeric schema stores speed only.
    speed_text = re.sub(r'\bfly (\d+) ft\. \(hover\)', r'fly \1 ft.', speed_text)
    speeds = {}
    for mode, number in re.findall(r'(?:(walk|climb|swim|fly|burrow) )?(\d+) ft\.', speed_text):
        speeds[mode or 'walk'] = int(number)
    if not speeds or re.sub(r'(?:(?:walk|climb|swim|fly|burrow) )?\d+ ft\.[, ]*', '', speed_text).strip():
        raise ValueError('Unsupported speed notation for ' + name)
    ability_text = field(r'STR DEX CON INT WIS CHA ((?:\d+ \([+−-]\d+\)\s*){6})', 'abilities')[1]
    scores = list(map(int, re.findall(r'(\d+) \(', ability_text)))
    cr = field(r'Challenge (\d+(?:/\d+)?) \(([\d,]+) XP\)', 'challenge/XP')
    return {'size': heading[1].lower(), 'type': 'beast' if heading[2] == 'swarm of Tiny beasts' else heading[2], 'armorClass': ac,
            'hitPoints': hp, 'speed': speeds,
            'abilities': dict(zip(['str','dex','con','int','wis','cha'], scores)),
            'challenge': cr[1], 'xp': int(cr[2].replace(',', ''))}



def insect_swarm_variant_statistics(pages,page,name):
    variant = re.fullmatch(r'Swarm of Insects \((Beetles|Centipedes|Spiders|Wasps)\)',name)
    if page != 391 or not variant:
        raise ValueError('Missing insect swarm variant locator: ' + name)
    text = normalize(pages[page])
    heading = re.search(r'Variant: Insect Swarms\b',text)
    if not heading:
        raise ValueError('Missing insect swarm variant section')
    label = variant[1]
    entry = re.search(r'\bSwarm of ' + label + r'\.\s*(.*?)(?=\bSwarm of (?:Beetles|Centipedes|Spiders|Wasps)\.|$)',text[heading.end():])
    if not entry:
        raise ValueError('Missing insect swarm variant: ' + label)
    result = statistics(pages[389]+pages[390],'Swarm of Insects')
    if label == 'Beetles':
        speed = re.search(r'burrowing speed of (\d+) feet',entry[1])
        if not speed:
            raise ValueError('Missing beetle burrowing speed')
        result['speed']['burrow'] = int(speed[1])
    elif label == 'Wasps':
        speed = re.search(r'walking speed of (\d+) feet, a flying speed of (\d+) feet, and no climbing speed',entry[1])
        if not speed:
            raise ValueError('Missing wasp speed replacement')
        result['speed'] = {'walk':int(speed[1]),'fly':int(speed[2])}
    return result


def diseased_rat_statistics(pages, page):
    text = normalize(pages[page])
    heading = re.search(r'\bVariant: Diseased Giant Rats\b', text)
    if not heading:
        raise ValueError('Missing Diseased Giant Rats variant section.')
    definition = re.search(
        r'A diseased giant rat has a challeng\s*e rating of (\d+/\d+) \(([\d,]+) XP\)'
        r' and the following action instead of its normal bite attack\. Bite\.',
        text[heading.end():],
    )
    if not definition:
        raise ValueError('Missing Diseased Giant Rat challenge or replacement bite.')
    result = statistics(pages[page], 'Giant Rat')
    result.update(challenge=definition[1], xp=int(definition[2].replace(',', '')))
    return result


def beast_variant_inventory(pages):
    sections = {}
    for page, source in pages.items():
        text = normalize(source)
        for match in re.finditer(r'\bVariant: (Diseased Giant Rats|Insect Swarms)\b', text):
            section = match[1]
            if section in sections:
                raise ValueError('Duplicate beast variant section: ' + section)
            sections[section] = (page, text[match.end():])
    if sections.keys() != {'Diseased Giant Rats', 'Insect Swarms'}:
        raise ValueError('Missing pinned beast variant section.')
    rat_page, _ = sections['Diseased Giant Rats']
    swarm_page, swarm_body = sections['Insect Swarms']
    variants = re.findall(r'\bSwarm of (Beetles|Centipedes|Spiders|Wasps)\.', swarm_body)
    if sorted(variants) != ['Beetles', 'Centipedes', 'Spiders', 'Wasps']:
        raise ValueError('Missing or duplicated pinned insect swarm variant.')
    entries = {
        (rat_page, 'Diseased Giant Rat'): ('diseased-giant-rat', diseased_rat_statistics(pages, rat_page))
    }
    for label in variants:
        name = f'Swarm of Insects ({label})'
        entries[swarm_page, name] = (
            'swarm-of-insects-' + label.lower(),
            insect_swarm_variant_statistics(pages, swarm_page, name),
        )
    return entries


def check_beast_variant_cards(variants, cards):
    for (page, name), (slug, _) in variants.items():
        matches = [card for card in cards if card['id'] == 'srd51:2014:monster:' + slug]
        if (len(matches) != 1 or matches[0]['name']['en'] != name
                or matches[0]['monster']['type'] != 'beast'
                or not matches[0]['source']['url'].endswith('#page=' + str(page))):
            raise ValueError('Missing or mismatched beast variant card: ' + name)


def spellcasting_levels(text,name):
    """Read a prepared spell list and slots; not spell effects or class progression."""
    text=normalize(text)
    heading=re.search(re.escape(normalize(name))+r'\s+(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',text)
    if not heading:raise ValueError('Missing caster heading: '+name)
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',body)
    if next_block:body=body[:next_block.start()]
    listing=re.search(r'following (?:wizard|cleric) spells prepared: (.*?)(?: Turn Resistance\.| Actions)',body)
    if not listing:raise ValueError('Missing prepared spells for '+name)
    pattern=r'Cantrips \(at will\):|([1-9])(?:st|nd|rd|th) level \((\d+) slots?\):'
    marks=list(re.finditer(pattern,listing[1]))
    if not marks or marks[0].start()!=0:raise ValueError('Unsupported prepared list for '+name)
    rows=[]
    for i,mark in enumerate(marks):
        level=int(mark[1]) if mark[1] else 0
        names=listing[1][mark.end():marks[i+1].start() if i+1<len(marks) else len(listing[1])].strip().split(',')
        names=[value.strip() for value in names]
        if not names or any(not value or not re.fullmatch(r"[a-z][a-z '’-]+",value) for value in names):raise ValueError('Unsupported spell name for '+name)
        spell_ids = ['srd51:2014:spell:' + value.replace("'", '').replace('’', '').replace(' ', '-')
            for value in names]
        rows.append({'level':level,'slots':int(mark[2]) if mark[2] else None,'spellIds':spell_ids})
    if len({row['level'] for row in rows})!=len(rows):raise ValueError('Duplicate spell level for '+name)
    return rows


def check_spellcasting_inventory(pages,manifest,cards,spells):
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong caster source')
    result={}
    for caster in manifest['spellcastingChecks']:
        found=[c for c in cards if c['id']==caster['monsterId']]
        row=next((r for r in manifest['entries'] if r['id']==caster['monsterId']),None)
        if len(found)!=1 or row is None or found[0]['name']['en']!=caster['nameEn']:raise ValueError('Missing prepared caster')
        text=' '.join(pages[n] for n in row['pages'])
        levels=spellcasting_levels(text,caster['nameEn'])
        if levels!=caster['levels']:raise ValueError('Source spell list/slots differ for '+caster['nameEn'])
        ids=[id for level in levels for id in level['spellIds']]
        if len(set(ids))!=len(ids):raise ValueError('Duplicate prepared spell')
        for id in ids:
            source_level=next(level['level'] for level in levels if id in level['spellIds'])
            spell=next((spell for spell in spells if spell['id']==id),None)
            if (spell is None or spell['spell']['level']!=source_level or id not in found[0]['links'] or
                not re.search(r'(?<![a-z])'+re.escape(normalize(spell['name']['en']).lower())+r'(?![a-z])',normalize(found[0]['text']).lower())):
                raise ValueError('Missing linked/text spell '+id+' for '+caster['nameEn'])
        result[caster['nameEn']]=len(ids)
    return result


def innate_spell_ref(title, restrictions):
    for suffix,target in restrictions.items():
        if title.endswith(suffix):
            return {'id':innate_spell_id(title.removesuffix(suffix)), 'target':target}
    return {'id':innate_spell_id(title), 'target':None}


def innate_spell_id(title):
    if not re.fullmatch(r'[a-z]+(?:[ /][a-z]+)*',title):
        raise ValueError('Unsupported innate spell name')
    return 'srd51:2014:spell:'+title.replace('/','-').replace(' ','-')


def innate_spellcasting(text,name):
    text=normalize(text).replace("Charism a", "Charisma")
    start=re.search(re.escape(HUMANOID_SOURCE_NAMES.get(name,name))+r'\s+(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',text)
    if not start:raise ValueError('Missing innate caster heading')
    body=text[start.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',body)
    if next_block:body=body[:next_block.start()]
    caster=re.search(r"spellcasting ability is (Charisma|Intelligence|Wisdom)(?: \(spell save DC (\d+)(?:, \+\d+ to hit with spell attacks)?\))?\..*?following spells, requiring (only verbal|no material) components[:.] (.*?)(?: Magic Resistance\.| Magic Weapons\.| Regeneration\.| Spider Climb\.| Sunlight Sensitivity\.| Actions)",body)
    if not caster:raise ValueError('Unsupported innate spellcasting block for '+name)
    marks=list(re.finditer(r'At will:|([1-9])/day( each)?:',caster[4]))
    if not marks or marks[0].start()!=0:raise ValueError('Unsupported innate frequency')
    groups=[]
    for i,mark in enumerate(marks):
        names=caster[4][mark.end():marks[i+1].start() if i+1<len(marks) else len(caster[4])].strip().split(',')
        if mark[1] and not mark[2] and len(names)!=1:
            raise ValueError('Single innate frequency lists more than one spell')
        spells=[innate_spell_ref(value.strip(), {
            ' (self only)':'self',
            ' (any humanoid form)':'any-humanoid-form',
        }) for value in names]
        groups.append({'usesPerDay':int(mark[1]) if mark[1] else None,'spells':spells})
    if len({g['usesPerDay'] for g in groups})!=len(groups):raise ValueError('Duplicate innate frequency')
    return {'ability':{'Charisma':'cha','Intelligence':'int','Wisdom':'wis'}[caster[1]],'saveDC':int(caster[2]) if caster[2] else None,'components':'verbal-only' if caster[3]=='only verbal' else 'no-material','groups':groups}


def innate_spell_attack_bonus(text,name):
    text=normalize(text).replace("Charism a", "Charisma")
    heading=re.search(re.escape(HUMANOID_SOURCE_NAMES.get(name,name))+r'\s+(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',text)
    if not heading:raise ValueError('Missing innate attack caster')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',body)
    if next_block:body=body[:next_block.start()]
    found=re.search(r'spellcasting ability is (?:Charisma|Intelligence|Wisdom) \(spell save DC \d+, \+(\d+) to hit with spell attacks\)',body)
    return int(found[1]) if found else None


def authored_innate_spellcasting(text):
    """Compare this project's explicit RU frequency lists with the source, not inferred class math."""
    text=normalize(text)
    header=re.search(r'Врождённая магия: (Харизма|Интеллект|Мудрость)(?:, Сл (\d+))?',text)
    listing=re.search(r'Без ограничений — (.*?)(?:\.|$)',text)
    if not header or not listing:raise ValueError('Missing authored innate casting list')
    components='verbal-only' if 'только вербальные компоненты' in text.lower() else 'no-material' if 'без материальных компонентов' in text.lower() else None
    listing='Без ограничений — '+listing[1]
    marks=list(re.finditer(r'Без ограничений —|([1-9]) раз(?:а|ов)? в день( каждое)? —',listing))
    groups=[]
    for i,mark in enumerate(marks):
        names=listing[mark.end():marks[i+1].start() if i+1<len(marks) else len(listing)].strip(' ;').split(', ')
        if mark[1] and not mark[2] and len(names)!=1:
            raise ValueError('Single authored innate frequency lists more than one spell')
        spells=[innate_spell_ref(title, {
            ' только на себя':'self',
            ' (любой облик гуманоида)':'any-humanoid-form',
        }) for title in names]
        groups.append({'usesPerDay':int(mark[1]) if mark[1] else None,'spells':spells})
    return {'ability':{'Харизма':'cha','Интеллект':'int','Мудрость':'wis'}[header[1]],'saveDC':int(header[2]) if header[2] else None,'components':components,'groups':groups}


def check_innate_spellcasting_inventory(pages,manifest,cards,spells):
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong innate source')
    result={}
    for declared in manifest['innateSpellcastingChecks']:
        card=next((c for c in cards if c['id']==declared['monsterId']),None)
        row=next((r for r in manifest['entries'] if r['id']==declared['monsterId']),None)
        if card is None or row is None:raise ValueError('Missing innate caster')
        expected=innate_spellcasting(' '.join(pages[n] for n in row['pages']),declared['nameEn'])
        if expected!={k:declared[k] for k in ['ability','saveDC','components','groups']}:raise ValueError('Innate source, frequency or self restriction differs')
        if authored_innate_spellcasting(card['text'])!=expected:raise ValueError('Authored innate DC/components/frequency/spells differ from source')
        if 'spellAttackBonus' in declared:
            source_bonus=innate_spell_attack_bonus(' '.join(pages[n] for n in row['pages']),declared['nameEn'])
            authored_bonus=re.search(r'атака заклинанием \+(\d+)',card['text'])
            if source_bonus is None or not authored_bonus or source_bonus!=declared['spellAttackBonus'] or int(authored_bonus[1])!=declared['spellAttackBonus']:raise ValueError('Innate spell attack bonus differs')
        checked=[]
        for group in expected['groups']:
            for ref in group['spells']:
                spell=next((s for s in spells if s['id']==ref['id']),None)
                if spell is None or ref['id'] not in card['links']:raise ValueError('Missing innate spell link')
                title=re.escape(normalize(spell['name']['en']).lower())
                if not re.search(r'(?<![a-z])'+title+r'(?![a-z])',normalize(card['text']).lower()):raise ValueError('Missing innate spell text')
                if ref['target']=='self' and not re.search(title+r' только на себя',normalize(card['text']).lower()):raise ValueError('Missing authored self restriction')
                checked.append(ref['id'])
        if len(set(checked))!=len(checked):raise ValueError('Duplicate innate spell')
        result[declared['nameEn']]=len(checked)
    return result


def npc_headings(pages):
    """Inventory the pinned appendix, independently of prepared catalog cards."""
    entries = []
    for page, text in sorted(pages.items()):
        for match in re.finditer(r'([A-Z][a-z]+(?: [A-Z][a-z]+)?) Medium humanoid', normalize(text)):
            name = match[1]
            entries.append({'id': 'srd51:2014:monster:' + name.lower().replace(' ', '-'),
                            'nameEn': name, 'page': page})
    return entries


def familiar_headings(text):
    match = re.search(r'animal form you choose: (.*?)\. Appearing', normalize(text))
    if not match:
        raise ValueError('Missing Find Familiar form list')
    names = match[1].replace(', or ', ', ').split(', ')
    aliases = {'frog (toad)': 'Frog', 'fish (quipper)': 'Quipper'}
    names = [aliases.get(name, name.title()) for name in names]
    if len(names) != 15 or len(set(names)) != 15:
        raise ValueError('Unexpected or duplicate familiar forms')
    return names


def ooze_headings(pages):
    """Inventory this source section independently of the authored card list."""
    rows = []
    for page, text in sorted(pages.items()):
        for match in re.finditer(r'([A-Z][a-z]+(?: [A-Z][a-z]+)?) (?:' + SIZES + r') ooze\b', normalize(text)):
            name = match[1]
            rows.append({'id': 'srd51:2014:monster:' + name.lower().replace(' ', '-'),
                         'nameEn': name, 'page': page})
    return rows


def check_ooze_coverage(pages, manifest, cards):
    rows = ooze_headings(pages)
    declared = [{'id': row['id'], 'nameEn': row['nameEn'], 'page': row['pages'][0]}
                for row in manifest['entries']]
    if (manifest['sourceSha256'] != SHA256 or not rows or
            manifest['expectedSubsetCount'] != len(rows) or declared != rows):
        raise ValueError('Ooze coverage differs from pinned section headings/pages.')
    for row in rows:
        found = [card for card in cards if card['id'] == row['id']]
        if (len(found) != 1 or found[0]['name']['en'] != row['nameEn'] or
                found[0]['monster']['type'] != 'ooze' or
                not found[0]['source']['url'].endswith('#page=' + str(row['page']))):
            raise ValueError('Missing, duplicate or mismatched ooze card: ' + row['nameEn'])
    return len(rows)


def animated_headings(pages):
    rows = []
    for page, text in sorted(pages.items()):
        text = normalize(text).replace('Animated Objects ', '').replace('Golems ', '')
        for match in re.finditer(r'([A-Z][a-z]+(?: (?:of )?[A-Z][a-z]+){0,2}) (?:' + SIZES + r') construct\b', text):
            name = match[1]
            rows.append({'id':'srd51:2014:monster:'+name.lower().replace(' ','-'),
                         'nameEn':name, 'page':page})
    return rows


def check_animated_coverage(pages, manifest, cards):
    rows = animated_headings(pages)
    declared = [{'id':row['id'],'nameEn':row['nameEn'],'page':row['pages'][0]} for row in manifest['entries']]
    if (manifest['sourceSha256'] != SHA256 or not rows or
            manifest['expectedSubsetCount'] != len(rows) or declared != rows):
        raise ValueError('Animated objects differ from source headings/pages')
    for row in rows:
        found = [card for card in cards if card['id'] == row['id']]
        if (len(found) != 1 or found[0]['name']['en'] != row['nameEn'] or
                found[0]['monster']['type'] != 'construct' or
                not found[0]['source']['url'].endswith('#page='+str(row['page']))):
            raise ValueError('Missing or mismatched animated object: '+row['nameEn'])
    return len(rows)


def fiend_headings(pages):
    rows=[]
    for page,text in sorted(pages.items()):
        text=normalize(text).replace('Demons ','').replace('Devils ','')
        for match in re.finditer(r'([A-Z][a-z]+(?:/[A-Z][a-z]+)?(?: [A-Z][a-z]+){0,2}) (?:'+SIZES+r') fiend\b',text):
            name=match[1]
            rows.append({'id':'srd51:2014:monster:'+name.lower().replace('/','-').replace(' ','-'),'nameEn':name,'page':page})
    return rows


def dragon_headings(pages):
    rows=[]
    for page,text in sorted(pages.items()):
        text=normalize(text)
        found=list(re.finditer(r'(?<![A-Za-z/’–-])([A-Z][a-z]+(?: [A-Z][a-z]+){0,3}) (?:'+SIZES+r') dragon\b',text))
        if len(found)!=len(re.findall(r'\b(?:'+SIZES+r') dragon\b',text)):
            raise ValueError('Unsupported dragon heading')
        for match in found:
            name=match[1]
            if name.startswith('Dragon Ancient '):name=name.removeprefix('Dragon ')
            rows.append({'id':'srd51:2014:monster:'+name.lower().replace(' ','-'),'nameEn':name,'page':page})
    return rows



def line_type_headings(pages, kind):
    creature_type = r'(?:beast|swarm of Tiny beasts)' if kind == 'beast' else re.escape(kind)
    heading_pattern = re.compile(r'^(?:' + SIZES + r') ' + creature_type + r'\b')
    rows = []
    for page,text in sorted(pages.items()):
        # The PDF uses carriage returns inside visible lines.
        lines = [re.sub(r'[-\u00ad\u2010\u2011]+','-',normalize(line)) for line in text.split('\n')]
        for name,heading in zip(lines,lines[1:]):
            if not heading_pattern.match(heading):
                continue
            alias = HUMANOID_HEADINGS.get(name) if kind=='humanoid' else None
            if alias is None:
                if not re.fullmatch(r"[A-Z][A-Za-z'-]*(?: (?:of |the )?[A-Z][A-Za-z'-]*)*",name):
                    raise ValueError(f'Unsupported {kind} heading on page {page}')
                slug = name.lower().replace("'",'').replace(' ','-')
            else:
                slug, name = alias
            rows.append({'id':'srd51:2014:monster:'+slug,'nameEn':name,'page':page})
    return rows


def type_headings(pages, kind):
    if kind in ('beast', 'monstrosity', 'humanoid'):return line_type_headings(pages, kind)
    if kind == 'dragon':return dragon_headings(pages)
    if kind == 'fiend':return fiend_headings(pages)
    if kind == 'construct':
        return animated_headings(pages)
    if kind not in ('fey', 'plant','celestial','giant','aberration','elemental'):
        raise ValueError('Unsupported source inventory type')
    rows = []
    for page, text in sorted(pages.items()):
        for match in re.finditer(r'([A-Z][a-z]+(?: [A-Z][a-z]+)?) (?:' + SIZES + r') ' + kind + r'\b', normalize(text)):
            # A section heading can immediately precede the first stat block.
            name = match[1].removeprefix('Fungi ').removeprefix('Angels ').removeprefix('Genies ')
            rows.append({'id': 'srd51:2014:monster:' + name.lower().replace(' ', '-'),
                         'nameEn': name, 'page': page})
    return rows


def undead_headings(pages):
    rows=[]
    for page,text in sorted(pages.items()):
        text=re.sub(r'[-\u00ad\u2010\u2011]+','-',normalize(text))
        for label in ('Ghouls ','Mummies ','Skeletons ','Vampires ','Zombies '):text=text.replace(label,'')
        for match in re.finditer(r"([A-Z][A-Za-z'-]+(?: [A-Z][a-z]+){0,2}) (?:"+SIZES+r') undead\b',text):
            name=match[1].replace("'",'’')
            rows.append({'id':'srd51:2014:monster:'+name.lower().replace('’','').replace(' ','-'),'nameEn':name,'page':page})
    return rows


def check_undead_inventory(pages,manifest,cards):
    rows=undead_headings(pages)
    if (manifest['sourceSha256']!=SHA256 or manifest['ruleset']!='5e-2014' or
        manifest['sourcePageRange']!=[254,394] or manifest['expectedCount']!=len(rows) or not rows or manifest['entries']!=rows):
        raise ValueError('Undead inventory differs from source headings/pages')
    prepared=0
    for row in rows:
        found=[card for card in cards if card['id']==row['id']]
        if not found:continue  # Missing source cards are explicitly shown in the public inventory.
        if (len(found)!=1 or found[0]['name']['en']!=row['nameEn'] or found[0]['monster']['type']!='undead' or
            not found[0]['source']['url'].endswith('#page='+str(row['page']))):
            raise ValueError('Duplicate or mismatched prepared undead: '+row['nameEn'])
        prepared+=1
    return {'expected':len(rows),'prepared':prepared}


def check_type_inventory(pages, manifest, cards, expected_types=('fey', 'plant'), allow_missing=False):
    if (manifest['sourceSha256'] != SHA256 or manifest['ruleset'] != '5e-2014' or
            manifest['sourcePageRange'] != [254, 394] or
            [section['monsterType'] for section in manifest['sections']] != list(expected_types)):
        raise ValueError('Wrong typed source inventory')
    result = {}
    for section in manifest['sections']:
        kind = section['monsterType']
        rows = type_headings(pages, kind)
        if not rows or section['expectedCount'] != len(rows) or section['entries'] != rows:
            raise ValueError('Typed headings/pages differ from source: ' + kind)
        prepared=0
        for row in rows:
            found = [card for card in cards if card['id'] == row['id']]
            if not found and allow_missing:continue
            if (len(found) != 1 or found[0]['name']['en'] != row['nameEn'] or
                    found[0]['monster']['type'] != kind or
                    not found[0]['source']['url'].endswith('#page=' + str(row['page']))):
                raise ValueError('Missing or mismatched typed card: ' + row['nameEn'])
            prepared+=1
        result[kind] = {'expected':len(rows),'prepared':prepared} if allow_missing else len(rows)
    return result


def check_catalog_membership(base_ids, appendix_ids, variant_ids, cards):
    """Each expected SRD identifier belongs to one source group and one bundled card."""
    expected = Counter([*base_ids, *appendix_ids, *variant_ids])
    duplicate_sources = sorted(identifier for identifier, count in expected.items() if count > 1)
    if duplicate_sources:
        raise ValueError('Duplicate SRD source IDs: ' + ', '.join(duplicate_sources))
    actual = Counter(card['id'] for card in cards)
    missing = sorted(expected.keys() - actual.keys())
    extra = sorted(actual.keys() - expected.keys())
    duplicates = sorted(identifier for identifier, count in actual.items() if count > 1)
    if missing or extra or duplicates:
        differences = ((label, values) for label, values in
                       [('missing', missing), ('extra', extra), ('duplicated', duplicates)] if values)
        raise ValueError('SRD bundle membership differs: ' +
                         '; '.join(label + '=' + ', '.join(values) for label, values in differences))
    return {'base': len(base_ids), 'appendix': len(appendix_ids), 'variants': len(variant_ids)}


def normalize_attack_text(text):
    text=normalize(text)
    # Observed text-run splits only. In particular, never merge arbitrary digits.
    for split,word in [('ft .','ft.'),('dam age','damage'),('da mage','damage'),('d amage','damage'),('pi ercing','piercing'),('A ttack','Attack'),('reach 2 0 ft.','reach 20 ft.')]:
        text=text.replace(split,word)
    return text


def melee_weapon_attack(text,creature,name):
    text=normalize_attack_text(text)
    heading=re.search(re.escape(creature)+r'\s+(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',text)
    if not heading:raise ValueError('Missing melee creature')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b[^.]*? Armor Class \d+',body)
    if next_block:body=body[:next_block.start()]
    pattern=(r'(?<![a-zA-Z])'+re.escape(name)+r'\. Melee Weapon Attack: \+(\d+) to hit, reach (\d+) ft\., '
             r'one (?:target|creature)\. Hit: (\d+) \((\d+d\d+(?: [+-] \d+)?)\) ([a-z]+) damage')
    found=list(re.finditer(pattern,body))
    if len(found)!=1:raise ValueError('Missing, duplicate or unsupported melee attack: '+creature+'/'+name)
    match=found[0]
    return {'nameEn':name,'attackBonus':int(match[1]),'reach':int(match[2]),'averageDamage':int(match[3]),'damageDice':match[4],'damageType':match[5]}


def melee_additional_damage(text,creature,name):
    text=normalize_attack_text(text)
    heading=re.search(re.escape(creature)+r'\s+(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',text)
    if not heading:raise ValueError('Missing additional-damage creature')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b[^.]*? Armor Class \d+',body)
    if next_block:body=body[:next_block.start()]
    pattern=(r'(?<![a-zA-Z])'+re.escape(name)+r'\. Melee Weapon Attack: \+\d+ to hit, reach \d+ ft\., one (?:target|creature)\. '
             r'Hit: \d+ \(\d+d\d+(?: [+-] \d+)?\) [a-z]+ damage([^.]*?)\.')
    hits=list(re.finditer(pattern,body))
    if len(hits)!=1:raise ValueError('Missing or duplicate additional-damage attack')
    tail=hits[0][1]
    damage_pattern=r' plus (\d+) \((\d+d\d+(?: [+-] \d+)?)\) ([a-z]+) damage'
    found=re.match('(?:'+damage_pattern+')+',tail)
    if not found:raise ValueError('Unsupported additional-damage notation: '+creature+'/'+name)
    suffix=tail[found.end():]
    if suffix and not re.fullmatch(r', and the target must (?:succeed on|make) a DC \d+ (?:Strength|Constitution) saving throw.*',suffix):
        raise ValueError('Unsupported trailing damage clause: '+creature+'/'+name)
    return [{'averageDamage':int(a),'damageDice':dice,'damageType':kind} for a,dice,kind in re.findall(damage_pattern,found[0])]


def check_melee_weapon_inventory(pages,manifest,cards):
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong melee source')
    count=0
    for declared in manifest.get('weaponAttackChecks',[]):
        row=next((r for r in manifest['entries'] if r['id']==declared['monsterId']),None)
        card=next((c for c in cards if c['id']==declared['monsterId']),None)
        if row is None or card is None or row['nameEn']!=declared['nameEn']:raise ValueError('Missing melee creature manifest')
        attacks=declared['attacks']
        if not attacks or len({a['nameEn'] for a in attacks})!=len(attacks):raise ValueError('Duplicate melee declaration')
        for attack in attacks:
            source=melee_weapon_attack(' '.join(pages[n] for n in row['pages']),declared['nameEn'],attack['nameEn'])
            if not source_fields_equal(source,{k:v for k,v in attack.items() if k not in ('additionalDamage','nameRu')}):raise ValueError('Melee source statistics differ')
            if 'nameRu' in attack:
                label=attack['nameRu']
                if not isinstance(label,str) or not re.fullmatch(r'[А-ЯЁ][А-Яа-яЁё -]{0,80}',label):raise ValueError('Invalid authored melee action label')
                damage_type={'piercing':'колющего','slashing':'рубящего','bludgeoning':'дробящего'}.get(source['damageType'])
                if damage_type is None:raise ValueError('Unsupported authored melee primary damage type')
                action=(label+': рукопашная атака оружием +'+str(source['attackBonus'])+', досягаемость '+str(source['reach'])+
                        ' футов, одна цель; '+str(source['averageDamage'])+' ('+source['damageDice']+') '+damage_type+' урона')
                if action not in normalize(card['text']):raise ValueError('Authored melee hit, reach or primary damage differs')
            if 'additionalDamage' in attack:
                additional=melee_additional_damage(' '.join(pages[n] for n in row['pages']),declared['nameEn'],attack['nameEn'])
                if not source_fields_equal(additional,attack['additionalDamage']):raise ValueError('Additional melee damage differs')
                for damage in additional:
                    ru_type={'acid':'кислотного','lightning':'электрического','poison':'урона ядом','fire':'огненного','cold':'холодного'}.get(damage['damageType'])
                    fragment=str(damage['averageDamage'])+' ('+damage['damageDice']+') '+str(ru_type)
                    if ru_type is None or fragment not in normalize(card['text']):raise ValueError('Authored additional melee damage differs')
            if str(source['averageDamage'])+' ('+source['damageDice']+')' not in normalize(card['text']):raise ValueError('Melee damage missing in authored text')
            count+=1
    return count


def dragon_breath(text,creature,name):
    text=re.sub(r'[-\u00ad\u2010\u2011]+','-',normalize(text))
    text=re.sub(r'(?<=\d)\s*-\s*foot\b','-foot',text)
    text=text.replace('minute .','minute.')
    for split,word in [('dama ge','damage'),('sa ve','save'),('fir e','fire'),('fail ed','failed'),('exhale s','exhales'),('exha les','exhales'),('t aking','taking'),('Rech arge','Recharge'),('crea ture','creature'),('min ute','minute'),('tur n','turn'),('th e','the'),('thr ow','throw'),('minute','minute')]:
        text=re.sub(r'\b'+split+r'\b',word,text)
    heading=re.search(re.escape(creature)+r'\s+(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',text)
    if not heading:raise ValueError('Missing breath creature')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b[^.]*? Armor Class \d+',body)
    if next_block:body=body[:next_block.start()]
    # Metallic dragons declare recharge once for a choice of two breaths.
    # Only inherit it from the explicit parent in this same statblock.
    named=list(re.finditer(r'(?<![a-zA-Z])'+re.escape(name)+r'\. The dragon exhales ',body))
    if named:
        parents=list(re.finditer(r'Breath Weapons \(Recharge ([1-6])\s*[–-]\s*([1-6])\)\. The dragon uses one of the following breath weapons[.:]\s*',body))
        if len(named)!=1 or len(parents)!=1 or parents[0].end()>named[0].start():
            raise ValueError('Missing, duplicate or misplaced shared breath recharge')
        parent=parents[0];action=named[0]
        if re.search(r'\(Recharge ',body[parent.end():action.start()]):
            raise ValueError('Ambiguous shared breath recharge')
        body=body[:action.start()]+name+' (Recharge '+parent[1]+'–'+parent[2]+'). The dragon exhales '+body[action.end():]
    pattern=(re.escape(name)+r' \(Recharge ([1-6])\s*[–-]\s*([1-6])\)\. The (?:dragon turtle|dragon) exhales [^.]*? in an? '
             r'(\d+)\s*-foot (line|cone)(?: that is (\d+) feet wide)?\. Each creature in that (?:line|area) must make a DC (\d+) '
             r'(Dexterity|Constitution) saving throw, taking (\d+) \((\d+d\d+(?: [+-] \d+)?)\) ([a-z]+) damage on a failed save, '
             r'or half as much damage on a successful one\.')
    found=list(re.finditer(pattern,body))
    if len(found)!=1:raise ValueError('Missing, duplicate or unsupported breath weapon: '+creature+'/'+name)
    match=found[0]
    if (match[4]=='line')!=(match[5] is not None):raise ValueError('Unsupported breath geometry')
    return {'nameEn':name,'recharge':[int(match[1]),int(match[2])],'shape':match[4],'length':int(match[3]),'width':int(match[5]) if match[5] else None,
            'saveAbility':{'Dexterity':'dex','Constitution':'con'}[match[7]],'saveDC':int(match[6]),'averageDamage':int(match[8]),'damageDice':match[9],'damageType':match[10]}


def normalize_dragon_prose(text):
    text=normalize(text)
    # Whitespace between PDF text runs is not a rules change. Numeric tokens and
    # whole clauses are never repaired or inferred.
    words=['alignment','any','for','repeat','turns','it','legendary','Legendary','Actions','choosing','turn','and','dragon','makes','form','its','proficiencies','minute','the','throw','creature','frightened','successful','immune','Presence','Frightful','itself','saving','effect','resistance','Resistance']
    for word in words:
        text=re.sub(r'\b'+r'\s*'.join(word)+r'\b',word,text)
    return re.sub(r'\s+([.,])',r'\1',text)


def adult_dragon_legendary(text,creature):
    text=normalize_dragon_prose(text)
    heading=re.search(re.escape(creature)+r'\s+(?:Huge|Gargantuan) dragon\b',text)
    if not heading:raise ValueError('Missing adult dragon heading')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b[^.]*? Armor Class \d+',body)
    if next_block:body=body[:next_block.start()]
    resistance=re.findall(r'Legendary Resistance \((\d+)/Day\)\. If the dragon fails a saving throw, it can choose to succeed instead\.',body)
    fear=re.findall(r"Frightful Presence\. Each creature of the dragon's choice that is within (\d+) feet of the dragon and aware of it must succeed on a DC (\d+) Wisdom saving throw or become frightened for (\d+) minute\. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success\. If a creature's saving throw is successful or the effect ends for it, the creature is immune to the dragon's Frightful Presence for the next (\d+) hours\.",body)
    actions=re.findall(r"Legendary Actions The dragon can take (\d+) legendary actions, choosing from the options below\. Only one legendary action option can be used at a time and only at the end of another creature's turn\. The dragon regains spent legendary actions at the start of its turn\. Detect\. The dragon makes a Wisdom \(Perception\) check\. Tail Attack\. The dragon makes a tail attack\. Wing Attack \(Costs (\d+) Actions\)\. The dragon beats its wings\. Each creature within (\d+) feet of the dragon must succeed on a DC (\d+) Dexterity saving throw or take (\d+) \((\d+d\d+ [+-] \d+)\) bludgeoning damage and be knocked prone\. The dragon can then fly up to half its flying speed\.",body)
    if len(resistance)!=1 or len(fear)!=1 or len(actions)!=1:raise ValueError('Incomplete or ambiguous adult legendary rules')
    f,a=fear[0],actions[0]
    return {'resistancePerDay':int(resistance[0]),'fearRange':int(f[0]),'fearSaveDC':int(f[1]),'fearMinutes':int(f[2]),'fearImmunityHours':int(f[3]),
            'legendaryActions':int(a[0]),'wingCost':int(a[1]),'wingRadius':int(a[2]),'wingSaveDC':int(a[3]),'wingAverageDamage':int(a[4]),'wingDamageDice':a[5]}


def check_adult_legendary_inventory(pages,manifest,cards):
    if 'legendaryChecks' in manifest and {r['monsterId'] for r in manifest['legendaryChecks']}!={r['id'] for r in manifest['entries']}:
        raise ValueError('Incomplete declared legendaryChecks coverage')
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong adult legendary source')
    seen=set()
    for row in manifest.get('legendaryChecks',[]):
        if row['monsterId'] in seen:raise ValueError('Duplicate adult legendary declaration')
        seen.add(row['monsterId'])
        source_row=next((r for r in manifest['entries'] if r['id']==row['monsterId']),None)
        card=next((c for c in cards if c['id']==row['monsterId']),None)
        if source_row is None or card is None or source_row['nameEn']!=row['nameEn']:raise ValueError('Missing adult legendary card')
        expected=adult_dragon_legendary(' '.join(pages[n] for n in source_row['pages']),row['nameEn'])
        if not source_fields_equal(expected,row['legendary']):raise ValueError('Adult legendary source fields differ')
        e=expected;ru=normalize(card['text'])
        fragments=['Легендарное сопротивление ('+str(e['resistancePerDay'])+'/день): провалив спасбросок, может вместо этого выбрать успех.',
                   'выбранные драконом существа в пределах '+str(e['fearRange'])+' футов, осознающие его присутствие',
                   'спасбросок Мудрости Сл '+str(e['fearSaveDC'])+'; при провале испуганы на '+str(e['fearMinutes'])+' минуту',
                   'В конце каждого своего хода повторяют спасбросок, прекращая эффект при успехе',
                   'После успешного спасброска или прекращения эффекта',
                   'иммунитет к устрашающему присутствию этого дракона на '+str(e['fearImmunityHours'])+' часа',
                   'Легендарные действия: '+str(e['legendaryActions'])+'; за один раз только один вариант и только в конце хода другого существа.',
                   'Потраченные действия восстанавливаются в начале своего хода.',
                   'Обнаружение: проверка Мудрости (Восприятие). Атака хвостом: одна атака хвостом.',
                   'Атака крыльями стоит '+str(e['wingCost'])+' действия: каждое существо в пределах '+str(e['wingRadius'])+' футов совершает спасбросок Ловкости Сл '+str(e['wingSaveDC'])+'; при провале '+str(e['wingAverageDamage'])+' ('+e['wingDamageDice']+') дробящего урона и сбивается с ног.',
                   'После этого дракон может пролететь до половины своей скорости полёта.']
        if any(v not in ru for v in fragments):raise ValueError('Authored adult legendary rules differ')
    return len(seen)


def dragon_change_shape(text,creature):
    text=normalize_dragon_prose(text)
    heading=re.search(re.escape(creature)+r'\s+(?:Huge|Gargantuan) dragon\b',text)
    if not heading:raise ValueError('Missing shapechanging dragon heading')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b[^.]*? Armor Class \d+',body)
    if next_block:body=body[:next_block.start()]
    actions=list(re.finditer(r'Change Shape\.',body))
    if not actions:return False
    pattern=(r"Change Shape\. The dragon magically polymorphs into a humanoid or beast that has a challenge rating no higher than its own, or back into its true form\. "
             r"It reverts to its true form if it dies\. Any equipment it is wearing or carrying is absorbed or borne by the new form \(the dragon's choice\)\. "
             r"In a new form, the dragon retains its alignment, hit points, Hit Dice, ability to speak, proficiencies, Legendary Resistance, lair actions, and Intelligence, Wisdom, and Charisma scores, as well as this action\. "
             r"Its statistics and capabilities are otherwise replaced by those of the new form, except any class features or legendary actions of that form\.")
    if len(actions)!=1 or not re.match(pattern,body[actions[0].start():]):raise ValueError('Incomplete or ambiguous dragon Change Shape')
    return True


def check_change_shape_inventory(pages,manifest,cards):
    key='changeShapeChecks'
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong Change Shape source')
    if key in manifest and {r['monsterId'] for r in manifest[key]}!={r['id'] for r in manifest['entries']}:raise ValueError('Incomplete declared Change Shape coverage')
    seen=set()
    for row in manifest.get(key,[]):
        if row['monsterId'] in seen:raise ValueError('Duplicate Change Shape declaration')
        seen.add(row['monsterId'])
        source_row=next((r for r in manifest['entries'] if r['id']==row['monsterId']),None)
        card=next((c for c in cards if c['id']==row['monsterId']),None)
        if source_row is None or card is None or source_row['nameEn']!=row['nameEn']:raise ValueError('Missing Change Shape card')
        available=dragon_change_shape(' '.join(pages[n] for n in source_row['pages']),row['nameEn'])
        if type(row['available']) is not bool or available!=row['available']:raise ValueError('Change Shape availability differs')
        ru=normalize(card['text'])
        if available:
            fragments=['Смена формы: магически превращается в гуманоида или зверя с показателем опасности не выше собственного либо возвращается в истинную форму.',
                       'При смерти возвращается в истинную форму.',
                       'Снаряжение поглощается новой формой или остаётся на ней по выбору дракона.',
                       'Сохраняет мировоззрение, хиты, Кости Хитов, способность говорить, владения, легендарное сопротивление, действия логова, значения Интеллекта, Мудрости и Харизмы, а также это действие.',
                       'Остальные характеристики и возможности заменяются характеристиками и возможностями новой формы.',
                       'Классовые особенности и легендарные действия новой формы не приобретаются.']
            if any(v not in ru for v in fragments):raise ValueError('Authored Change Shape rules differ')
        elif 'Смена формы:' in ru:raise ValueError('Invented Change Shape action')
    return len(seen)


def metallic_traits(text,creature):
    """Selected saves, skills and defenses declared by the ten metallic age blocks."""
    text=normalize(text).replace("C ha", "Cha").replace("dark vision", "darkvision").replace("darkv ision", "darkvision")
    heading=re.search(re.escape(creature)+r'\s+(?:'+SIZES+r')\s+dragon\b',text)
    if not heading:raise ValueError('Missing metallic trait creature')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b[^.]*? Armor Class \d+',body)
    if next_block:body=body[:next_block.start()]
    body=body.split(' Actions ',1)[0]
    fields=re.search(r'Saving Throws (.*?) Skills (.*?) Damage Immunities (.*?) Senses blindsight (\d+) ft\., darkvision (\d+) ft\., passive Perception (\d+) Languages (.*?) Challenge ',body)
    if not fields:raise ValueError('Missing or unsupported metallic trait fields')
    def bonuses(value,allowed):
        result={}
        for token in value.split(', '):
            pair=re.fullmatch(r'([A-Za-z]+) ([+-]\d+)',token)
            if not pair or pair[1] not in allowed or allowed[pair[1]] in result:raise ValueError('Unsupported or duplicate trait bonus')
            result[allowed[pair[1]]]=int(pair[2])
        return result
    saves=bonuses(fields[1],{'Dex':'dex','Con':'con','Wis':'wis','Cha':'cha'})
    skills=bonuses(fields[2],{'Perception':'perception','Persuasion':'persuasion','Stealth':'stealth','Insight':'insight','Deception':'deception','Arcana':'arcana','History':'history'})
    immunities=fields[3].split(', ');languages=fields[7].split(', ')
    if len(immunities)!=1 or immunities[0] not in ('acid','fire','lightning','cold') or languages not in (['Common','Draconic'],['Draconic']):
        raise ValueError('Unsupported metallic immunity or language')
    return {'savingThrows':saves,'skills':skills,'damageImmunities':immunities,
            'senses':{'blindsight':int(fields[4]),'darkvision':int(fields[5]),'passivePerception':int(fields[6])},
            'languages':languages,'amphibious':'Amphibious. The dragon can breathe air and water.' in body}


def check_metallic_trait_inventory(pages,manifest,cards):
    if 'traitChecks' in manifest and {r['monsterId'] for r in manifest['traitChecks']}!={r['id'] for r in manifest['entries']}:
        raise ValueError('Incomplete declared traitChecks coverage')
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong metallic trait source')
    seen=set()
    for row in manifest.get('traitChecks',[]):
        if row['monsterId'] in seen:raise ValueError('Duplicate metallic trait declaration')
        seen.add(row['monsterId'])
        source_row=next((r for r in manifest['entries'] if r['id']==row['monsterId']),None)
        card=next((c for c in cards if c['id']==row['monsterId']),None)
        if source_row is None or card is None or source_row['nameEn']!=row['nameEn']:raise ValueError('Missing metallic trait card')
        expected=metallic_traits(' '.join(pages[n] for n in source_row['pages']),row['nameEn'])
        if not source_fields_equal(expected,row['traits']):raise ValueError('Metallic trait source fields differ')
        ru=normalize(card['text'])
        saves={'dex':'Ловкости','con':'Телосложения','wis':'Мудрости','cha':'Харизмы'}
        skills={'perception':'Восприятие','persuasion':'Убеждение','stealth':'Скрытность','insight':'Проницательность','deception':'Обман','arcana':'Магия','history':'История'}
        bonus=lambda n:('+' if n>=0 else '')+str(n)
        fragments=['Спасброски '+', '.join(saves[k]+' '+bonus(v) for k,v in expected['savingThrows'].items())+'.',
                   'Навыки: '+', '.join(skills[k]+' '+bonus(v) for k,v in expected['skills'].items())+'.',
                   'Иммунитет к '+{'acid':'кислотному','fire':'огненному','lightning':'электрическому','cold':'холодному'}[expected['damageImmunities'][0]]+' урону.',
                   'Слепое зрение '+str(expected['senses']['blindsight'])+' футов, тёмное зрение '+str(expected['senses']['darkvision'])+' футов, пассивное Восприятие '+str(expected['senses']['passivePerception'])+'.',
                   'Языки: '+('Общий, Драконий' if 'Common' in expected['languages'] else 'Драконий')+'.']
        if any(v not in ru for v in fragments):raise ValueError('Authored metallic trait fields differ')
        if expected['amphibious']!=('Амфибия: дышит воздухом и водой.' in ru):raise ValueError('Authored amphibious trait differs')
    return len(seen)


def dragon_secondary_breath(text,creature,name):
    """Parse the five explicit SRD metallic control breaths, not spell effects."""
    text=re.sub(r'[-\u00ad\u2010\u2011]+','-',normalize(text))
    text=re.sub(r'(?<=\d)\s*-\s*foot\b','-foot',text)
    text=text.replace('minute .','minute.')
    for split,word in [('dama ge','damage'),('sa ve','save'),('fir e','fire'),('fail ed','failed'),('exhale s','exhales'),('exha les','exhales'),('t aking','taking'),('Rech arge','Recharge'),('crea ture','creature'),('min ute','minute'),('tur n','turn'),('th e','the'),('thr ow','throw'),('minute','minute')]:
        text=re.sub(r'\b'+split+r'\b',word,text)
    heading=re.search(re.escape(creature)+r'\s+(?:'+SIZES+r')\s+(?:'+TYPES+r')\b',text)
    if not heading:raise ValueError('Missing secondary breath creature')
    body=text[heading.end():]
    next_block=re.search(r'\b(?:'+SIZES+r')\s+(?:'+TYPES+r')\b[^.]*? Armor Class \d+',body)
    if next_block:body=body[:next_block.start()]
    parents=list(re.finditer(r'Breath Weapons \(Recharge ([1-6])\s*[–-]\s*([1-6])\)\. The dragon uses one of the following breath weapons[.:]\s*',body))
    actions=list(re.finditer(r'(?<![a-zA-Z])'+re.escape(name)+r'\. The dragon exhales ',body))
    if len(parents)!=1 or len(actions)!=1 or parents[0].end()>actions[0].start():
        raise ValueError('Missing or ambiguous secondary breath parent/action')
    parent,action=parents[0],actions[0]
    if re.search(r'\(Recharge ',body[parent.end():action.start()]):raise ValueError('Ambiguous secondary breath recharge')
    cases={
        'Sleep Breath':('sleep',r'sleep gas in a (\d+)-foot cone\. Each creature in that area must succeed on a DC (\d+) Constitution saving throw or fall unconscious for (\d+) minutes?\. This effect ends for a creature if the creature takes damage or someone uses an action to wake it\.'),
        'Repulsion Breath':('push',r'repulsion energy in a (\d+)-foot cone\. Each creature in that area must succeed on a DC (\d+) Strength saving throw\. On a failed save, the creature is pushed (\d+) feet away from the dragon\.'),
        'Slowing Breath':('slow',r'gas in a (\d+)-foot cone\. Each creature in that area must succeed on a DC (\d+) Constitution saving throw\. On a failed save, the creature can\'t use reactions, its speed is halved, and it can\'t make more than one attack on its turn\. In addition, the creature can use either an action or a bonus action on its turn, but not both\. These effects last for (\d+) minute\. The creature can repeat the saving throw at the end of each of its turns, ending the effect on itself with a successful save\.'),
        'Weakening Breath':('weaken',r'gas in a (\d+)-foot cone\. Each creature in that area must succeed on a DC (\d+) Strength saving throw or have disadvantage on Strength-based attack rolls, Strength checks, and Strength saving throws for (\d+) minute\. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success\.'),
        'Paralyzing Breath':('paralyze',r'paralyzing gas in a (\d+)-foot cone\. Each creature in that area must succeed on a DC (\d+) Constitution saving throw or be paralyzed for (\d+) minute\. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success\.')
    }
    if name not in cases:raise ValueError('Unsupported secondary breath')
    effect,pattern=cases[name];match=re.match(pattern,body[action.end():])
    if not match:raise ValueError('Unsupported or incomplete secondary breath effect')
    return {'nameEn':name,'recharge':[int(parent[1]),int(parent[2])],'shape':'cone','length':int(match[1]),
            'saveAbility':'str' if effect in ('push','weaken') else 'con','saveDC':int(match[2]),'effect':effect,
            'durationMinutes':None if effect=='push' else int(match[3]),'pushFeet':int(match[3]) if effect=='push' else None,
            'repeatAtEndOfTurn':effect in ('slow','weaken','paralyze'),'wakeOnDamage':effect=='sleep','wakeWithAction':effect=='sleep'}


def check_secondary_breath_inventory(pages,manifest,cards):
    if 'secondaryBreathChecks' in manifest and {r['monsterId'] for r in manifest['secondaryBreathChecks']}!={r['id'] for r in manifest['entries']}:
        raise ValueError('Incomplete declared secondaryBreathChecks coverage')
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong secondary breath source')
    seen=set()
    for row in manifest.get('secondaryBreathChecks',[]):
        key=(row['monsterId'],row['breath']['nameEn'])
        if key in seen:raise ValueError('Duplicate secondary breath declaration')
        seen.add(key)
        source_row=next((r for r in manifest['entries'] if r['id']==row['monsterId']),None)
        card=next((c for c in cards if c['id']==row['monsterId']),None)
        if source_row is None or card is None or source_row['nameEn']!=row['nameEn']:raise ValueError('Missing secondary breath card')
        expected=dragon_secondary_breath(' '.join(pages[n] for n in source_row['pages']),row['nameEn'],row['breath']['nameEn'])
        if not source_fields_equal(expected,row['breath']):raise ValueError('Secondary breath source fields differ')
        ru=normalize(card['text']);effect=expected['effect']
        labels={'sleep':'Усыпляющее','push':'Отталкивающее','slow':'Замедляющее','weaken':'Ослабляющее','paralyze':'Парализующее'}
        # Bind save/area to this breath, not another action elsewhere in the card.
        start=labels[effect]+' дыхание: конус '+str(expected['length'])+' футов, '+('Сила' if expected['saveAbility']=='str' else 'Телосложение')+' Сл '+str(expected['saveDC'])+'; '
        if start not in ru:raise ValueError('Authored secondary breath area or save differs')
        section=ru.split(start,1)[1].split('Легендарные действия',1)[0]
        if expected['durationMinutes'] is not None:
            duration='на '+str(expected['durationMinutes'])+(' минут' if expected['durationMinutes']!=1 else ' минуту')
            if duration not in section:raise ValueError('Authored secondary breath duration differs')
        fragments={
            'sleep':['бессознательность','от урона','кто-то действием разбудит'],
            'push':['на '+str(expected['pushFeet'])+' футов от дракона'],
            'slow':['не может использовать реакции','скорость уменьшается вдвое','больше одной атаки в свой ход','либо действие, либо бонусное действие, но не оба'],
            'weaken':['помеха на броски атак, использующих Силу, проверки Силы и спасброски Силы'],
            'paralyze':['паралич']
        }[effect]
        if expected['repeatAtEndOfTurn']:fragments+=['В конце каждого своего хода','прекращая эффект при успехе']
        if any(v not in section for v in fragments):raise ValueError('Authored secondary breath effect differs')
    return len(seen)


def check_dragon_breath_inventory(pages,manifest,cards):
    if manifest['sourceSha256']!=SHA256:raise ValueError('Wrong breath source')
    count=0;seen=set()
    for row in manifest.get('breathChecks',[]):
        key=(row['monsterId'],row['breath']['nameEn'])
        if key in seen:raise ValueError('Duplicate breath declaration')
        seen.add(key)
        source_row=next((r for r in manifest['entries'] if r['id']==row['monsterId']),None)
        card=next((c for c in cards if c['id']==row['monsterId']),None)
        if source_row is None or card is None or source_row['nameEn']!=row['nameEn']:raise ValueError('Missing breath card')
        text=' '.join(pages[n] for n in source_row['pages']);declared=row['breath']
        expected=dragon_breath(text,row['nameEn'],declared['nameEn'])
        if not source_fields_equal(expected,{k:v for k,v in declared.items() if k!='underwaterResistance'}):raise ValueError('Breath geometry, save or damage differs')
        ru=normalize(card['text']);geometry=('линия '+str(expected['length'])+' футов шириной '+str(expected['width'])+' футов') if expected['shape']=='line' else ('конус '+str(expected['length'])+' футов')
        damage_type={'acid':'кислотного','lightning':'электрического','poison':'урона ядом','fire':'огненного','cold':'холодного'}.get(expected['damageType'])
        if damage_type is None:raise ValueError('Unsupported authored breath damage type')
        fragments=[geometry,{'dex':'Ловкость','con':'Телосложение'}[expected['saveAbility']]+' Сл '+str(expected['saveDC']),str(expected['averageDamage'])+' ('+expected['damageDice']+') '+damage_type,'перезарядка '+str(expected['recharge'][0])+'–'+str(expected['recharge'][1]),'половина при успехе']
        if any(fragment not in ru for fragment in fragments):raise ValueError('Authored breath geometry, save, recharge or damage differs')
        if 'underwaterResistance' in declared:
            if declared['underwaterResistance'] is not False or "Being underwater doesn't grant resistance against this damage." not in normalize(text) or 'Нахождение под водой не даёт сопротивления этому урону' not in ru:
                raise ValueError('Underwater breath exception differs')
        count+=1
    return count


def check_selected_monster_manifest(pages,manifest,cards):
    """Audit a bounded source pack without treating its size as full type coverage."""
    rows=manifest['entries']
    if (manifest['schemaVersion']!=1 or manifest['ruleset']!='5e-2014' or manifest['sourceSha256']!=SHA256 or
        manifest['completeGameCatalog'] is not False or manifest['expectedSubsetCount']!=len(rows) or not rows or
        len({r['id'] for r in rows})!=len(rows) or len({r['nameEn'] for r in rows})!=len(rows)):
        raise ValueError('Invalid selected creature source manifest')
    for row in rows:
        numbers=row['pages']
        if not numbers or numbers!=sorted(set(numbers)) or any(type(n)!=int or n<254 or n>394 for n in numbers):
            raise ValueError('Invalid selected creature source pages')
        found=[c for c in cards if c['id']==row['id']]
        if (len(found)!=1 or found[0]['ruleset']!='5e-2014' or found[0]['source']['usage']!='cc-by-4.0' or
            found[0]['name']['en']!=row['nameEn'] or found[0]['source']['url']!=manifest['sourceUrl']+'#page='+str(numbers[0])):
            raise ValueError('Selected source card identity differs')
        expected=statistics(' '.join(pages[n] for n in numbers),row['nameEn'])
        if expected!=found[0]['monster']:raise ValueError('Selected source card statistics differ')
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    args = parser.parse_args()
    if hashlib.sha256(args.pdf.read_bytes()).hexdigest() != SHA256:
        raise SystemExit('Source hash differs; only the pinned SRD 5.1 is supported.')
    from pypdf import PdfReader
    reader = PdfReader(args.pdf)
    monster_pages={p:reader.pages[p-1].extract_text() for p in range(254,395)}
    appendix = npc_headings({p: reader.pages[p-1].extract_text() for p in range(395, 404)})
    inventory = json.loads((ROOT / 'catalog/srd51-npc-inventory.json').read_text(encoding='utf-8-sig'))
    if inventory['sourceSha256'] != SHA256 or inventory['expectedCount'] != len(appendix) or inventory['entries'] != appendix:
        raise SystemExit('NPC inventory differs from the pinned Appendix B headings/pages.')
    code = "import{bundledCatalog}from'./server/bundled-catalog.mjs';process.stdout.write(JSON.stringify(bundledCatalog().bundle.entries.filter(e=>e.kind==='monster')))"
    cards = json.loads(subprocess.check_output(['node','--input-type=module','-e',code], cwd=ROOT, encoding='utf-8'))
    ooze_manifest = json.loads((ROOT / 'catalog/srd51-oozes.coverage.json').read_text(encoding='utf-8-sig'))
    ooze_count = check_ooze_coverage({p: reader.pages[p-1].extract_text() for p in range(337, 340)}, ooze_manifest, cards)
    type_inventory = json.loads((ROOT / 'catalog/srd51-fey-plant-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts = check_type_inventory(monster_pages, type_inventory, cards)
    construct_inventory = json.loads((ROOT / 'catalog/srd51-constructs-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages, construct_inventory, cards, ('construct',)))
    undead_inventory=json.loads((ROOT/'catalog/srd51-undead-inventory.json').read_text(encoding='utf-8-sig'))
    undead_count=check_undead_inventory(monster_pages,undead_inventory,cards)
    celestial_inventory=json.loads((ROOT/'catalog/srd51-celestial-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,celestial_inventory,cards,('celestial',)))
    giant_inventory=json.loads((ROOT/'catalog/srd51-giant-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,giant_inventory,cards,('giant',)))
    aberration_inventory=json.loads((ROOT/'catalog/srd51-aberration-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,aberration_inventory,cards,('aberration',)))
    elemental_inventory=json.loads((ROOT/'catalog/srd51-elemental-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,elemental_inventory,cards,('elemental',)))
    beast_inventory=json.loads((ROOT/'catalog/srd51-beast-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,beast_inventory,cards,('beast',)))
    fiend_inventory=json.loads((ROOT/'catalog/srd51-fiend-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,fiend_inventory,cards,('fiend',),allow_missing=True))
    dragon_inventory=json.loads((ROOT/'catalog/srd51-dragon-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,dragon_inventory,cards,('dragon',),allow_missing=True))
    monstrosity_inventory=json.loads((ROOT/'catalog/srd51-monstrosity-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,monstrosity_inventory,cards,('monstrosity',)))
    humanoid_inventory=json.loads((ROOT/'catalog/srd51-humanoid-inventory.json').read_text(encoding='utf-8-sig'))
    type_counts.update(check_type_inventory(monster_pages,humanoid_inventory,cards,('humanoid',)))
    variants = beast_variant_inventory(monster_pages)
    check_beast_variant_cards(variants, cards)
    base_manifests = [
        type_inventory, construct_inventory, celestial_inventory, giant_inventory,
        aberration_inventory, elemental_inventory, beast_inventory, fiend_inventory,
        dragon_inventory, monstrosity_inventory, humanoid_inventory,
    ]
    base_ids = [row['id'] for manifest in base_manifests
                for section in manifest['sections'] for row in section['entries']]
    base_ids.extend(row['id'] for manifest in (ooze_manifest, undead_inventory) for row in manifest['entries'])
    source_membership = check_catalog_membership(
        base_ids, [row['id'] for row in appendix], ['srd51:2014:monster:' + slug for slug, _ in variants.values()], cards
    )
    animated_manifest = json.loads((ROOT / 'catalog/srd51-animated-objects.coverage.json').read_text(encoding='utf-8-sig'))
    animated_count = check_animated_coverage({p:reader.pages[p-1].extract_text() for p in [263,264]}, animated_manifest, cards)
    familiar = json.loads((ROOT / 'catalog/srd51-familiar-forms.coverage.json').read_text(encoding='utf-8-sig'))
    familiar_names = familiar_headings(reader.pages[142].extract_text())
    if familiar['sourceSha256'] != SHA256 or familiar['expectedSubsetCount'] != 15 or sorted(row['nameEn'] for row in familiar['entries']) != sorted(familiar_names):
        raise SystemExit('Familiar inventory differs from the pinned spell on page 143.')
    for row in familiar['entries']:
        matches = [card for card in cards if card['id'] == row['id']]
        if len(matches) != 1 or matches[0]['name']['en'] != row['nameEn'] or not matches[0]['source']['url'].endswith('#page=' + str(row['pages'][0])):
            raise SystemExit('Missing or mismatched familiar card: ' + row['nameEn'])
    spell_code="import{bundledCatalog}from'./server/bundled-catalog.mjs';process.stdout.write(JSON.stringify(bundledCatalog().bundle.entries.filter(e=>e.kind==='spell')))"
    spells=json.loads(subprocess.check_output(['node','--input-type=module','-e',spell_code],cwd=ROOT,encoding='utf-8'))
    caster_counts={}
    for package in ['srd51-undead-elites','srd51-undead-rulers','srd51-guardian-naga','srd51-spirit-naga','srd51-androsphinx','srd51-gynosphinx']:
        caster_manifest=json.loads((ROOT/('catalog/'+package+'.coverage.json')).read_text(encoding='utf-8-sig'))
        source_pages={n:reader.pages[n-1].extract_text() for row in caster_manifest['entries'] for n in row['pages']}
        caster_counts.update(check_spellcasting_inventory(source_pages,caster_manifest,cards,spells))
    innate_manifest=json.loads((ROOT/'catalog/srd51-angels.coverage.json').read_text(encoding='utf-8-sig'))
    innate_pages={n:reader.pages[n-1].extract_text() for row in innate_manifest['entries'] for n in row['pages']}
    innate_counts=check_innate_spellcasting_inventory(innate_pages,innate_manifest,cards,spells)
    giant_manifest=json.loads((ROOT/'catalog/srd51-giants.coverage.json').read_text(encoding='utf-8-sig'))
    giant_pages={n:reader.pages[n-1].extract_text() for row in giant_manifest['entries'] for n in row['pages']}
    innate_counts.update(check_innate_spellcasting_inventory(giant_pages,giant_manifest,cards,spells))
    kin_manifest=json.loads((ROOT/'catalog/srd51-giant-kin.coverage.json').read_text(encoding='utf-8-sig'))
    kin_pages={n:reader.pages[n-1].extract_text() for row in kin_manifest['entries'] for n in row['pages']}
    innate_counts.update(check_innate_spellcasting_inventory(kin_pages,kin_manifest,cards,spells))
    night_manifest=json.loads((ROOT/'catalog/srd51-night-fiends.coverage.json').read_text(encoding='utf-8-sig'))
    night_pages={n:reader.pages[n-1].extract_text() for row in night_manifest['entries'] for n in row['pages']}
    innate_counts.update(check_innate_spellcasting_inventory(night_pages,night_manifest,cards,spells))
    for package in ['srd51-demon-casters','srd51-pit-fiend','srd51-fiend-intrigues','srd51-drider','srd51-lamia','srd51-drow','srd51-deep-gnome']:
        manifest=json.loads((ROOT/('catalog/'+package+'.coverage.json')).read_text(encoding='utf-8-sig'))
        source_pages={n:monster_pages[n] for row in manifest['entries'] for n in row['pages']}
        innate_counts.update(check_innate_spellcasting_inventory(source_pages,manifest,cards,spells))
    selected_fiends=0
    melee_checked=0
    additional_melee_checked=0
    for package in ['srd51-night-fiends','srd51-lesser-fiends','srd51-devil-guards','srd51-demon-casters','srd51-demon-horrors','srd51-demon-commanders','srd51-devil-enforcers','srd51-devil-warriors','srd51-pit-fiend','srd51-fiend-intrigues']:
        manifest=json.loads((ROOT/('catalog/'+package+'.coverage.json')).read_text(encoding='utf-8-sig'))
        source_pages={n:monster_pages[n] for row in manifest['entries'] for n in row['pages']}
        selected_fiends+=check_selected_monster_manifest(source_pages,manifest,cards)
        melee_checked+=check_melee_weapon_inventory(source_pages,manifest,cards)
        additional_melee_checked+=sum(len(a.get('additionalDamage',[])) for row in manifest.get('weaponAttackChecks',[]) for a in row['attacks'])
    selected_dragons=0
    breath_checked=0
    secondary_checked=0
    metallic_traits_checked=0
    legendary_checked=0
    shape_checked=0
    for package in ['srd51-dragon-kin','srd51-chromatic-young','srd51-metallic-young','srd51-chromatic-adults','srd51-metallic-adults','srd51-chromatic-ancients','srd51-metallic-ancients']:
        manifest=json.loads((ROOT/('catalog/'+package+'.coverage.json')).read_text(encoding='utf-8-sig'))
        source_pages={n:monster_pages[n] for row in manifest['entries'] for n in row['pages']}
        selected_dragons+=check_selected_monster_manifest(source_pages,manifest,cards)
        breath_checked+=check_dragon_breath_inventory(source_pages,manifest,cards)
        secondary_checked+=check_secondary_breath_inventory(source_pages,manifest,cards)
        metallic_traits_checked+=check_metallic_trait_inventory(source_pages,manifest,cards)
        legendary_checked+=check_adult_legendary_inventory(source_pages,manifest,cards)
        shape_checked+=check_change_shape_inventory(source_pages,manifest,cards)
        melee_checked+=check_melee_weapon_inventory(source_pages,manifest,cards)
        additional_melee_checked+=sum(len(a.get('additionalDamage',[])) for row in manifest.get('weaponAttackChecks',[]) for a in row['attacks'])
    pages, failures = dict(monster_pages), []
    for card in cards:
        page = int(card['source']['url'].rsplit('#page=', 1)[1])
        for n in range(page, min(page + 1, len(reader.pages)) + 1):
            if n not in pages:
                pages[n] = reader.pages[n-1].extract_text()
        try:
            name = card['name']['en']
            if (page, name) in variants:
                _, expected = variants[page, name]
            else:
                expected = statistics(pages[page] + pages.get(page+1, ''),name)
            errors = [key for key in expected if expected[key] != card['monster'][key]]
            if errors:
                failures.append({'id': card['id'], 'fields': errors, 'source': expected})
        except ValueError as error:
            failures.append({'id': card['id'], 'error': str(error)})
    print(json.dumps({'checked': len(cards), 'sourceMembership': source_membership, 'npcHeadingsChecked': len(appendix), 'familiarFormsChecked': len(familiar_names), 'oozeHeadingsChecked': ooze_count, 'typedHeadingsChecked': type_counts, 'beastVariantCardsChecked': len(variants), 'animatedHeadingsChecked': animated_count, 'undeadHeadingsChecked':undead_count, 'preparedCasterSpellsChecked':caster_counts,'innateCasterSpellsChecked':innate_counts, 'selectedFiendCardsChecked':selected_fiends, 'selectedDragonCardsChecked':selected_dragons, 'breathWeaponsChecked':breath_checked, 'secondaryBreathsChecked':secondary_checked, 'metallicTraitsChecked':metallic_traits_checked, 'legendaryDragonBlocksChecked':legendary_checked, 'changeShapeBlocksChecked':shape_checked, 'meleeAttacksChecked':melee_checked, 'additionalMeleeDamageGroupsChecked':additional_melee_checked, 'failures': failures,
                      'scope': 'Base statistics, declared prepared/innate spells, selected melee damage, dragon breaths, metallic traits and dragon legendary/Change Shape fields; other effects need manual source review.'}, ensure_ascii=False, indent=2))
    if failures:
        raise SystemExit(1)


if __name__ == '__main__':
    main()

import runpy
import unittest
from pathlib import Path

audit = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts/audit-srd-items.py'))
header, differences = audit['header'], audit['differences']


class SharedWondrousChargeTests(unittest.TestCase):
    def test_alignment_and_capacity_keep_independent_talisman_limits(self):
        cases = [
            ('Pure Good', 'good alignment', 'Talisman of the Sphere', 7, 'Доброе мировоззрение'),
            ('Ultimate Evil', 'evil al ignment', 'Tome of Clear Thought', 6, 'Злое мировоззрение'),
        ]
        for title, alignment, boundary, charges, translated in cases:
            name = 'Talisman of ' + title
            source = (f'{name} Wondrous item, legendary (requires attunement by a creature of {alignment}) '
                      f'The talisman has {charges} charges. {boundary} Wondrous item, legendary.')
            expected = header(source, name)
            card = {'item': {'type': 'wondrous', 'rarity': 'legendary', 'attunement': True,
                             'attunementRequirement': translated, 'charges': {'max': charges}}}
            self.assertEqual(differences(card, expected), [])
            card['item']['attunementRequirement'] = 'Нейтральное мировоззрение'
            self.assertEqual(differences(card, expected), ['attunementRequirement'])

    def test_robe_capacity_does_not_read_adjacent_articles(self):
        own = ("Robe of Stars Wondrous item, very rare (requires attunement) "
               "Six stars, located on the robe's upper front portion, are particularly large.")
        nearby = " Robe of the Archmagi Wondrous item, legendary Six stars, located on the robe's upper front portion, are particularly large."
        self.assertEqual(header(own + nearby, 'Robe of Stars')['chargeMaximum'], 6)
        with self.assertRaisesRegex(ValueError, 'Missing or duplicated item capacity'):
            header(own.split('Six stars')[0] + nearby, 'Robe of Stars')


class WondrousCapacityTests(unittest.TestCase):
    def test_consumable_necklace_and_recharging_robe_capacities(self):
        necklace = ('Necklace of Fireballs Wondrous item, rare This necklace has 1d6 + 3 beads hanging from it. '
                    'Necklace of Prayer Beads Wondrous item, rare.')
        robe = ('Robe of Scintillating Colors Wondrous item, very rare (require s attunement) '
                'This robe has 3 charges, and it regains 1d3 expended charges daily at dawn.')
        self.assertEqual(header(necklace, 'Necklace of Fireballs')['chargeMaximum'], 9)
        self.assertEqual(header(robe, 'Robe of Scintillating Colors')['chargeMaximum'], 3)
        self.assertTrue(header(robe, 'Robe of Scintillating Colors')['attunement'])
        with self.assertRaisesRegex(ValueError, 'Missing capacity boundary'):
            header(necklace.replace('Necklace of Prayer Beads', 'Unrelated Item'), 'Necklace of Fireballs')


class SpellScrollAuditTests(unittest.TestCase):
    source = (
        'Spell Scroll Scroll, varies Description. Spell Scroll Spell Level Rarity Save DC Attack Bonus '
        'Cantrip Common 13 +5 1st Common 13 +5 2nd Uncommon 13 +5 3rd Uncommon 15 +7 '
        '4th Rare 15 +7 5th Rare 17 +9 6th Very rare 17 +9 7th Very rare 18 +10 '
        '8th Very rare 18 +10 9th Legendary 19 +11 A wizard spell text. Spellguard Shield Armor (shield), very rare.'
    )

    def test_scroll_table_is_bounded_and_contains_every_level(self):
        expected = header(self.source, 'Spell Scroll')
        self.assertEqual(len(expected['spellScrollRows']), 10)
        self.assertEqual(expected['spellScrollRows'][0], (0, 'common', 13, 5))
        self.assertEqual(expected['spellScrollRows'][9], (9, 'legendary', 19, 11))
        with self.assertRaisesRegex(ValueError, 'bounded Spell Scroll table'):
            header(self.source.replace('Spellguard Shield Armor', 'Other Shield'), 'Spell Scroll')
        with self.assertRaisesRegex(ValueError, 'Incomplete or unexpected Spell Scroll rows'):
            header(self.source.replace('8th Very rare 18 +10 ', ''), 'Spell Scroll')

    def test_wrong_scroll_attack_or_rarity_fails_field_comparison(self):
        expected = header(self.source, 'Spell Scroll')
        rarities = {value: key for key, value in audit['SCROLL_RARITIES_RU'].items()}
        rows = [f"{'Заговор' if level == 0 else str(level) + ' круг'} — {rarities[rarity]} · СЛ {dc} · атака +{attack}"
                for level, rarity, dc, attack in expected['spellScrollRows']]
        card = {'item': {'type': 'scroll', 'rarity': 'varies', 'attunement': False}, 'text': '\n'.join(rows)}
        self.assertEqual(differences(card, expected), [])
        card['text'] = card['text'].replace('9 круг — легендарный · СЛ 19 · атака +11',
                                            '9 круг — легендарный · СЛ 19 · атака +10')
        self.assertEqual(differences(card, expected), ['spellScrollRows'])


class PotionInventoryTests(unittest.TestCase):
    giant_heading = 'Potion of Giant Strength Potion, rarity varies'
    giant_table = (
        ' Type of Giant Strength Rarity Hill giant 21 Uncommon Frost/stone giant 23 Rare'
        ' Fire giant 25 Rare Cloud giant 27 Very rare Storm giant 29 Legendary'
    )
    growth = ' Potion of Growth Potion, uncommon Body.'

    def test_pinned_giant_strength_table_preserves_distinct_frost_and_stone_variants(self):
        text = self.giant_heading + ' Body.' + self.giant_table + self.growth
        section, = audit['potion_inventory']({234: text})
        entries = section['entries']
        self.assertEqual(len(entries), 7)
        self.assertEqual([entries[i]['nameEn'] for i in [1, 2]],
                         ['Potion of Frost Giant Strength', 'Potion of Stone Giant Strength'])
        for name in ['Frost', 'Stone']:
            self.assertEqual(header(text, f'Potion of {name} Giant Strength')['rarity'], 'rare')
        for change, replacement in [('Frost/stone giant 23 Rare', 'Missing'), ('Potion of Growth', 'Potion of Heroism')]:
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'bounded Giant Strength table'):
                audit['potion_inventory']({234: text.replace(change, replacement)})

    def test_healing_heading_expands_all_four_verified_rows(self):
        text = (
            'Potion of Healing Potion, rarity varies Body. Potions of Healing Potion of … Rarity HP Regained '
            'Healing Common 2d4 + 2 Greater healing Uncommon 4d4 + 4 Superior healing Rare 8d4 + 8 '
            'Supreme healing Very rare 10d4 + 20 Potion of Heroism Potion, rare Body.'
        )
        section, = audit['potion_inventory']({234: text})
        self.assertEqual([entry['nameEn'] for entry in section['entries']],
                         ['Potion of Healing', 'Potion of Greater Healing', 'Potion of Superior Healing',
                          'Potion of Supreme Healing', 'Potion of Heroism'])
        with self.assertRaisesRegex(ValueError, 'Missing healing row'):
            audit['potion_inventory']({234: text.replace('Superior healing Rare 8d4 + 8', '')})


class ItemAuditTests(unittest.TestCase):
    def test_war_mage_variants_do_not_borrow_web_charges(self):
        text = 'Wand of the War Mage, +1, +2, or +3 Wand, uncommon (+1), rare (+2), or very rare (+3) (requires attunement by a spellcaster) While holding this wand, bonus. Wand of Web Wand, uncommon This wand has 7 charges.'
        for bonus, rarity in [(1, 'uncommon'), (2, 'rare'), (3, 'very-rare')]:
            value = header(text, 'Wand of the War Mage, +' + str(bonus))
            self.assertEqual(value['rarity'], rarity)
            self.assertNotIn('chargeMaximum', value)
        with self.assertRaises(ValueError):
            header(text.replace('rare (+2)', 'common (+2)'), 'Wand of the War Mage, +2')

    def test_wonder_ranges_ignore_nested_rolls_but_reject_gaps_and_overlap(self):
        ranges = audit['wonder_ranges']
        self.assertEqual(ranges('01–50: first\n01–25,\n26–50,\n51–100,\n51–00: second'), [[1, 50], [51, 100]])
        for text in ['01–49\n51–00', '01–50\n50–00', '01–99', '00–00', '01–50\n51–99']:
            with self.assertRaises(ValueError):
                ranges(text)

    def test_armor_subtype_is_not_attunement(self):
        self.assertEqual(header('Adamantine Armor Armor (medium or heavy, but not hide), uncommon Body.', 'Adamantine Armor'),
                         {'type': 'armor', 'rarity': 'uncommon', 'attunement': False})

    def test_multiline_attunement_requirement(self):
        value = header('Pearl of Power\nWondrous item, uncommon\n(requires attunement by a spellcaster) Body.', 'Pearl of Power')
        self.assertTrue(value['attunement'])
        self.assertEqual(value['requirementEn'], 'by a spellcaster')
        self.assertEqual(differences({'item': {'type': 'wondrous', 'rarity': 'uncommon', 'attunement': True, 'attunementRequirement': 'Заклинатель'}}, value), [])

    def test_rejects_missing_or_partial_heading(self):
        for text in ['Ring of Warmth appears here. Ring of Water Walking Ring, uncommon Body.', 'Ring of Warmth Ring, rare or legendary Body.', 'Ring of Warmth Ring, rare (special requirement) Body.']:
            with self.assertRaises(ValueError):
                header(text, 'Ring of Warmth')

    def test_requirements_are_not_silently_dropped(self):
        expected = header('Example Ring, rare (requires attunement by a noble) Body.', 'Example')
        self.assertIn('unsupported attunement requirement: by a noble', differences({'item': {'type': 'ring', 'rarity': 'rare', 'attunement': True}}, expected))
        self.assertIn('attunementRequirement', differences({'item': {'type': 'ring', 'rarity': 'rare', 'attunement': True, 'attunementRequirement': 'wrong'}}, {'type': 'ring', 'rarity': 'rare', 'attunement': True}))

    def test_pinned_split_attunement_tokens_are_recognized(self):
        for clause in ['requires a ttunement', 'requires at tunement', 'requires attun ement', 'require s attunement', ' requires attunement']:
            with self.subTest(clause=clause):
                value = header(f'Example Ring, rare ({clause}) Body.', 'Example')
                self.assertEqual(value, {'type': 'ring', 'rarity': 'rare', 'attunement': True})

    def test_horn_metal_variants_require_all_four_metals(self):
        text = ('Horn of Valhalla Wondrous item, rare (silver or brass), very rare (bronze), '
                'or legendary (iron) You can use an action to blow this horn.')
        self.assertEqual(header(text, 'Horn of Valhalla'),
                         {'type': 'wondrous', 'rarity': 'varies', 'attunement': False})
        for altered in [text.replace('silver or brass', 'silver'), text.replace('very rare', 'uncommon')]:
            with self.assertRaisesRegex(ValueError, 'bounded Horn of Valhalla rarities'):
                header(altered, 'Horn of Valhalla')

    def test_archmagi_class_and_alignment_requirements_are_both_checked(self):
        text = ("Robe of the Archmagi Wondrous item, legendary (requires attunement by a sorcerer, warlock, or wizard) "
                "This elegant garment is a robe. The robe's color corresponds to the alignment for which it was created. "
                "You can't attune to a robe of the archmagi that doesn't correspond to your alignment.")
        expected = header(text, 'Robe of the Archmagi')
        item = {'type': 'wondrous', 'rarity': 'legendary', 'attunement': True,
                'attunementRequirement': 'Чародей, колдун или волшебник. Цвет мантии соответствует мировоззрению.'}
        self.assertEqual(differences({'item': item}, expected), [])
        item['attunementRequirement'] = 'Чародей, колдун или волшебник.'
        self.assertEqual(differences({'item': item}, expected), ['attunementRequirement'])
        with self.assertRaisesRegex(ValueError, 'alignment requirement'):
            header(text.split(" You can't attune",1)[0], 'Robe of the Archmagi')

    def test_class_requirement_allows_only_a_terminal_period(self):
        expected = header('Example Weapon, legendary (requires attunement by a paladin) Body.', 'Example')
        item = {'type': 'weapon', 'rarity': 'legendary', 'attunement': True, 'attunementRequirement': 'Паладин.'}
        self.assertEqual(differences({'item': item}, expected), [])
        item['attunementRequirement'] = 'Паладин или воин.'
        self.assertEqual(differences({'item': item}, expected), ['attunementRequirement'])

    def test_two_ring_capacities_do_not_borrow_the_next_items(self):
        following = ' Ring of Another Ring, rare This ring has 12 charges, and it regains them.'
        ram = 'Ring of the Ram Ring, rare (requires attun ement) This ring has 3 charges, and it regains them.'
        stars = ('Ring of Shooting Stars Ring, very rare (requires attunement outdoors at night) '
                 'While wearing this ring in dim light or darkness, you can cast dancing lights and light '
                 'from the ring at will. Casting either spell from the ring requires an action. The ring has 6 charges.')
        for name, count, text in [('Ring of the Ram', 3, ram), ('Ring of Shooting Stars', 6, stars)]:
            with self.subTest(name=name):
                self.assertEqual(header(text + following, name)['chargeMaximum'], count)
                with self.assertRaisesRegex(ValueError, 'Missing or duplicated item capacity'):
                    header(text.replace(str(count) + ' charges', 'powers') + following, name)

    def test_random_start_uses_source_upper_bound(self):
        cases = [
            ('Luck Blade', ' Luck. Reroll once. Wish. The sword has 1d4 – 1 charges. Mace of Disruption Weapon', 3),
            ('Dust of Dryness', ' This small packet contains 1d6 + 4 pinches of dust.', 10),
            ('Restorative Ointment', ' This glass jar, 3 inches in diameter, contains 1d4 + 1 doses of a mixture.', 5),
        ]
        for name, body, maximum in cases:
            with self.subTest(name=name):
                self.assertEqual(audit['item_capacity'](name, body), maximum)
        self.assertEqual(audit['item_capacity']('Dust of Dryness', ' This small packet contains 1d4 + 1 pinches of dust.'), 5)

    def test_late_capacity_cannot_be_borrowed_or_counted_twice(self):
        own = ' It has a mark. The cube starts with 36 charges, and it regains some each day.'
        next_item = ' Cubic Gate Wondrous item, legendary The cube starts with 3 charges, and it regains some each day.'
        read = audit['item_capacity']
        self.assertEqual(read('Cube of Force', own + next_item), 36)
        with self.assertRaisesRegex(ValueError, 'Missing or duplicated item capacity'):
            read('Cube of Force', ' It has a mark.' + next_item)
        with self.assertRaisesRegex(ValueError, 'Missing or duplicated item capacity'):
            read('Cube of Force', own + own + next_item)
        with self.assertRaisesRegex(ValueError, 'Missing capacity boundary'):
            read('Cube of Force', own)

    def test_number_of_uses_and_split_charge_token(self):
        read = audit['item_capacity']
        self.assertEqual(read('Chime of Opening', ' The chime can be used ten times. Circlet of Blasting Wondrous item'), 10)
        self.assertEqual(read('Ring of Animal Influence', ' This ring has 3 charg es, and it regains 1d3 charges.'), 3)
        with self.assertRaisesRegex(ValueError, 'Missing or duplicated item capacity'):
            read('Chime of Opening', ' The chime can be used once. Circlet of Blasting Wondrous item')

    def test_staff_charges_are_bounded_by_next_item(self):
        own = 'Staff of Striking Staff, very rare (requires attunement) Body. The staff has 10 charges.'
        following = ' Staff of Swarming Insects Staff, rare (requires attunement) The staff has 12 charges.'
        self.assertEqual(header(own + following, 'Staff of Striking')['chargeMaximum'], 10)
        with self.assertRaisesRegex(ValueError, 'Missing or duplicated staff capacity'):
            header(own.replace(' The staff has 10 charges.', '') + following, 'Staff of Striking')
        with self.assertRaisesRegex(ValueError, 'Missing or duplicated staff capacity'):
            header(own + ' The staff has 3 charges.' + following, 'Staff of Striking')

    def test_rod_staff_inventory_preserves_distinct_ids_and_pages(self):
        pages = {226: 'Immovable Rod Rod, uncommon Body.',
                 244: 'Staff of Striking Staff, very rare (requires attunement) Body.',
                 245: 'Staff of Thunder and Lightning Staff, very rare Body.'}
        manifest = {'ruleset': '5e-2014', 'sourceSha256': audit['SHA256'],
                    'sourcePageRange': list(audit['ROD_STAFF_PAGES']), 'sections': audit['rod_staff_inventory'](pages)}
        check = audit['check_rod_staff_inventory']
        card = {'id': 'srd51:2014:item:staff-of-striking', 'item': {'type': 'staff'},
                'name': {'en': 'Staff of Striking'}, 'source': {'url': 'https://example.test/srd#page=244'}}
        result = check(pages, manifest, [card])
        self.assertEqual(result['rod'], {'expected': 1, 'prepared': 0, 'missing': ['srd51:2014:item:immovable-rod']})
        self.assertEqual(result['staff'], {'expected': 2, 'prepared': 1, 'missing': ['srd51:2014:item:staff-of-thunder-and-lightning']})
        with self.assertRaisesRegex(ValueError, 'Duplicate item card: staff'):
            check(pages, manifest, [card, card])
        with self.assertRaisesRegex(ValueError, 'Unexpected or mismatched'):
            check(pages, manifest, [{**card, 'source': {'url': 'https://example.test/srd#page=245'}}])
        with self.assertRaisesRegex(ValueError, 'Unrecognized rod or staff heading'):
            audit['rod_staff_inventory']({240: 'Unknown Rod Rod, very rare Body.'})

    def test_ring_wand_inventory_keeps_the_three_war_mage_variants_on_one_page(self):
        pages = {238: 'Ring of X-ray Vision Ring, uncommon Body.',
                 249: 'Wand of the War Mage, +1, +2, or +3 Wand, uncommon Body. Wand of Web Wand, uncommon Body.'}
        extract = audit['ring_wand_inventory']
        sections = extract(pages)
        self.assertEqual([len(row['entries']) for row in sections], [1, 4])
        self.assertEqual([row['id'] for row in sections[1]['entries'][:3]],
                         [f'srd51:2014:item:wand-of-the-war-mage-{i}' for i in range(1, 4)])
        self.assertEqual([row['page'] for row in sections[1]['entries']], [249] * 4)
        with self.assertRaisesRegex(ValueError, 'Unrecognized ring or wand heading'):
            extract({249: pages[249].replace('+1, +2, or +3', '+1 or +3')})
        with self.assertRaisesRegex(ValueError, 'Duplicate item heading'):
            extract({238: pages[238], 239: pages[238]})

    def test_armor_and_shield_tiers_keep_distinct_rarity_and_subtype(self):
        armor = ('Armor, +1, +2, or +3 Armor (light, medium, or heavy), rare (+1), very rare (+2), '
                 'or legendary (+3) You have a bonus to AC while wearing this armor.')
        shield = ('Shield, +1, +2, or +3 Armor (shield), uncommon (+1), rare (+2), or very rare (+3) '
                  'While holding this shield, you have a bonus to AC.')
        sections = audit['armor_inventory']({208: armor, 242: shield})
        self.assertEqual([row['subtype'] for row in sections[0]['entries']], ['worn'] * 3 + ['shield'] * 3)
        for group, source, rarities in [
            ('Armor', armor, ['rare','very-rare','legendary']),
            ('Shield', shield, ['uncommon','rare','very-rare']),
        ]:
            for bonus, rarity in enumerate(rarities, start=1):
                name = f'{group}, +{bonus}'
                self.assertEqual(header(source, name), {'type':'armor', 'rarity':rarity, 'attunement':False})
            with self.assertRaisesRegex(ValueError, 'bounded armor variant header'):
                header(source.replace('very rare', 'rare'), f'{group}, +2')
        with self.assertRaisesRegex(ValueError, 'Unrecognized armor heading'):
            audit['armor_inventory']({242: shield.replace('+1, +2, or +3', '+1 or +3')})

    def test_weapon_and_ammunition_groups_are_independent(self):
        ammo = ('Ammunition, +1, +2, or +3 Weapon (any ammunition), uncommon (+1), rare (+2), or very rare (+3).')
        weapon = ('Weapon, +1, +2, or +3 Weapon (any), uncommon (+1), rare (+2), or very rare (+3).')
        pages = {207: ammo, 250: weapon}
        extract = audit['weapon_inventory']
        sections = extract(pages)
        self.assertEqual(len(sections), 1)
        self.assertEqual([row['id'] for row in sections[0]['entries']],
                         [f'srd51:2014:item:{family}-plus-{rank}'
                          for family in ['ammunition','weapon'] for rank in [1,2,3]])
        self.assertEqual([row['page'] for row in sections[0]['entries']], [207] * 3 + [250] * 3)
        with self.assertRaisesRegex(ValueError, 'Unrecognized weapon heading'):
            extract({207: ammo.replace('+1, +2, or +3', '+2 or +3')})
        with self.assertRaisesRegex(ValueError, 'Unrecognized weapon heading'):
            extract({207: ammo + ' Unknown Weapon (sword), rare.'})

    def test_staff_attunement_preserves_the_full_class_list(self):
        expected = header('Staff of Withering Staff, rare (requires attunement by a cleric, druid, or warlock) This staff has 3 charges and regains some each day.', 'Staff of Withering')
        card = {'item': {'type': 'staff', 'rarity': 'rare', 'attunement': True,
                         'attunementRequirement': 'Жрец, друид или колдун', 'charges': {'max': 3}}}
        self.assertEqual(differences(card, expected), [])
        card['item']['attunementRequirement'] = 'Жрец или колдун'
        self.assertEqual(differences(card, expected), ['attunementRequirement'])

    def table(self, rows):
        return 'Potion of Healing Potion, rarity varies Body. Potions of Healing Potion of … Rarity HP Regained ' + rows + ' Potion of Heroism Potion, rare Body.'

    def test_healing_rows_are_independent(self):
        text = self.table('Healing Common 2d4 + 2 Greater healing Uncommon 4d4 + 4 Superior healing Rare 8d4 + 8 Supreme healing Very rare 10d4 + 20')
        for name, rarity, count, bonus in [('Healing', 'common', 2, 2), ('Greater Healing', 'uncommon', 4, 4), ('Superior Healing', 'rare', 8, 8), ('Supreme Healing', 'very-rare', 10, 20)]:
            result = header(text, 'Potion of ' + name)
            self.assertEqual(result['rarity'], rarity)
            self.assertEqual(result['healing'], {'diceCount': count, 'diceSides': 4, 'bonus': bonus})

    def test_missing_basic_row_cannot_borrow_greater(self):
        with self.assertRaises(ValueError):
            header(self.table('Greater healing Uncommon 4d4 + 4'), 'Potion of Healing')

    def test_unbounded_table_fails(self):
        with self.assertRaises(ValueError):
            header('Healing Common 2d4 + 2', 'Potion of Healing')

    def test_field_differences_do_not_accept_extra_healing(self):
        expected = {'type': 'ring', 'rarity': 'rare', 'attunement': True}
        errors = differences({'item': {'type': 'potion', 'rarity': 'uncommon', 'attunement': False, 'healing': {'bonus': 2}}}, expected)
        self.assertEqual(errors, ['type', 'rarity', 'attunement', 'unexpected healing'])

    def test_wand_charges_are_not_borrowed_from_next_heading(self):
        expected = header('Wand of Secrets Wand, uncommon The wand has 3 charges. Body.', 'Wand of Secrets')
        self.assertEqual(expected['chargeMaximum'], 3)
        self.assertEqual(differences({'item': {'type': 'wand', 'rarity': 'uncommon', 'attunement': False, 'charges': {'max': 7, 'recharge': 'manual'}}}, expected), ['chargeMaximum'])
        with self.assertRaises(ValueError):
            header('Wand of Secrets Wand, uncommon Missing. Wand of Web Wand, uncommon This wand has 7 charges.', 'Wand of Secrets')


class GiantStrengthBeltChecks(unittest.TestCase):
    def test_exact_belt_score_is_checked_in_the_card(self):
        item = {'type': 'wondrous', 'rarity': 'very-rare', 'attunement': True}
        expected = {**item, 'strengthScore': 23}
        self.assertEqual(differences({'item': item, 'text': 'значение Силы становится 23.'}, expected), [])
        for text in ('значение Силы становится 21.', 'значение Силы становится 230.', 'Сила 23'):
            with self.subTest(text=text):
                self.assertEqual(differences({'item': item, 'text': text}, expected), ['strengthScore'])


if __name__ == '__main__':
    unittest.main()

class SplitAttunement(unittest.TestCase):
    def test_pinned_scarab_attunement_split_still_requires_attunement(self):
        value=header('Scarab of Protection Wondrous item, legendary (req uires attunement) If you hold this beetle. The scarab has 12 charges.', 'Scarab of Protection')
        self.assertTrue(value['attunement'])
        self.assertEqual(value['chargeMaximum'],12)
        with self.assertRaises(ValueError):
            header('Scarab of Protection Wondrous item, legendary (unknown requirement) If you hold this beetle.', 'Scarab of Protection')

import runpy
import unittest
from pathlib import Path

implementation = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/audit-eepc-spell-inventory.py"))
extract_headings = implementation["extract_headings"]
join_observations = implementation["join_observations"]
extract_bodies = implementation["extract_bodies"]
compare_bodies = implementation["compare_bodies"]


def synthetic_spell_pages(part):
    pages = ["" for _ in range(25)]
    for page in range(15, 25):
        pages[page - 1] = f"{page}\nChapter 2 | Spells"
    pages[14] += (
        "\nSpell Descriptions\nExample\nTransmutation cantrip\nCasting Time: 1 action"
        "\nRange: Touch\nComponents: V, S\nDuration: 1 minute\nThe test continues"
    )
    pages[15] += f"\n{part}"
    pages[24] = "25\nPromotion only"
    return pages


class EepcSpellInventoryTest(unittest.TestCase):
    def test_only_description_headings_count_and_ritual_is_retained(self):
        result = extract_headings([
            "List only\n2nd-level transmutation",
            "Spell Descriptions\nSkywrite\n2nd-level transmutation (ritual)",
            "Melf�s Minute Meteors\n3rd-level evocation",
        ])
        self.assertEqual(set(result), {"skywrite", "melf's minute meteors"})
        self.assertEqual(result["skywrite"], {
            "pdfPage": 2, "level": 2, "school": "transmutation", "ritual": True,
        })

    def test_ambiguous_boundary_and_duplicate_heading_are_rejected(self):
        for body in [
            "Spell Descriptions\nSpell Descriptions",
            "Spell Descriptions\nGust\nTransmutation cantrip\nGust\nTransmutation cantrip",
        ]:
            with self.subTest(body=body), self.assertRaises(ValueError):
                extract_headings([body])

    def test_unknown_replacement_character_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unrecognized character"):
            extract_headings(["Spell Descriptions\nGuff�\nTransmutation cantrip"])

    def test_two_sources_preserve_pages_but_disagreeing_metadata_is_rejected(self):
        observations = [{"id": "a", "names": {"en": "Gust"}, "sourceIds": ["107", "109"]}]
        first = extract_headings(["Spell Descriptions\nGust\nTransmutation cantrip"])
        second = extract_headings(["Spell Descriptions", "Gust\nTransmutation cantrip"])
        result = join_observations(observations, first, second)
        self.assertEqual(result[0]["pdfPages"], {"ee2015": 1, "ee2016": 2})
        self.assertEqual(result[0]["originalSourceIds"], ["107", "109"])
        second["gust"]["level"] = 1
        with self.assertRaisesRegex(ValueError, "Publisher metadata differs"):
            join_observations(observations, first, second)


class EepcDescriptionComparisonTest(unittest.TestCase):
    def test_description_spans_pages_without_including_folios_or_promotions(self):
        result = extract_bodies(synthetic_spell_pages("for 2 rounds."), {"example": 15})
        body = result["example"]
        self.assertEqual(body["pageRange"], [15, 16])
        self.assertTrue(body["text"].endswith("The test continues for 2 rounds."))
        self.assertNotIn("Chapter 2", body["text"])
        self.assertNotIn("Promotion only", body["text"])

    def test_wrong_heading_and_missing_fields_are_rejected(self):
        pages = synthetic_spell_pages("for 2 rounds.")
        with self.assertRaisesRegex(ValueError, "Unexpected spell body heading or page"):
            extract_bodies(pages, {"example": 16})
        pages[14] = pages[14].replace("Duration: 1 minute", "Duration missing")
        with self.assertRaisesRegex(ValueError, "Incomplete or misordered spell body"):
            extract_bodies(pages, {"example": 15})

    def test_whitespace_changes_and_rule_changes_are_distinct(self):
        input_body = {"pageRange": [15, 16], "text": "The save DC is 12."}
        for text, relation in [
            ("The  save DC is 12.", "same-after-whitespace-collapse"),
            ("T he save DC is 12.", "differs-only-in-whitespace"),
            ("The save DC is 13.", "differs-beyond-whitespace"),
        ]:
            with self.subTest(text=text):
                result = compare_bodies(input_body, {"pageRange": [15, 15], "text": text})
                self.assertEqual(result["relation"], relation)
                self.assertEqual(result["ee2015"]["pageRange"], [15, 16])
                self.assertEqual(result["ee2016"]["pageRange"], [15, 15])
                self.assertNotIn("text", result["ee2016"])


if __name__ == "__main__":
    unittest.main()

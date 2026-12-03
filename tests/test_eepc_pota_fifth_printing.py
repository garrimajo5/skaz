import runpy
import unittest
from pathlib import Path

implementation = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/audit-eepc-pota-fifth-printing.py"))


class FifthPrintingComparisonTest(unittest.TestCase):
    def test_only_fifth_printing_replacement_counts(self):
        clauses = implementation["fifth_printing_clauses"]([
            "Version 1.5 @2017\nAppendix B Example Spell (p. 10). X (future printing)"
            " The \u201cold part\u201d now reads \u201cnew part.\u201d (5th printing)"
        ])
        self.assertTrue(implementation["has_corrected_clause"]("example spell", "New part.", clauses["example spell"]))
        self.assertFalse(implementation["has_corrected_clause"]("example spell", "Old part.", clauses["example spell"]))

    def test_the_other_class_and_other_levels_do_not_supply_a_class_entry(self):
        pages = [""] * 14
        pages[11] = "Sorcerer Spells\nCantrips (0 Level)\nOne (evocation)"
        pages[12] = (
            "13\nChapter 2 | Spells\n1st Level\nOne (evocation)\n2nd Level\nTwo (evocation)"
            "\n3rd Level\nThree (evocation)\nWarlock Spells"
        )
        pages[13] = (
            "14\nChapter 2 | Spells\nWizard Spells\n1st Level\nTwo (evocation)\n2nd Level\nOne (evocation)"
            "\n3rd Level\nThree (evocation)"
        )
        lists = implementation["selected_class_lists"](pages)
        self.assertIn("one", lists["sorcerer"][1])
        self.assertNotIn("one", lists["wizard"][1])
        self.assertIn("one", lists["wizard"][2])
        self.assertNotIn("one", lists["sorcerer"][2])


if __name__ == "__main__":
    unittest.main()

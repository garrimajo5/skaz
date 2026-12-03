import runpy
import unittest
from pathlib import Path

implementation = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/audit-eepc-pota-future-printing.py"))
compare_change = implementation["compare_change"]


class FuturePrintingComparisonTest(unittest.TestCase):
    def test_radius_mentioned_in_range_does_not_count_as_the_updated_range(self):
        note = "The range is now 5 feet."
        self.assertFalse(compare_change(note, "Range: Self (5-foot radius) Components: S", "range", 0))
        self.assertTrue(compare_change(note, "Range: 5 feet Components: S", "range", 0))

    def test_removed_phrase_and_retained_prefix_have_different_results(self):
        note = (
            "The sentence begins with \u201cIf the effect ends, . . .\u201d."
            " The phrase \u201conce per turn\u201d is deleted."
        )
        old = "If the effect ends, every target may move once per turn."
        new = "If the effect ends, every target may move."
        self.assertTrue(compare_change(note, old, "quote", 0))
        self.assertFalse(compare_change(note, old, "removed", 1))
        self.assertTrue(compare_change(note, new, "removed", 1))

    def test_future_clause_isolated_across_the_version_folio(self):
        pages = [
            "Version 1.5 @2017\nAppendix B Example Spell (p. 10). X (5th printing)"
            " The \u201cnew",
            "Version 1.5 @2017 publisher footer\nclause\u201d applies. (future printing)",
        ]
        clauses = implementation["FIFTH"]["description_clauses"](pages, "future")
        self.assertTrue(compare_change(clauses["example spell"], "New clause.", "quote", 0))


if __name__ == "__main__":
    unittest.main()

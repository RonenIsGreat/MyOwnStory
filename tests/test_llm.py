"""The model runner's own logic, without a model: python -m unittest discover tests"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mos import llm  # noqa: E402


class TextHelpers(unittest.TestCase):
    def test_held_back(self):
        banned = ["a hint of", "<|im_end|>"]
        self.assertEqual(llm.held_back("She smiled, a hint", banned), len("a hint"))
        self.assertEqual(llm.held_back("She smiled. A", banned), 1)       # lower case: "A" may start "a hint of"
        self.assertEqual(llm.held_back("The end.<|im", banned), len("<|im"))
        self.assertEqual(llm.held_back("Nothing here.", banned), 0)

    def test_first_hit(self):
        self.assertEqual(llm.first_hit("x A Hint Of y", ["a hint of"], 0), (2, "a hint of"))
        self.assertIsNone(llm.first_hit("x a hint of y", ["a hint of"], 3))
        self.assertEqual(llm.first_hit("ab\ncd", ["\n", "cd"], 0), (2, "\n"))

    def test_common_prefix(self):
        self.assertEqual(llm.common_prefix([1, 2, 3], [1, 2, 4]), 2)
        self.assertEqual(llm.common_prefix([], [1]), 0)


class Caches(unittest.TestCase):
    def test_pick_cache(self):
        b = llm.LlamaBackend()
        story = list(range(3000))
        b.cache = [story, list(range(5000, 5600))]
        self.assertEqual(b.pick_cache(story + [1, 2, 3]), 0)              # the story goes on: its own cache
        self.assertEqual(b.pick_cache(list(range(5000, 5600)) + [9]), 1)  # another question: the questions' cache
        self.assertEqual(b.pick_cache(list(range(9000, 9300))), 1)        # something new: never push out the story


class Models(unittest.TestCase):
    def setUp(self):
        self.saved = dict(llm.CFG)
        here = os.path.abspath(__file__)
        llm.CFG.update(model="b", models={"a": {"name": "A", "file": here, "about": "first"},
                                          "b": {"name": "B", "file": here, "temperature": 0.7},
                                          "gone": {"name": "Gone", "file": here + ".missing"}})

    def tearDown(self):
        llm.CFG.clear()
        llm.CFG.update(self.saved)

    def test_only_models_that_are_there(self):
        self.assertEqual(list(llm.models()), ["a", "b"])

    def test_model_of(self):
        self.assertEqual(llm.model_of({"setup": {"model": "a"}}), "a")
        self.assertEqual(llm.model_of({"setup": {"model": "gone"}}), "b")  # file missing: the default
        self.assertEqual(llm.model_of({"setup": {}}), "b")
        self.assertEqual(llm.model_of(None), "b")

    def test_model_list(self):
        self.assertEqual([(m["key"], m["name"], m["default"]) for m in llm.model_list()], [("a", "A", False), ("b", "B", True)])

    def test_setting_per_model(self):
        llm.CFG["temperature"] = 1.1
        llm.BACKEND.key = "b"
        try:
            self.assertEqual(llm.setting("temperature"), 0.7)
            llm.BACKEND.key = "a"
            self.assertEqual(llm.setting("temperature"), 1.1)
        finally:
            llm.BACKEND.key = None


if __name__ == "__main__":
    unittest.main()

import unittest
from pathlib import Path
from package_review import website_names,source_shot
class PackageTest(unittest.TestCase):
 def test_website_mapping_keeps_distinct_badge(self):
  self.assertEqual(website_names('homestead')['home'],'controls')
  self.assertEqual(website_names('homestead')['history'],'temperature-history')
  self.assertNotIn('cards',website_names('renfo'))
 def test_exact_scene_once(self):
  self.assertEqual(source_shot({'shots':[{'id':'home','store':'app-store/01-home.png'}]},'home')['id'],'home')
  with self.assertRaises(ValueError):source_shot({'shots':[{'id':'home'},{'id':'home'}]},'home')

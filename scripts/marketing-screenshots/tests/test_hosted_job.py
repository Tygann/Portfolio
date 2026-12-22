import unittest
from hosted_job import next_version,website_url,website_urls,apple_identity
class HostedJobTests(unittest.TestCase):
 def test_next_version_only_when_every_existing_version_is_live(self):
  def v(version,state):return {'attributes':{'versionString':version,'appStoreState':state}}
  self.assertEqual(next_version([v('1.2','READY_FOR_DISTRIBUTION'),v('1.2.6','READY_FOR_DISTRIBUTION')]),'1.2.7')
  self.assertIsNone(next_version([v('1.3','PREPARE_FOR_SUBMISSION')]))
  with self.assertRaises(ValueError):next_version([v('1.3','WAITING_FOR_REVIEW')])
  with self.assertRaises(ValueError):next_version([])
 def test_exact_website_target_only(self):
  self.assertEqual(website_url('iwatch','public/iwatch/screens/search-dark.webp','a'*64),'https://tylerkeegan.com/iwatch/screens/search-dark.webp?studio='+'a'*64)
  for p in ['public/renfo/screens/search-dark.webp','public/iwatch/screens/../../secret','public/iwatch/screens/search-dark.png']:
   with self.assertRaises(ValueError):website_url('iwatch',p,'a'*64)

 def test_apple_identity_is_explicit_per_app(self):
  self.assertEqual(apple_identity('iwatch'),('6751505472','com.tyler.iWatch','en-US'))
  self.assertEqual(apple_identity('homestead'),('6771905390','com.tyler.Homestead','en-US'))
  self.assertEqual(apple_identity('renfo'),('6502414968','com.tyler.Renfo','en-US'))
  with self.assertRaises(ValueError):apple_identity('anything-else')

 def test_public_origin_and_confirmed_branded_proxy_paths(self):
  d='a'*64
  self.assertEqual(website_urls('iwatch','public/iwatch/screens/search-dark.webp',d),['https://tylerkeegan.com/iwatch/screens/search-dark.webp?studio='+d])
  self.assertEqual(website_urls('homestead','public/homestead/screens/controls-dark.webp',d),['https://tylerkeegan.com/homestead/screens/controls-dark.webp?studio='+d,'https://homesteadcontrol.com/homestead/screens/controls-dark.webp?studio='+d])
  self.assertEqual(website_urls('renfo','public/renfo/screens/festival-map-dark.webp',d),['https://tylerkeegan.com/renfo/screens/festival-map-dark.webp?studio='+d,'https://renfo.app/renfo/screens/festival-map-dark.webp?studio='+d])

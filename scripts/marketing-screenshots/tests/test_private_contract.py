import hashlib,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from studio import PrivateStudio, validate_capture, configure, build_profiles

class Safety(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory()
  base=Path(self.tmp.name);self.repo=base/'repo'; self.repo.mkdir()
  self.root=base/'private';self.root.mkdir(mode=0o700)
  self.studio=PrivateStudio(self.root,self.repo)
 def tearDown(self): self.tmp.cleanup()
 def test_reject_repository_recursive_symlink_escape_traversal_and_readable_root(self):
  sub=self.repo/'public';sub.mkdir(mode=0o700)
  with self.assertRaises(ValueError):PrivateStudio(sub,self.repo)
  link=self.root/'capture';link.symlink_to(self.repo,target_is_directory=True)
  with self.assertRaises(ValueError):self.studio.inside('capture')
  with self.assertRaises(ValueError):self.studio.inside('../repo/public')
  with self.assertRaises(ValueError):self.studio.inside(sub)
  external_git=self.root.parent/'another-checkout';external_git.mkdir()
  (external_git/'.git').write_text('gitdir: placeholder')
  sibling=external_git/'private';sibling.mkdir(mode=0o700)
  with self.assertRaises(ValueError):PrivateStudio(sibling,self.repo)
  permissive=self.root.parent/'permissive';permissive.mkdir();permissive.chmod(0o755)
  with self.assertRaises(ValueError):PrivateStudio(permissive,self.repo)
 def test_safe_private_output_and_no_overwrite(self):
  out=self.studio.output('demo')
  self.assertEqual(out,self.root.resolve()/'output/demo')
  out.mkdir()
  with self.assertRaises(ValueError):self.studio.output('demo')
  with self.assertRaises(ValueError):self.studio.output('../demo')
 def test_native_proof_rejects_unverified_route_checksum_or_wrong_posture(self):
  captures=self.root/'captures';(captures/'dark').mkdir(parents=True)
  f=captures/'dark/home.png';f.write_bytes(b'native-fingerprint-fixture')
  p=captures/'capture.json'
  meta={'schemaVersion':1,'app':'Homestead','dimensions':[2853,2007],
        'source':{'kind':'mac-native','result':'passed','evidence':'fixture-result'},
        'build':{'baseSHA':'9'*40,'device':'iPhone Duo','orientation':'landscape','posture':'open','osVersion':'27.3','osBuild':'24C64','profile':'duo-inner'},
        'files':{'dark/home.png':{'bytes':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}}}
  contract={'app':'Homestead','pixel_size':[2853,2007],'shots':[{'id':'home'}]}
  def write():p.write_text(json.dumps(meta))
  write();self.assertFalse(validate_capture(captures,contract,'duo-inner'))
  meta['source']['kind']='cloud-preview'
  write()
  with self.assertRaisesRegex(ValueError,'verified native'):validate_capture(captures,contract,'duo-inner')
  meta['source']['kind']='xcode-cloud-native';write()
  with self.assertRaisesRegex(ValueError,'Apple run'):validate_capture(captures,contract,'duo-inner')
  meta['source']['kind']='mac-native';meta['build']['posture']='closed';write()
  with self.assertRaisesRegex(ValueError,'orientation/posture'):validate_capture(captures,contract,'duo-inner')
  meta['build']['posture']='open';write();f.write_bytes(b'tampered')
  with self.assertRaisesRegex(ValueError,'checksum'):validate_capture(captures,contract,'duo-inner')
 def test_all_app_profiles_have_five_same_unique_scenes_and_expected_different_duo_surfaces(self):
  for app in ('iwatch','homestead','renfo'):
   local, comp=build_profiles(app)
   phone=[x['id'] for x in local['iphone']['shots']]
   self.assertEqual(len(set(phone)),5)
   self.assertEqual([x['id'] for x in local['ipad']['shots']],phone)
   self.assertEqual({x['id'] for x in local['duo-inner']['shots']+local['duo-outer']['shots']},set(phone))
   self.assertEqual([x['sources'] for x in comp['galleries'] if x['id']=='duo-mixed'][0].count('duo-inner'),3 if app=='iwatch' else 2)

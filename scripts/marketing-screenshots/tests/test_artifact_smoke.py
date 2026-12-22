import unittest
from artifact_smoke import validate_metadata,check_context,ARTIFACT_ID,FILE_NAME,FILE_SIZE
class ArtifactSmokeTests(unittest.TestCase):
 def test_observed_apple_homestead_filename(self):
  self.assertEqual(FILE_NAME, 'Homestead Build 157 XCResult for Homestead test-without-building on iPad Pro 13-inch (M5) (default runtime).xcresult.zip')
 def test_only_exact_prior_result_artifact(self):
  data={'data':{'id':ARTIFACT_ID,'attributes':{'fileType':'RESULT_BUNDLE','fileName':FILE_NAME,'fileSize':FILE_SIZE,'downloadUrl':'https://cvws.icloud-content.com/signed?secret=testing'}}}
  self.assertEqual(validate_metadata(data)['fileSize'],FILE_SIZE)
  for change in ({'fileName':'wrong.zip'},{'fileSize':5},{'downloadUrl':'https://outside.example/secret'},{'downloadUrl':'https://cvws.icloud-content.com@outside.example/secret'},{'fileType':'ARCHIVE'}):
   with self.assertRaises(ValueError):validate_metadata({'data':{**data['data'],'attributes':{**data['data']['attributes'],**change}}})
 def test_requires_independent_artifact_smoke_never_execute(self):
  env={'GITHUB_REPOSITORY':'Tygann/Portfolio','GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','SMOKE':'true','ARTIFACT_SMOKE':'true','EXECUTE':'false'}
  check_context(env)
  for change in ({'EXECUTE':'true'},{'ARTIFACT_SMOKE':'false'},{'SMOKE':'false'},{'GITHUB_REF':'refs/heads/other'}):
   with self.assertRaises(ValueError):check_context({**env,**change})

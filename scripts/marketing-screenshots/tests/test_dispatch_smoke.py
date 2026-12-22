import unittest
from unittest.mock import Mock,patch
from dispatch_smoke import verify_smoke
class SmokeTests(unittest.TestCase):
 def test_smoke_only_returns_independent_result(self):
  env={'GITHUB_REPOSITORY':'Tygann/Portfolio','GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','SMOKE':'true','EXECUTE':'false','REQUEST_ID':'12345678-1234-4234-9234-123456789abc','GITHUB_RUN_ID':'1234'}
  create=Mock(return_value=True)
  r=verify_smoke(env,create)
  self.assertEqual(r['status'],'verified')
  self.assertEqual(r['runId'],'1234')
  self.assertIn('/studio/smoke/'+env['REQUEST_ID']+'/result.json',create.call_args.args[0])
  self.assertNotIn('approval',create.call_args.args[0])
  for changed in ({'EXECUTE':'true'},{'REQUEST_ID':'a'*64},{'SMOKE':'false'},{'GITHUB_REF':'refs/heads/feature'}):
   create.reset_mock()
   with self.assertRaises(ValueError):verify_smoke({**env,**changed},create)
   create.assert_not_called()

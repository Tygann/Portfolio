import hashlib,json,tempfile,unittest
from pathlib import Path
from review_handoff import fetch_request,download_approved
from review_batch import canonical,digest
from unittest.mock import Mock
class HandoffTests(unittest.TestCase):
 def setUp(self):
    self.files={'App Store/iPhone 18 Pro/01.png':b'photo','Website/Portfolio replacements/iwatch/screens/shows-dark.webp':b'web'}
    self.m={'app':'iwatch','batchId':'a'*64,'schemaVersion':1,'createdAt':'2026-12-22T00:00:00Z','files':[{'path':p,'sha256':digest(d),'bytes':len(d),'kind':'store' if p.startswith('App') else 'website-replacement'} for p,d in self.files.items()]}
    self.sha=digest(canonical(self.m));self.r={'schemaVersion':1,'app':'iwatch','batchId':self.m['batchId'],'manifestSha256':self.sha,'action':'website','status':'queued'}
    self.id=digest(':'.join([self.r['app'],self.r['batchId'],self.sha,self.r['action']]).encode());self.r['requestId']=self.id
 def get(self,p,limit):
    if p.endswith('/requests/'+self.id+'.json'):return canonical(self.r)
    if p.endswith('approval.json'):return canonical({k:self.r[k] for k in ('app','batchId','manifestSha256')})
    if p.endswith('manifest.json'):return canonical(self.m)
    from urllib.parse import unquote
    return self.files[unquote(p.split('/files/')[1])]
 def test_only_delivery_inputs_materialized(self):
    with tempfile.TemporaryDirectory() as tmp:
      dst=Path(tmp)
      manifest=download_approved(self.get,self.id,dst,'website')
      self.assertEqual(digest(manifest.read_bytes()),self.sha)
      self.assertTrue((dst/list(self.files)[1]).exists())
      self.assertFalse((dst/list(self.files)[0]).exists())
 def test_no_approval_or_wrong_action(self):
    with tempfile.TemporaryDirectory() as tmp:
      with self.assertRaises(ValueError):download_approved(self.get,self.id,Path(tmp),'appstore')
      def wrong(p,l):
        return b'{}' if p.endswith('approval.json') else self.get(p,l)
      with self.assertRaises(ValueError):download_approved(wrong,self.id,Path(tmp),'website')
 def test_bad_digest_is_not_materialized(self):
    with tempfile.TemporaryDirectory() as tmp:
      def tampered(p,l):return b'bad' if '/files/' in p else self.get(p,l)
      with self.assertRaises(ValueError):download_approved(tampered,self.id,Path(tmp),'website')
      self.assertFalse((Path(tmp)/list(self.files)[1]).exists())

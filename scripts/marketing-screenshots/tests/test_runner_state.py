import json,unittest
from runner_state import request_identity,load_request,claim,finish,result_path
from review_batch import digest
class RunnerStateTests(unittest.TestCase):
 def setUp(self):
  self.objects={}; self.app='iwatch'; self.batch='a'*64; self.sha='b'*64
  self.id=digest(':'.join([self.app,self.batch,self.sha,'website']).encode())
  self.r={'schemaVersion':1,'requestId':self.id,'app':self.app,'batchId':self.batch,'manifestSha256':self.sha,'action':'website','status':'queued'}
  self.objects['/marketing-fixtures/studio/requests/'+self.id+'.json']=json.dumps(self.r).encode()
 def read(self,path,limit):
  data=self.objects[path]
  if len(data)>limit:raise ValueError('oversize')
  return data
 def create(self,path,body):
  if path in self.objects:return False
  self.objects[path]=body;return True
 def test_load_only_owner_queued_exact_request(self):
  self.assertEqual(load_request(self.read,self.id),self.r)
  self.r['action']='appstore'; self.objects['/marketing-fixtures/studio/requests/'+self.id+'.json']=json.dumps(self.r).encode()
  with self.assertRaises(ValueError):load_request(self.read,self.id)
 def test_claim_and_terminal_outcome_are_immutable(self):
  self.assertTrue(claim(self.create,self.r,'123'))
  self.assertFalse(claim(self.create,self.r,'456'))
  self.assertTrue(finish(self.create,self.r,'123','complete'))
  self.assertFalse(finish(self.create,self.r,'456','failed'))
  self.assertEqual(json.loads(self.objects[result_path(self.id,'terminal')])['status'],'complete')
 def test_apple_claim_binds_exact_manifest_and_target(self):
  self.r['action']='appstore';self.r['requestId']=digest(':'.join([self.app,self.batch,self.sha,'appstore']).encode())
  plan={'batchId':self.batch,'status':'planned','versionId':'v1','localeId':'loc1','proposedVersion':None}
  self.assertTrue(claim(self.create,self.r,'123',apple_plan=plan))
  saved=json.loads(self.objects[result_path(self.r['requestId'],'claim')])
  self.assertEqual(saved['applePlan'],plan)
  self.assertEqual(saved['manifestSha256'],self.sha)
  self.assertFalse(claim(self.create,self.r,'456',apple_plan={**plan,'versionId':'v2'}))
  with self.assertRaises(ValueError):claim(self.create,self.r,'123',apple_plan={**plan,'batchId':'c'*64})
 def test_capture_requires_uuid_and_no_delivery_fields(self):
  ident='12345678-1234-4234-9234-123456789abc'
  capture={'schemaVersion':1,'requestId':ident,'app':'homestead','action':'capture','status':'queued'}
  self.assertTrue(request_identity(capture));capture['batchId']=self.batch
  self.assertFalse(request_identity(capture));capture['requestId']=self.id
  self.assertFalse(request_identity(capture))

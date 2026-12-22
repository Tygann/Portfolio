import json,tempfile,unittest
from pathlib import Path
from verify_private_batches import materialize_website
from review_batch import digest,canonical,object_path
class PrivateBatchTests(unittest.TestCase):
 def test_materializes_only_exact_website_images_and_rejects_bad_hash(self):
  app='iwatch';batch='a'*64;payload=b'image';path='Website/Portfolio replacements/iwatch/screens/search-dark.webp'
  m={'schemaVersion':1,'app':app,'batchId':batch,'files':[{'kind':'website-replacement','path':path,'sha256':digest(payload),'bytes':len(payload)},{'kind':'store','path':'do-not-read.png'}]}
  raw=canonical(m);calls=[]
  def read(k,limit):
   calls.append(k)
   if k==object_path(app,batch):return raw
   if k==object_path(app,batch,path):return payload
   raise AssertionError('unexpected read')
  with tempfile.TemporaryDirectory() as t:
   p=Path(t)
   with self.assertRaises(ValueError):materialize_website(read,app,batch,'b'*64,p)
   materialize_website(read,app,batch,digest(raw),p)
   self.assertEqual((p/path).read_bytes(),payload)
   self.assertNotIn(object_path(app,batch,'do-not-read.png'),calls)

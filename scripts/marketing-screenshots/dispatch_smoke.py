"""Verify hosted dispatch and scoped R2 write/readback independently of delivery."""
import os,re
from datetime import datetime,timezone
from review_batch import BUCKET,canonical
from runner_state import UUID
from hosted_job import r2_transport
def verify_smoke(env,create):
 rid=env.get('REQUEST_ID','');run=env.get('GITHUB_RUN_ID','')
 if env.get('GITHUB_REPOSITORY')!='Tygann/Portfolio' or env.get('GITHUB_REF')!='refs/heads/main' or env.get('GITHUB_EVENT_NAME')!='workflow_dispatch' or env.get('SMOKE')!='true' or env.get('EXECUTE')!='false' or not UUID.fullmatch(rid) or not re.fullmatch(r'[0-9]{1,30}',run):
  raise ValueError('Smoke must be an independent verify-only main dispatch')
 result={'schemaVersion':1,'requestId':rid,'runId':run,'status':'verified','updatedAt':datetime.now(timezone.utc).isoformat()}
 if not create(f'/{BUCKET}/studio/smoke/{rid}/result.json',canonical(result)):
  raise ValueError('Smoke result already exists; use a new smoke UUID')
 return result
if __name__=='__main__':
 _,create=r2_transport();verify_smoke(os.environ,create);print('Verified independent dispatch and private state write/readback. No delivery or Apple action was attempted.')

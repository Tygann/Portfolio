"""Immutable private job claim and verified outcome records."""
from datetime import datetime,timezone
import json,re
from review_batch import APPS,BUCKET,HEX,digest,canonical
UUID=re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}')

def request_identity(record):
 if not isinstance(record,dict) or record.get('schemaVersion')!=1 or record.get('app') not in APPS or record.get('status')!='queued':return False
 rid=record.get('requestId','')
 if not isinstance(rid,str):return False
 if record.get('action')=='capture':
  return UUID.fullmatch(rid) is not None and not any(k in record for k in ('batchId','manifestSha256'))
 if record.get('action') not in ('website','appstore'):return False
 for k in ('batchId','manifestSha256'):
  if not isinstance(record.get(k),str) or not HEX.fullmatch(record[k]):return False
 return HEX.fullmatch(rid) is not None and digest(':'.join([record['app'],record['batchId'],record['manifestSha256'],record['action']]).encode())==rid

def load_request(read,rid):
 if not isinstance(rid,str) or not (HEX.fullmatch(rid) or UUID.fullmatch(rid)):raise ValueError('Invalid private request ID')
 record=json.loads(read(f'/{BUCKET}/studio/requests/{rid}.json',16384))
 if not request_identity(record) or record['requestId']!=rid:raise ValueError('Request is not an exact owner queued action')
 return record

def result_path(rid,phase):
 if not isinstance(rid,str) or not (HEX.fullmatch(rid) or UUID.fullmatch(rid)) or phase not in ('claim','terminal'):raise ValueError('Invalid result path')
 return f'/{BUCKET}/studio/results/{rid}/{phase}.json'

def _record(record,run_id,status):
 if not request_identity(record) or not isinstance(run_id,str) or not re.fullmatch(r'[0-9]{1,30}',run_id):raise ValueError('Invalid request or hosted run')
 return {'schemaVersion':1,'requestId':record['requestId'],'app':record['app'],'action':record['action'],'status':status,'runId':run_id,'updatedAt':datetime.now(timezone.utc).isoformat()}

def claim(create,record,run_id,apple_plan=None):
 value=_record(record,run_id,'running')
 if apple_plan is not None:
  if record['action']!='appstore' or apple_plan.get('batchId')!=record['batchId'] or apple_plan.get('status')!='planned':raise ValueError('Invalid App Store plan binding')
  value.update({'batchId':record['batchId'],'manifestSha256':record['manifestSha256'],'applePlan':apple_plan})
 return create(result_path(record['requestId'],'claim'),canonical(value))

def finish(create,record,run_id,status,recovery_run_id=None):
 if status not in ('complete','failed','blocked'):raise ValueError('Invalid terminal status')
 value=_record(record,run_id,status)
 if recovery_run_id is not None:
  if record['action']!='capture' or recovery_run_id==run_id or not re.fullmatch(r'[0-9]{1,30}',recovery_run_id):raise ValueError('Invalid recovery run identity')
  value['recoveryRunId']=recovery_run_id
 return create(result_path(record['requestId'],'terminal'),canonical(value))

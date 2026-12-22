"""Hosted delivery entrypoint. Never submit or release an app build."""
import argparse,json,os,re,subprocess,tempfile,time
from pathlib import Path
from urllib.error import HTTPError,URLError
from urllib.parse import quote,urlencode
from urllib.request import Request,build_opener
from review_batch import request,NoRedirect,digest,HEX
from review_handoff import download_approved
from runner_state import load_request,claim,finish
from website_delivery import plan as website_plan,apply as website_apply,git,EXPECTED
from appstore_delivery import APIClient,load_batch,stage,EDITABLE,LIVE

def next_version(versions):
 states=[v['attributes']['appStoreState'] for v in versions]
 if any(s in EDITABLE for s in states):return None
 if not states or any(s not in LIVE for s in states):raise ValueError('No editable draft; another App Store version is locked')
 numbers=[]
 for v in versions:
  s=v['attributes']['versionString']
  if not re.fullmatch(r'\d+(?:\.\d+){1,2}',s):raise ValueError('Unexpected version format')
  a=tuple(map(int,s.split('.')));numbers.append(a+(0,)*(3-len(a)))
 major,minor,patch=max(numbers)
 return f'{major}.{minor}.{patch+1}'

def website_url(app,path,sha):
 if app not in EXPECTED or not HEX.fullmatch(sha):raise ValueError('Invalid website app or digest')
 prefix=f'public/{app}/screens/'
 if not path.startswith(prefix) or path[len(prefix):] not in EXPECTED[app]:raise ValueError('Unapproved website target')
 return 'https://tylerkeegan.com/'+quote(path.removeprefix('public/'),safe='/')+'?studio='+sha

def website_urls(app,path,sha):
 url=website_url(app,path,sha)
 # Both branded Workers explicitly proxy their screenshot paths to Portfolio.
 # iWatch's canonical marketing origin is Portfolio; do not guess extra domains.
 public={'homestead':'https://homesteadcontrol.com','renfo':'https://renfo.app'}.get(app)
 return [url,url.replace('https://tylerkeegan.com',public,1)] if public else [url]

def verify_website(delivery):
 opener=build_opener(NoRedirect())
 pending={url:(item.size,item.sha256) for item in delivery.replacements
  for url in website_urls(delivery.app,item.target.relative_to(delivery.repo).as_posix(),item.sha256)}
 deadline=time.monotonic()+300
 while pending and time.monotonic()<deadline:
  for url,(size,sha) in list(pending.items()):
   remaining=deadline-time.monotonic()
   if remaining<=0:break
   try:
    with opener.open(Request(url,headers={'Accept-Encoding':'identity','Cache-Control':'no-cache'}),timeout=min(15,remaining)) as response:data=response.read(size+1)
    if len(data)==size and digest(data)==sha:pending.pop(url)
   except (HTTPError,URLError,TimeoutError,ValueError):pass
  if pending and time.monotonic()<deadline:time.sleep(min(10,deadline-time.monotonic()))
 if pending:raise TimeoutError('Website deployment or branded proxy was not verified; do not retry publishing automatically')

def publish_website(delivery,sha,base):
 website_apply(delivery,sha)
 repo=delivery.repo
 if git(repo,'status','--porcelain'):
  subprocess.run(['git','-C',str(repo),'add','-u'],check=True)
  subprocess.run(['git','-C',str(repo),'-c','user.name=Screenshot Studio','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com','commit','-m',f'Update {delivery.app} approved marketing screenshots'],check=True)
  subprocess.run(['git','-C',str(repo),'fetch','origin','main'],check=True)
  if git(repo,'rev-parse','origin/main')!=base:raise ValueError('Main advanced after verification; replan')
  subprocess.run(['git','-C',str(repo),'push','origin','HEAD:refs/heads/main'],check=True)
 verify_website(delivery)

def apple_client():
 # Short-lived JWT created by the protected workflow, never stored in source or request JSON.
 return APIClient(os.environ.get('ASC_JWT',''))

def apple_identity(app):
 config=json.loads(Path(__file__).with_name('asc-apps.json').read_text())
 if config.get('schemaVersion')!=1 or app not in config.get('apps',{}):raise ValueError('App Store app identity not configured')
 r=config['apps'][app]
 if not r['appId'].isdigit() or not re.fullmatch(r'[A-Za-z0-9]+(?:\.[A-Za-z0-9-]+)+',r['bundleId']) or r['locale']!='en-US':raise ValueError('App Store app identity is invalid')
 return r['appId'],r['bundleId'],r['locale']

def apple_plan(record,batch_dir,approved_plan=None):
 app=record['app'];appid,bundle,locale=apple_identity(app)
 client=apple_client()
 versions=client.list(f'/v1/apps/{appid}/appStoreVersions?'+urlencode({'filter[platform]':'IOS'}))
 new_version=next_version(versions) if approved_plan is None else approved_plan['proposedVersion']
 files=load_batch(batch_dir,batch_dir/'manifest.json',record['manifestSha256'],record['batchId'],app)
 return stage(client,files,appid,bundle,locale,record['batchId'],approved_plan is not None,new_version,approved_plan)

def r2_transport():
 key=os.environ.pop('MARKETING_R2_WRITER_ACCESS_KEY_ID','');secret=os.environ.pop('MARKETING_R2_WRITER_SECRET_ACCESS_KEY','')
 opener=build_opener(NoRedirect())
 def read(path,limit):
  with opener.open(request(path,key,secret),timeout=120) as response:data=response.read(limit+1)
  if len(data)>limit:raise ValueError('Private object exceeds expected length')
  return data
 def create(path,data):
  try:
   with opener.open(request(path,key,secret,data),timeout=120) as response:response.read(1024)
  except HTTPError as e:
   if e.code==412:return False
   raise
  if read(path,len(data))!=data:raise ValueError('Private state write did not verify')
  return True
 return read,create

def main():
 p=argparse.ArgumentParser();p.add_argument('request_id');p.add_argument('--repo',type=Path,required=True);p.add_argument('--execute',action='store_true');p.add_argument('--inspect',action='store_true');args=p.parse_args()
 if os.environ.get('GITHUB_REPOSITORY')!='Tygann/Portfolio' or os.environ.get('GITHUB_EVENT_NAME')!='workflow_dispatch' or os.environ.get('GITHUB_REF')!='refs/heads/main':raise ValueError('Hosted runner must execute from Portfolio main via explicit workflow dispatch')
 run_id=os.environ.get('GITHUB_RUN_ID','');read,create=r2_transport();record=load_request(read,args.request_id);repo=args.repo.resolve(strict=True)
 if args.inspect:
  if args.execute:raise ValueError('Inspect and execute are mutually exclusive')
  print(record['action']);return
 # Capture dispatch is intentionally not enabled until the Apple artifact and rendering path is verified.
 if record['action']=='capture':raise ValueError('Fresh hosted capture integration has not been enabled')
 with tempfile.TemporaryDirectory(prefix='private-studio-',dir=os.environ.get('RUNNER_TEMP')) as temp:
  root=Path(temp);download_approved(read,args.request_id,root,record['action'])
  if record['action']=='website':
   base=git(repo,'rev-parse','HEAD')
   delivery=website_plan(root,root/'manifest.json',repo,'Severance' if record['app']=='iwatch' else None)
   if not args.execute:print('Verified website plan; no delivery attempted.');return
   if not claim(create,record,run_id):raise ValueError('Request already claimed')
   try:
    subprocess.run(['git','-C',str(repo),'switch','-c','studio-delivery-'+record['requestId'][:16]],check=True)
    publish_website(delivery,record['manifestSha256'],base)
   except BaseException:finish(create,record,run_id,'failed');raise
  else:
   if not args.execute:apple_plan(record,root);print('Verified App Store plan; no upload attempted.');return
   plan=apple_plan(record,root)
   if not claim(create,record,run_id,apple_plan=plan):raise ValueError('Request already claimed')
   try:
    result=apple_plan(record,root,plan)
    if result.get('status')!='staged_not_submitted':raise ValueError('Apple staging not verified')
   except BaseException:finish(create,record,run_id,'failed');raise
  if not finish(create,record,run_id,'complete'):raise ValueError('Hosted completion could not be recorded')
  print('Approved delivery verified; no app build submitted or released.')
if __name__=='__main__':main()

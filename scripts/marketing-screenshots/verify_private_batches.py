"""Verify already-approved website files privately; no commit, push or publication."""
from pathlib import Path
import argparse,json,os,tempfile
from review_batch import object_path,digest,HEX
from hosted_job import r2_transport
from website_delivery import plan,checked_bytes,CHECKS,run_check,git
BASELINES={
 'iwatch':('f4532b9d95d54a8dfe093fb98a245583654b4984d618499a61ca91acc00acbfb','c2fb8b858f368d15e9449c3a0ed1685961456201909be02d4c935dbfe5babcdc'),
 'homestead':('a6f2fabfdbe2751c1e5cf820f06f21f179f5679a309f8a399575a7673874fe92','ab8a61e7590c5469fd4b689e74205e0eae327881dde14ecd2f04467d91a3e365'),
 'renfo':('d412303475ccde4a2fbe17ed86de12d549ea9872febf8aee4fa59625f529c7d8','34b46882a4d080f1cb4e5da2ac00c58a2179430f049abaa02c9872f64aa27d64')
}

def materialize_website(read,app,batch,sha,dst):
 data=read(object_path(app,batch),1024*1024)
 if digest(data)!=sha:raise ValueError('Approved manifest does not match')
 m=json.loads(data)
 if (m.get('schemaVersion'),m.get('app'),m.get('batchId'))!=(1,app,batch):raise ValueError('Unexpected batch')
 seen=set()
 for f in m.get('files',[]):
  if f.get('kind')!='website-replacement':continue
  path=f['path'];key=object_path(app,batch,path)
  if path in seen or not HEX.fullmatch(f['sha256']) or type(f['bytes']) is not int or not 0<f['bytes']<=40*1024*1024:raise ValueError('Invalid website entry')
  seen.add(path);blob=read(key,f['bytes'])
  if len(blob)!=f['bytes'] or digest(blob)!=f['sha256']:raise ValueError('Invalid website bytes')
  target=dst/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(blob)
 (dst/'manifest.json').write_bytes(data)

def main():
 p=argparse.ArgumentParser();p.add_argument('--repo',type=Path,required=True);a=p.parse_args();repo=a.repo.resolve(strict=True)
 if git(repo,'status','--porcelain'):raise ValueError('Require clean temporary checkout')
 read,_=r2_transport();expected=set()
 with tempfile.TemporaryDirectory(prefix='private-batch-verification-',dir=os.environ.get('RUNNER_TEMP')) as t:
  for app,(batch,sha) in BASELINES.items():
   root=Path(t)/app;root.mkdir()
   materialize_website(read,app,batch,sha,root)
   d=plan(root,root/'manifest.json',repo,'Severance' if app=='iwatch' else None)
   for item in d.replacements:
    value=checked_bytes(item)
    if value!=item.target.read_bytes():expected.add(item.target.relative_to(repo).as_posix());item.target.write_bytes(value)
   if d.page and d.previous_page!=d.next_page:expected.add(d.page.relative_to(repo).as_posix());d.page.write_bytes(d.next_page)
   print(f'{app}: {len(d.replacements)} exact approved website files verified')
  if set(git(repo,'diff','--name-only').splitlines())!=expected:raise ValueError('Unexpected website changes')
  for check in CHECKS:run_check(repo,check)
  if set(git(repo,'diff','--name-only').splitlines())!=expected or git(repo,'ls-files','--others','--exclude-standard'):raise ValueError('Checks modified unexpected files')
  print('All three website batches passed complete site checks. No publication.')
if __name__=='__main__':main()

"""Materialize only the inputs required by an explicitly queued, owner-approved delivery."""
import argparse,json,os,re
from pathlib import Path
from urllib.request import build_opener
from review_batch import BUCKET,APPS,HEX,MAX_BYTES,canonical,digest,object_path,request,NoRedirect
from urllib.parse import quote

def fetch_request(read,id):
    if not HEX.fullmatch(id):raise ValueError('Invalid delivery request ID')
    r=json.loads(read(f'/{BUCKET}/studio/requests/{id}.json',16384))
    if r.get('schemaVersion')!=1 or r.get('requestId')!=id or r.get('app') not in APPS or r.get('action') not in ('website','appstore') or r.get('status')!='queued':raise ValueError('Not a queued delivery request')
    batch,sha=r.get('batchId'),r.get('manifestSha256')
    if not isinstance(batch,str) or not HEX.fullmatch(batch) or not isinstance(sha,str) or not HEX.fullmatch(sha):raise ValueError('Invalid request hashes')
    if digest(':'.join([r['app'],batch,sha,r['action']]).encode())!=id:raise ValueError('Request identity mismatch')
    return r

def download_approved(read,id,dst,action):
    r=fetch_request(read,id)
    if r['action']!=action:raise ValueError('Wrong delivery action')
    app,batch,sha=r['app'],r['batchId'],r['manifestSha256']
    approval=json.loads(read(f'/{BUCKET}/studio/state/{app}/{batch}/approval.json',16384))
    if any(approval.get(k)!=r[k] for k in ('app','batchId','manifestSha256')):raise ValueError('No approval for exact manifest')
    data=read(object_path(app,batch),1024*1024)
    if digest(data)!=sha:raise ValueError('Manifest digest mismatch')
    m=json.loads(data)
    if m.get('app')!=app or m.get('batchId')!=batch or m.get('schemaVersion')!=1:raise ValueError('Manifest identity mismatch')
    if not dst.is_dir() or dst.is_symlink() or any(dst.iterdir()):raise ValueError('Require empty private directory')
    kind='store' if action=='appstore' else 'website-replacement';seen=set()
    files=m.get('files')
    if not isinstance(files,list) or len(files)>200:raise ValueError('Invalid manifest')
    for f in files:
        if f.get('kind')!=kind:continue
        path=f.get('path');key=object_path(app,batch,path)
        if path in seen or not isinstance(f.get('bytes'),int) or not 0<f['bytes']<=MAX_BYTES or not HEX.fullmatch(f.get('sha256','')):raise ValueError('Invalid file record')
        seen.add(path)
        raw=read(key,f['bytes'])
        if len(raw)!=f['bytes'] or digest(raw)!=f['sha256']:raise ValueError('Asset hash mismatch')
        target=dst/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(raw)
    if not seen:raise ValueError('No delivery inputs')
    dest=dst/'manifest.json';dest.write_bytes(data);return dest

def main():
    p=argparse.ArgumentParser(description='Download exact approved inputs only; never publish')
    p.add_argument('action',choices=['website','appstore']);p.add_argument('request_id');p.add_argument('destination',type=Path);a=p.parse_args()
    key=os.environ.pop('MARKETING_R2_WRITER_ACCESS_KEY_ID','');secret=os.environ.pop('MARKETING_R2_WRITER_SECRET_ACCESS_KEY','');transport=build_opener(NoRedirect())
    def read(path,limit):
        with transport.open(request(path,key,secret),timeout=120) as response:
            data=response.read(limit+1)
        if len(data)>limit:raise ValueError('Object exceeds expected size')
        return data
    try:
        manifest=download_approved(read,a.request_id,a.destination,a.action)
        print(f'Prepared verified {a.action} delivery inputs: {digest(manifest.read_bytes())}')
    except Exception:p.exit(65,'Private request or file validation failed. No delivery attempted.\n')
if __name__=='__main__':main()

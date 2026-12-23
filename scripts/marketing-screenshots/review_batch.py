"""Immutable screenshot review-batch handoff. Never deploys, submits or selects builds.

Exports only reviewed marketing images and ordered ZIPs. Native evidence,
fixtures, account data and credentials are excluded by construction.
"""
import argparse, hashlib, hmac, json, os, re, zipfile
from pathlib import Path
from datetime import datetime,timezone
from urllib.parse import quote
from urllib.request import Request,build_opener
from urllib.error import HTTPError
from PIL import Image
from fixture_transport import HOST,BUCKET,NoRedirect
APPS={'iwatch':'iWatch','homestead':'Homestead','renfo':'Renfo'}
GALLERIES={'iPhone 18 Pro':('iphone',{(1206,2622)}),'iPhone Duo':('duo',{(1398,2034),(2853,2007)}),'iPad Pro 13-inch M5':('ipad',{(2752,2064)})}
HEX=re.compile(r'[a-f0-9]{64}')
MAX_BYTES=64*1024*1024

def canonical(obj):
    return json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def digest(data):return hashlib.sha256(data).hexdigest()
def localfile(root,path):
    p=Path(path)
    if p.is_absolute() or not path or '\\' in path or any(x in ('','.','..') for x in path.split('/')) or any(ord(x)<32 for x in path):raise ValueError('Invalid relative file path')
    target=root/p
    if not root.is_dir() or root.is_symlink() or any((root.joinpath(*p.parts[:i])).is_symlink() for i in range(1,len(p.parts)+1)) or not target.is_file() or not target.resolve().is_relative_to(root.resolve()):raise ValueError('Expected regular file inside batch')
    return target
def file_entry(root,p,kind,**extra):
    rel=p.relative_to(root).as_posix();p=localfile(root,rel);size=p.stat().st_size
    if not 0<size<=MAX_BYTES:raise ValueError('Invalid file size')
    return dict(path=rel,sha256=digest(p.read_bytes()),bytes=size,kind=kind,**extra)
def build_manifest(root,app,created):
    if app not in APPS or not created.endswith('Z'):raise ValueError('Unknown app or timestamp')
    datetime.fromisoformat(created.replace('Z','+00:00'))
    files=[]
    for folder,(gallery,dims) in GALLERIES.items():
        paths=sorted((root/'App Store'/folder).glob('*.png'))
        if len(paths)!=5:raise ValueError('Expected five ordered store graphics per gallery')
        for index,p in enumerate(paths,1):
            if not re.match(rf'{index:02d}[-_. ]',p.name):raise ValueError('Missing store ordering')
            with Image.open(localfile(root,p.relative_to(root).as_posix())) as im:
                if im.format!='PNG' or im.size not in dims:raise ValueError('Unexpected store image size')
                im.verify()
            files.append(file_entry(root,p,'store',gallery=gallery,order=index))
    responsive=sorted((root/'Website'/'Responsive exports').rglob('*.webp'))
    replacements=sorted((root/'Website'/'Portfolio replacements'/app/'screens').glob('*.webp'))
    if len(responsive)!=30 or len(replacements)!=(8 if app=='renfo' else 10):raise ValueError('Unexpected website export counts')
    for kind,paths in [('website-responsive',responsive),('website-replacement',replacements)]:
        for p in paths:
            with Image.open(localfile(root,p.relative_to(root).as_posix())) as im:
                if im.format!='WEBP':raise ValueError('Unexpected website format')
                im.verify()
            files.append(file_entry(root,p,kind))
    for category in ('App-Store','Website'):
        p=root/f'{APPS[app]}-{category}-Comparison.jpg'
        with Image.open(localfile(root,p.relative_to(root).as_posix())) as im:
            if im.format!='JPEG':raise ValueError('Expected JPEG comparison')
            im.verify()
        files.append(file_entry(root,p,'comparison'))
    zips=sorted(root.glob(f'{APPS[app]}-*.zip'))
    if len(zips)!=4:raise ValueError('Expected four ordered ZIP archives')
    for p in zips:
        with zipfile.ZipFile(localfile(root,p.relative_to(root).as_posix())) as archive:
            if archive.testzip() is not None:raise ValueError('ZIP integrity failed')
        files.append(file_entry(root,p,'zip'))
    m={'schemaVersion':1,'app':app,'createdAt':created,'files':files}
    m['batchId']=digest(canonical(m))
    return m
def verify_batch(root,m):
    try:expected=build_manifest(root,m['app'],m['createdAt'])
    except (OSError,ValueError,zipfile.BadZipFile) as e:raise ValueError('Batch validation failed') from e
    if canonical(expected)!=canonical(m):raise ValueError('Batch contents or digests changed')
def object_path(app,batch,rel=None):
    if app not in APPS or not HEX.fullmatch(batch):raise ValueError('Invalid batch identity')
    prefix=f'/{BUCKET}/studio/batches/{app}/{batch}/'
    if rel is None:return prefix+'manifest.json'
    if not rel or '\\' in rel or any(x in ('','.','..') for x in rel.split('/')) or any(ord(x)<32 for x in rel):raise ValueError('Invalid object path')
    return prefix+'files/'+quote(rel,safe='/~')
def request(path,key,secret,payload=None):
    rid=r'(?:[a-f0-9]{64}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})'
    allowed=path.startswith(f'/{BUCKET}/studio/batches/') or re.fullmatch(rf'/{BUCKET}/studio/results/{rid}/(?:claim|terminal)\.json',path) or (payload is None and (re.fullmatch(rf'/{BUCKET}/studio/requests/{rid}\.json',path) or re.fullmatch(rf'/{BUCKET}/studio/state/(iwatch|homestead|renfo)/[a-f0-9]{{64}}/approval\.json',path)))
    capture=r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}'
    allowed=allowed or re.fullmatch(rf'/{BUCKET}/studio/smoke/{capture}/result\.json',path) or re.fullmatch(rf'/{BUCKET}/studio/captures/{capture}/(?:started-[0-5]\.json|config-ref\.json|ready\.json|recovery\.json|recovery-after-[0-9]{{1,30}}\.json|native/manifest\.json|native/(?:iphone|duo-outer|duo-inner|ipad)/(?:capture\.json|(?:dark|light)/[a-z-]+\.png))',path) or re.fullmatch(rf'/{BUCKET}/studio/resources/[a-f0-9]{{64}}\.zip',path)
    apple_run=r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}'
    allowed=allowed or re.fullmatch(rf'/{BUCKET}/studio/preflight/{capture}/result\.json',path)
    allowed=allowed or (payload is None and path==f'/{BUCKET}/studio/preflight/current-source.json')
    allowed=allowed or re.fullmatch(rf'/{BUCKET}/studio/leases/{apple_run}\.json',path) or re.fullmatch(rf'/{BUCKET}/studio/captures/{capture}/(?:apple-native/{apple_run}\.zip|receipts/{apple_run}\.json)',path) or re.fullmatch(rf'/{BUCKET}/studio/native-proof/{capture}/(?:claim|started|result)\.json',path)
    if not allowed or not re.fullmatch(r'[a-zA-Z0-9]{32}',key) or not re.fullmatch(r'[a-zA-Z0-9]{64}',secret):raise ValueError('Invalid scoped credentials or path')
    now=datetime.now(timezone.utc);date=now.strftime('%Y%m%d');stamp=now.strftime('%Y%m%dT%H%M%SZ');scope=f'{date}/auto/s3/aws4_request';method='GET' if payload is None else 'PUT';body=digest(payload or b'')
    h={'host':HOST,'x-amz-content-sha256':body,'x-amz-date':stamp}
    if payload is not None:h['if-none-match']='*'
    sorted_keys=sorted(h);signed=';'.join(sorted_keys);canon='\n'.join([method,path,'',''.join(f'{k}:{h[k]}\n' for k in sorted_keys),signed,body])
    sigkey=('AWS4'+secret).encode()
    for item in (date,'auto','s3','aws4_request'):sigkey=hmac.digest(sigkey,item.encode(),'sha256')
    signature=hmac.new(sigkey,('\n'.join(['AWS4-HMAC-SHA256',stamp,scope,digest(canon.encode())])).encode(),'sha256').hexdigest()
    h['Authorization']=f'AWS4-HMAC-SHA256 Credential={key}/{scope}, SignedHeaders={signed}, Signature={signature}'
    return Request('https://'+HOST+path,data=payload,method=method,headers=h)
def upload_verified(root,m,key,secret):
    verify_batch(root,m);transport=build_opener(NoRedirect())
    def put_readback(path,data):
        try:
            with transport.open(request(path,key,secret,data),timeout=120) as response:response.read(1024)
        except HTTPError as e:
            if e.code!=412:raise
        with transport.open(request(path,key,secret),timeout=120) as response:observed=response.read(len(data)+1)
        if not hmac.compare_digest(digest(observed),digest(data)):raise ValueError('Object read-back differs')
    for f in m['files']:
        p=localfile(root,f['path']);data=p.read_bytes()
        if digest(data)!=f['sha256']:raise ValueError('Batch file changed mid-transfer')
        put_readback(object_path(m['app'],m['batchId'],f['path']),data)
    # The manifest is the final commit marker; no partial upload appears in studio.
    data=canonical(m);put_readback(object_path(m['app'],m['batchId']),data)
def main():
    p=argparse.ArgumentParser();p.add_argument('app',choices=APPS);p.add_argument('batch_dir',type=Path);p.add_argument('--created-at',required=True);p.add_argument('--manifest-out',type=Path,required=True);p.add_argument('--upload',action='store_true');p.add_argument('--expected-manifest-sha256');a=p.parse_args()
    try:
        m=build_manifest(a.batch_dir,a.app,a.created_at);d=canonical(m);actual=digest(d)
        if a.upload:
            if not a.expected_manifest_sha256 or not hmac.compare_digest(a.expected_manifest_sha256,actual):raise ValueError('Upload requires pinned manifest SHA')
            upload_verified(a.batch_dir,m,os.environ.pop('MARKETING_R2_WRITER_ACCESS_KEY_ID',''),os.environ.pop('MARKETING_R2_WRITER_SECRET_ACCESS_KEY',''))
        a.manifest_out.write_bytes(d);print(f'{a.app} {m["batchId"]} {actual} ({len(m["files"])} verified files)')
    except Exception:p.exit(65,'Review batch validation or private transfer failed. No unverified batch was published.\n')
if __name__=='__main__':main()

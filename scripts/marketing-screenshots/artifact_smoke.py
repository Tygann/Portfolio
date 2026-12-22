"""Read-only compatibility check for one pinned historical native test result."""
import json,os,subprocess,tempfile
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image,UnidentifiedImageError
from xcode_capture import CloudClient,token_factory,unpack_result,require
ARTIFACT_ID='c18ef9c5-715d-48e1-a027-c1d2362f95f2'
FILE_NAME='Homestead Build 157 XCResult for Homestead test-without-building on iPad Pro 13-inch (M5) (default runtime).xcresult.zip'
FILE_SIZE=5614123
HOST='cvws.icloud-content.com'
XCODE='/Applications/Xcode_26.6.app/Contents/Developer'
TOOL=XCODE+'/usr/bin/xcresulttool'

def check_context(env):
 require(env.get('GITHUB_REPOSITORY')=='Tygann/Portfolio' and env.get('GITHUB_REF')=='refs/heads/main' and env.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and env.get('SMOKE')=='true' and env.get('ARTIFACT_SMOKE')=='true' and env.get('EXECUTE')=='false','Historical artifact probe is verify-only')

def validate_metadata(response):
 obj=response['data']; a=obj['attributes']
 require(obj['id']==ARTIFACT_ID and a['fileType']=='RESULT_BUNDLE' and a['fileName']==FILE_NAME and a['fileSize']==FILE_SIZE,'Historical artifact identity or size does not match')
 u=urlparse(a['downloadUrl'])
 require(u.scheme=='https' and u.hostname==HOST and not u.username and not u.password and u.port in (None,443) and not u.fragment,'Unexpected historical artifact host')
 return a

def check_artifact(client):
 a=validate_metadata(client.req('GET','/v1/ciArtifacts/'+ARTIFACT_ID))
 with tempfile.TemporaryDirectory(prefix='private-xcresult-smoke-',dir=os.environ.get('RUNNER_TEMP')) as td:
  root=Path(td)
  client.download(a['downloadUrl'],root/'result.zip',FILE_SIZE,{HOST})
  result=unpack_result(root/'result.zip',root/'unpacked')
  env={**os.environ,'DEVELOPER_DIR':XCODE}
  summary=subprocess.run([TOOL,'get','test-results','summary','--path',str(result),'--format','json'],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env)
  parsed=json.loads(summary.stdout)
  require(parsed.get('failedTests')==0 and type(parsed.get('passedTests')) is int and parsed['passedTests']>0,'Historical test summary did not confirm success')
  attachments=root/'attachments'
  subprocess.run([TOOL,'export','attachments','--path',str(result),'--output-path',str(attachments)],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env)
  png=0; native=0; dimensions={}
  for p in attachments.rglob('*'):
   if p.is_symlink():raise ValueError('Unexpected link in exported attachments')
   if not p.is_file():continue
   try:
    with Image.open(p) as im:
     if im.format!='PNG':continue
     size=im.size;im.verify();key=f'{size[0]}x{size[1]}';dimensions[key]=dimensions.get(key,0)+1;png+=1
     if size==(2752,2064):native+=1
   except UnidentifiedImageError:continue
  require(native in (5,10),'Expected one or two full five-scene native iPad Pro marketing image sets')
  return {'testPassed':parsed['passedTests'],'pngAttachments':png,'nativeIPadAttachments':native,'dimensions':dimensions}

if __name__=='__main__':
 try:
  check_context(os.environ)
  require(Path(TOOL).is_file(),'Pinned Xcode 26.6 XCResult tool unavailable')
  result=check_artifact(CloudClient(token_factory()))
  print(json.dumps(result,sort_keys=True))
 except Exception:
  # Apple response, signed URL, JWT and test-run private data must never reach logs.
  raise SystemExit('Historical artifact probe failed: unable to verify exact private test result using Xcode 26.6.')

"""Protected per-workflow stable host attestation; actual host also bound to receipt."""
import re
from datetime import datetime, timezone
from urllib.parse import urlencode
from xcode_capture import PINNED_XCODE, require, singleton

NAME=re.compile(r'macOS [A-Za-z][A-Za-z ]* ([0-9]+(?:\.[0-9]+){0,2})')
BUILD=re.compile(r'[0-9]{2}[A-Z][0-9]{2,4}')
OPAQUE=re.compile(r'[A-Za-z0-9_.:-]{1,128}')
CATALOG=f'/v1/ciXcodeVersions/{PINNED_XCODE[0]}/macOsVersions?limit=200'

def validate_host(row):
    v=row.get('postTestHost')
    require(isinstance(v,dict) and set(v)=={'workflowId','productId','selection','name','build','uiModifiedMinuteUTC','apiLastModifiedDate','apiLinkage'},'protected host attestation required for every native row')
    require(v['workflowId']==row['workflowId'] and v['productId']==row['productId'] and v['selection']=='Latest Release' and
            isinstance(v['name'],str) and NAME.fullmatch(v['name']) and isinstance(v['build'],str) and BUILD.fullmatch(v['build']) and
            isinstance(v['uiModifiedMinuteUTC'],str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z',v['uiModifiedMinuteUTC']) and
            isinstance(v['apiLastModifiedDate'],str) and (v['apiLinkage'] is None or isinstance(v['apiLinkage'],str) and OPAQUE.fullmatch(v['apiLinkage'])), 'invalid protected host attestation')
    stamp=datetime.fromisoformat(v['apiLastModifiedDate'].replace('Z','+00:00'))
    require(stamp.tzinfo is not None and stamp.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%MZ')==v['uiModifiedMinuteUTC'],'UI/API host timestamp mismatch')
    return v

def host_resource(response):
    raw=response['data']['relationships'].get('macOsVersion')
    require(raw is None or isinstance(raw,dict),'invalid host relationship')
    data=(raw or {}).get('data')
    require(data is None or isinstance(data,dict) and data.get('type')=='ciMacOsVersions' and isinstance(data.get('id'),str) and OPAQUE.fullmatch(data['id']),'invalid macOS relationship')
    linked=data['id'] if data else None
    matches=[x for x in response.get('included',[]) if x.get('type')=='ciMacOsVersions']
    require(len(matches)<=1,'ambiguous macOS resource')
    res=matches[0] if matches else None
    require(res is None or isinstance(res.get('id'),str) and OPAQUE.fullmatch(res['id']) and (linked is None or linked==res['id']),'conflicting macOS resource')
    return linked,res

def verify_host(client,row,response):
    v=validate_host(row)
    w=response['data']
    require(w['id']==row['workflowId'] and w['attributes'].get('lastModifiedDate')==v['apiLastModifiedDate'],'workflow host attestation changed')
    linked,res=host_resource(response)
    if linked is None or res is None:
        explicit=client.req('GET',f"/v1/ciWorkflows/{row['workflowId']}?"+urlencode({'include':'repository,product,xcodeVersion,macOsVersion','fields[ciWorkflows]':'name,lastModifiedDate,product,repository,xcodeVersion,macOsVersion'}))
        ew=explicit['data'];require(ew['id']==w['id'] and all(ew['attributes'].get(k)==w['attributes'].get(k) for k in ('name','lastModifiedDate')),'workflow changed during host attestation')
        newlink,newres=host_resource(explicit)
        require(linked is None or newlink is None or linked==newlink,'conflicting macOS linkage')
        require(res is None or newres is None or res==newres,'conflicting macOS resource')
        linked=linked or newlink;res=res or newres
    require(linked==v['apiLinkage'],'macOS linkage changed')
    if linked is None:
        require(res is None,'unlinked macOS resource conflict')
    else:
        require(res is not None and res['id']==linked,'missing linked macOS resource')
        attrs=res['attributes'];name=attrs.get('name');version=attrs.get('version')
        alias_name=name in ('Latest Release',f"Latest Release (Currently {v['name']} ({v['build']}))")
        alias_version=isinstance(version,str) and re.fullmatch(r'[A-Za-z _-]{1,40}',version) and re.sub(r'[ _-]','',version.lower()) in {'latestrelease','lateststable','stable','latest'}
        require((name,version)==(v['name'],v['build']) or alias_name and (version==v['build'] or alias_version),'macOS alias/build mismatch')
    releases=[]
    for e in client.list(CATALOG):
        require(e.get('type')=='ciMacOsVersions','unexpected macOS catalog')
        attrs=e.get('attributes',{});name=attrs.get('name');build=attrs.get('version')
        m=NAME.fullmatch(name) if isinstance(name,str) else None
        if m and isinstance(build,str) and BUILD.fullmatch(build):
            version=tuple(map(int,m.group(1).split('.')))
            releases.append((version+(0,)*(3-len(version)),name,build))
    require(releases,'no compatible stable macOS host')
    newest=max(x[0] for x in releases)
    require({(n,b) for ver,n,b in releases if ver==newest}=={(v['name'],v['build'])},'compatible stable macOS host changed')
    return linked

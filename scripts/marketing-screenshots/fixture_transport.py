"""Private marketing fixture transport, using bucket-scoped S3 credentials.

This module is intentionally dependency-free and shared verbatim between apps.
Only a pinned SHA-256 object in the private approved prefix can be requested.
"""
from datetime import datetime, timezone
import hashlib
import hmac
import os
import re
from urllib.request import Request, HTTPRedirectHandler, build_opener

HOST = "ed74365772abc1e5091b0435505b6ed2.r2.cloudflarestorage.com"
BUCKET = "marketing-fixtures"
EXTENSIONS = {"iwatch": "tgz", "renfo": "zip"}

def fixture_path(app, sha):
    if app not in EXTENSIONS or not re.fullmatch("[0-9a-f]{64}", sha or ""):
        raise ValueError("Expected a supported app and pinned fixture SHA-256")
    return f"/{BUCKET}/approved/{app}/{sha}.{EXTENSIONS[app]}"

def signed_request(app, sha, key, secret, now=None, payload=None):
    path = fixture_path(app, sha)
    if not re.fullmatch("[A-Za-z0-9]{32}", key or "") or not re.fullmatch("[A-Za-z0-9]{64}", secret or ""):
        raise ValueError("Expected the scoped marketing R2 credentials")
    when = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    date = when.strftime("%Y%m%d")
    moment = when.strftime("%Y%m%dT%H%M%SZ")
    scope = f"{date}/auto/s3/aws4_request"
    method = "GET" if payload is None else "PUT"
    body_hash = hashlib.sha256(payload if payload is not None else b"").hexdigest()
    canonical_headers = f"host:{HOST}\nx-amz-content-sha256:{body_hash}\nx-amz-date:{moment}\n"
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical = "\n".join((method,path,"",canonical_headers,signed_headers,body_hash))
    to_sign = "\n".join(("AWS4-HMAC-SHA256",moment,scope,hashlib.sha256(canonical.encode()).hexdigest()))
    signing_key = ("AWS4"+secret).encode()
    for token in (date,"auto","s3","aws4_request"):
        signing_key = hmac.new(signing_key,token.encode(),hashlib.sha256).digest()
    signature = hmac.new(signing_key,to_sign.encode(),hashlib.sha256).hexdigest()
    authorization = f"AWS4-HMAC-SHA256 Credential={key}/{scope}, SignedHeaders={signed_headers}, Signature={signature}"
    return Request("https://"+HOST+path,data=payload,method=method,headers={
        "Host":HOST,"X-Amz-Content-Sha256":body_hash,"X-Amz-Date":moment,"Authorization":authorization})

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("Redirects are not allowed for private fixture requests")

def get_fixture(app, sha, max_bytes):
    # Only the staging subprocess needs credentials; never put them in
    # command arguments, generated files, test selectors, or error logs.
    key = os.environ.pop("MARKETING_R2_ACCESS_KEY_ID","")
    secret = os.environ.pop("MARKETING_R2_SECRET_ACCESS_KEY","")
    try:
        req = signed_request(app,sha,key,secret)
        with build_opener(NoRedirect()).open(req,timeout=60) as response:
            data = response.read(max_bytes+1)
        if len(data)>max_bytes or not hmac.compare_digest(hashlib.sha256(data).hexdigest(),sha):
            raise ValueError("Fixture digest or size mismatch")
        return data
    except Exception:
        raise ValueError("Private marketing fixture could not be fetched or validated") from None

# The writer is deliberately separate from the capture-test credentials.
# The caller obtains these from an encrypted CI environment or secure local
# secret manager; the CLI never starts a release or transfers raw source files.
CAPS = {"iwatch": (48_000_000,b"\x1f\x8b\x08"),"renfo": (32_000_000,b"PK\x03\x04")}

def read_approved(app,path,sha):
    fixture_path(app,sha)
    cap,magic=CAPS[app]
    if not path.is_file() or path.is_symlink():
        raise ValueError("Expected a regular approved fixture archive")
    with path.open("rb") as stream:
        data=stream.read(cap+1)
    if len(data)>cap or not data.startswith(magic) or hashlib.sha256(data).hexdigest()!=sha:
        raise ValueError("Approved fixture archive differs from the pinned digest or format")
    return data

def upload_fixture(app,sha,data,key,secret):
    fixture_path(app,sha)
    cap,magic=CAPS[app]
    if len(data)>cap or not data.startswith(magic) or hashlib.sha256(data).hexdigest()!=sha:
        raise ValueError("Refusing unpinned fixture upload")
    try:
        transport=build_opener(NoRedirect())
        put=signed_request(app,sha,key,secret,payload=data)
        with transport.open(put,timeout=90) as response:
            response.read(1024)
        with transport.open(signed_request(app,sha,key,secret),timeout=60) as response:
            retrieved=response.read(cap+1)
        if not hmac.compare_digest(hashlib.sha256(retrieved).hexdigest(),sha):
            raise ValueError("Uploaded fixture failed read-back")
    except Exception:
        raise ValueError("Private fixture upload or read-back failed") from None

def verify_existing_fixture(app,sha,key,secret):
    """Live writer check: only re-PUT identical, digest-verified approved bytes."""
    fixture_path(app,sha)
    cap,magic=CAPS[app]
    try:
        with build_opener(NoRedirect()).open(signed_request(app,sha,key,secret),timeout=60) as response:
            data=response.read(cap+1)
        if len(data)>cap or not data.startswith(magic) or hashlib.sha256(data).hexdigest()!=sha:
            raise ValueError("Existing archive failed validation")
        upload_fixture(app,sha,data,key,secret)
    except Exception:
        raise ValueError("Private writer verification failed") from None

def main():
    import argparse
    from pathlib import Path
    p=argparse.ArgumentParser(description="Upload only an explicitly approved, checksum-pinned marketing fixture")
    p.add_argument("app",choices=tuple(CAPS))
    p.add_argument("archive",help="A private archive path, or --existing via the verify-existing sentinel")
    p.add_argument("sha256")
    args=p.parse_args()
    try:
        key=os.environ.pop("MARKETING_R2_WRITER_ACCESS_KEY_ID","")
        secret=os.environ.pop("MARKETING_R2_WRITER_SECRET_ACCESS_KEY","")
        if args.archive == "verify-existing":
            verify_existing_fixture(args.app,args.sha256,key,secret)
        else:
            data=read_approved(args.app,Path(args.archive),args.sha256)
            upload_fixture(args.app,args.sha256,data,key,secret)
    except Exception:
        p.exit(65,"Private fixture upload refused; check the scoped writer, archive and pinned checksum.\n")
    print(f"Verified private fixture {args.app} {args.sha256}")

if __name__=="__main__":
    main()

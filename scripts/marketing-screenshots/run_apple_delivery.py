"""Mint a short-lived Apple API JWT and run the exact owner-approved action."""
import os,sys,time,jwt

def main():
 key=os.environ.pop('ASC_PRIVATE_KEY','');issuer=os.environ.pop('ASC_ISSUER_ID','');kid=os.environ.pop('ASC_KEY_ID','')
 if not key or not issuer or not kid:raise ValueError('App Store Connect delivery credential not configured')
 os.environ['ASC_JWT']=jwt.encode({'iss':issuer,'iat':int(time.time())-5,'exp':int(time.time())+1100,'aud':'appstoreconnect-v1'},key,algorithm='ES256',headers={'kid':kid,'typ':'JWT'})
 from hosted_job import main as run
 argv=[sys.argv[0],os.environ['REQUEST_ID'],'--repo',os.environ['GITHUB_WORKSPACE']]
 if os.environ.get('EXECUTE')=='true':argv.append('--execute')
 sys.argv=argv
 run()
if __name__=='__main__':main()

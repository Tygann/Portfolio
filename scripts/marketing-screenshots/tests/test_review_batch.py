import unittest,tempfile,hashlib,json
from pathlib import Path
from PIL import Image
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from review_batch import build_manifest,verify_batch,object_path

class ReviewBatchTest(unittest.TestCase):
    def test_verified_batch_and_tamper(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for gallery,dimensions in [('iPhone 18 Pro',(1206,2622)),('iPhone Duo',(1398,2034)),('iPad Pro 13-inch M5',(2752,2064))]:
                for i in range(1,6):
                    p=root/'App Store'/gallery/f'{i:02d}-demo.png';p.parent.mkdir(parents=True,exist_ok=True);Image.new('RGB',dimensions).save(p)
            for theme in ('light','dark'):
                for scene in range(5):
                    for w in (402,804,1206):
                        p=root/'Website'/'Responsive exports'/f'{scene}-{theme}-{w}.webp';p.parent.mkdir(parents=True,exist_ok=True);Image.new('RGB',(w,100)).save(p)
            for name in ('dashboard','episode','movie','search','shows'):
                for theme in ('light','dark'):
                    p=root/'Website'/'Portfolio replacements'/'iwatch'/'screens'/f'{name}-{theme}.webp';p.parent.mkdir(parents=True,exist_ok=True);Image.new('RGB',(1206,100)).save(p)
            for name in ('App-Store','Website'):
                Image.new('RGB',(10,10)).save(root/f'iWatch-{name}-Comparison.jpg')
            for name in ('iPhone-18-Pro','iPhone-Duo','iPad-Pro-13-inch-M5','Website-Exports'):
                import zipfile
                p=root/f'iWatch-{name}.zip'
                with zipfile.ZipFile(p,'w') as z:z.writestr('demo.txt','test')
            manifest=build_manifest(root,'iwatch','2026-12-22T06:00:00Z')
            self.assertEqual(len(manifest['files']),61)
            verify_batch(root,manifest)
            p=root/manifest['files'][0]['path'];p.write_bytes(b'tamper')
            with self.assertRaises(ValueError): verify_batch(root, manifest)
    def test_path_validation(self):
        for path in ('../../key','/absolute','foo/../bar','foo\\bar'):
            with self.assertRaises(ValueError): object_path('iwatch','a'*64,path)

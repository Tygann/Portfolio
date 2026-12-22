"""Package the existing native renderer output into one immutable review batch."""
import argparse,json,shutil,tempfile,zipfile
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from review_batch import APPS,build_manifest,canonical,digest,localfile
from studio import build_profiles

def website_names(app):
    return {
      'iwatch':{i:i for i in ('shows','episode-progress','movie-watchlist','search','movie-details')},
      'homestead':{'welcome':'welcome','home':'controls','areas':'areas','history':'temperature-history','customize':'thermostat-customization'},
      'renfo':{'explore':'festival-map','list':'festival-directory','details':'festival-details','sort':'festival-sorting'}
    }[app]

def source_shot(manifest,scene):
    candidates=[s for s in manifest['shots'] if s.get('id')==scene]
    if len(candidates)!=1:raise ValueError('Expected exactly one rendered scene')
    return candidates[0]

def website_comparison(canvas_path,app,items,font_path):
    w,h=1580,1550;im=Image.new('RGB',(w,h),'#101b2b');d=ImageDraw.Draw(im)
    font=ImageFont.truetype(str(font_path),32);small=ImageFont.truetype(str(font_path),21);label=ImageFont.truetype(str(font_path),18)
    d.rounded_rectangle((25,24,w-25,125),radius=25,fill='#263d59');d.text((47,41),f'{APPS[app]} • Website Screenshot Comparison',font=font,fill='#eef6ff')
    d.text((48,86),'Light and Dark • Five Screens',font=small,fill='#c3d5e7')
    for row,theme in enumerate(('light','dark')):
        top=165+row*675;d.rounded_rectangle((25,top,w-25,top+620),radius=20,fill='#192b40')
        d.text((48,top+15),theme.title(),font=small,fill='#d5e6f7')
        for i,(name,paths) in enumerate(items):
            x=48+i*302
            with Image.open(paths[theme]) as p:
                p=p.convert('RGB');p.thumbnail((276,510),Image.Resampling.LANCZOS)
                im.paste(p,(x+(276-p.width)//2,top+54))
            d.text((x+138,top+590),name,font=label,fill='#bfcde0',anchor='mm')
    im.save(canvas_path,quality=93,subsampling=0)
def package(root,out,app,created,font_path):
    if out.exists():raise ValueError('Never overwrite an existing review batch')
    layouts=build_profiles(app)[1];roles={r:json.loads(localfile(root,f'{r}/manifest.json').read_text()) for r in ('iphone','duo-outer','duo-inner','ipad')}
    gallery_name={'iphone':'iPhone 18 Pro','duo-mixed':'iPhone Duo','ipad':'iPad Pro 13-inch M5'}
    with tempfile.TemporaryDirectory(dir=out.parent,prefix='.review-') as td:
        stage=Path(td)/app;stage.mkdir(mode=0o700)
        for g in layouts['galleries']:
            folder=stage/'App Store'/gallery_name[g['id']];folder.mkdir(parents=True)
            for n,(role,scene) in enumerate(zip(g['sources'],g['scene_ids']),1):
                e=source_shot(roles[role],scene);src=localfile(root,f'{role}/{e["store"]}')
                posture={'duo-outer':'-folded','duo-inner':'-unfolded'}.get(role,'')
                shutil.copyfile(src,folder/f'{n:02d}-{scene}{posture}.png')
            with zipfile.ZipFile(stage/f'{APPS[app]}-App-Store-{gallery_name[g["id"]].replace(" ","-")}.zip','w',compression=zipfile.ZIP_STORED) as z:
                for file in sorted(folder.glob('*.png')):z.write(file,file.name)
        responsive=stage/'Website'/'Responsive exports';responsive.mkdir(parents=True)
        replacements=stage/'Website'/'Portfolio replacements'/app/'screens';replacements.mkdir(parents=True)
        entries=[]
        for scene in layouts['galleries'][0]['scene_ids']:
            e=source_shot(roles['iphone'],scene);paths={}
            for theme in ('light','dark'):
                files=e.get('website_'+theme,[])
                if len(files)!=3:raise ValueError('Expected three responsive files per theme')
                full=[]
                for s in files:
                    src=localfile(root,'iphone/'+s);dest=responsive/src.name
                    if dest.exists():raise ValueError('Duplicate responsive file')
                    shutil.copyfile(src,dest)
                    with Image.open(dest) as p:
                        if p.width==1206 and p.height==2622:full.append(dest)
                if len(full)!=1:raise ValueError('Expected one native website export')
                paths[theme]=full[0]
                if scene in website_names(app):shutil.copyfile(full[0],replacements/f'{website_names(app)[scene]}-{theme}.webp')
            entries.append((e['label'],paths))
        website_comparison(stage/f'{APPS[app]}-Website-Comparison.jpg',app,entries,font_path)
        shutil.copyfile(localfile(root,'marketing-comparison.jpg'),stage/f'{APPS[app]}-App-Store-Comparison.jpg')
        with zipfile.ZipFile(stage/f'{APPS[app]}-Website-Exports.zip','w',compression=zipfile.ZIP_STORED) as z:
            for file in sorted(responsive.glob('*.webp')):z.write(file,file.name)
        m=build_manifest(stage,app,created);(stage/'manifest.json').write_bytes(canonical(m));stage.rename(out)
    return m

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('app',choices=APPS);p.add_argument('renderer_output',type=Path);p.add_argument('review_dir',type=Path);p.add_argument('--font',type=Path,required=True);p.add_argument('--created-at',required=True);a=p.parse_args()
    m=package(a.renderer_output,a.review_dir,a.app,a.created_at,a.font);print(f'{m["batchId"]} {digest(canonical(m))}')
if __name__=='__main__':main()

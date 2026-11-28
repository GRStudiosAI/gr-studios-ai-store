import os,json,shutil,re
from pathlib import Path
ROOT=Path(r'\\?\D:\Projects\Websites\store');SITE=ROOT/'website';ARCHIVE=ROOT/'documents/legacy-react-store/website'
ARCHIVE.mkdir(parents=True,exist_ok=True)
records=[]
def safe(path):
 if not str(path).startswith(str(ROOT)+'\\'):raise RuntimeError('Outside authorized Store directory')
 if path.exists() and path.stat(follow_symlinks=False).st_file_attributes&1024:raise RuntimeError('Refuse to follow a reparse point')
def move(source,target):
 safe(source);safe(target)
 if not source.exists():return
 if target.exists():raise RuntimeError('Refuse to overwrite archive content')
 target.parent.mkdir(parents=True,exist_ok=True);os.rename(source,target)
 records.append({'from':str(source.relative_to(ROOT)),'to':str(target.relative_to(ROOT))})
for name in ['src','package.json','bun.lock','tsconfig.json','vite-env.d.ts','vite.config.ts','README.md','.env.example','.gitignore','.gitkeep','metadata.json','site.webmanifest']:
 move(SITE/name,ARCHIVE/name)
public=SITE/'public'
if public.exists():
 for source in list(public.iterdir()):
  if source.name in {'sw.js','firebase-messaging-sw.js','.gitkeep'}:move(source,ARCHIVE/'public'/source.name)
  else:move(source,SITE/source.name)
 if not list(public.iterdir()):public.rmdir()
# Keep PWA assets at their original deployed public-root locations, without a public/ build transform.
p=SITE/'manifest.json'
manifest=json.loads(p.read_text(encoding='utf-8'))
manifest['start_url']='./';manifest['scope']='./'
for icon in manifest.get('icons',[]):icon['src']='./'+icon['src'].lstrip('/')
p.write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
(SITE/'site.webmanifest').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
css=SITE/'styles.css';text=css.read_text(encoding='utf-8').replace('rgb(0 0 0 / 65)','rgb(0 0 0 / 65%)')
css.write_text(text,encoding='utf-8')
# Preserve the pre-existing PUBLIC VAPID setting without printing it.
old=ARCHIVE/'src/services/notificationService.ts'
config=SITE/'config/public.json';settings=json.loads(config.read_text(encoding='utf-8'))
if old.exists():
 text=old.read_text(encoding='utf-8')
 match=re.search(r"VITE_VAPID_PUBLIC_KEY\s*\|\|\s*'([^']+)'",text)
 if match:settings['vapidPublicKey']=match[1]
config.write_text(json.dumps(settings,indent=2)+'\n',encoding='utf-8')
ignore=ROOT/'.gitignore';text=ignore.read_text(encoding='utf-8')
addition='\n# Retired framework source / local-only conversion archive: never deploy or upload as public site\n/documents/legacy-react-store/\n/documents/local-dependency-cache/\n'
if '/documents/legacy-react-store/' not in text:ignore.write_text(text+addition,encoding='utf-8')
out=ROOT/'documentation/static-conversion'
(out/'retired-files.json').write_text(json.dumps(records,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'archived_paths':len(records),'framework_source_preserved_outside_deployable_website':True,'dist_or_build_created':False,'public_vapid_setting_preserved':bool(settings['vapidPublicKey'])},indent=2))

import json,re,subprocess,hashlib
from pathlib import Path
from html.parser import HTMLParser
ROOT=Path(r'\\?\D:\Projects\Websites\store');SITE=ROOT/'website';OUT=ROOT/'documentation/static-conversion'
problems=[];files=[];stack=[SITE];syntax=[]
while stack:
 folder=stack.pop()
 for p in folder.iterdir():
  if p.stat(follow_symlinks=False).st_file_attributes&1024:
   problems.append({'file':str(p.relative_to(SITE)),'issue':'reparse point not followed'});continue
  if p.is_dir():
   if p.name in {'dist','build','node_modules','src'}:problems.append({'file':str(p.relative_to(SITE)),'issue':'retired/build directory inside deployable website'})
   stack.append(p)
  else:files.append(p)
for p in files:
 rel=str(p.relative_to(SITE))
 if p.suffix in {'.ts','.tsx','.jsx'} or p.name in {'package.json','bun.lock','tsconfig.json','vite.config.ts'}:
  problems.append({'file':rel,'issue':'framework/build input in deployable website'})
 if p.suffix in {'.json','.webmanifest'}:
  try:
   obj=json.loads(p.read_text(encoding='utf-8'))
   def scan(x):
    if isinstance(x,dict):
     for k,v in x.items():
      normalized=re.sub(r'[^a-z]','',k.lower())
      if re.search(r'privatekey|clientsecret|servicerole|secretaccess|stripesecret|webhooksecret|refreshtoken|accesstoken|password',normalized) and v:
       problems.append({'file':rel,'issue':'private-looking nonempty JSON field','field':k})
      scan(v)
    elif isinstance(x,list):
     for v in x:scan(v)
   scan(obj)
  except Exception:problems.append({'file':rel,'issue':'invalid JSON'})
 if p.suffix in {'.js','.css','.html','.json','.webmanifest','.svg'}:
  text=p.read_text(encoding='utf-8',errors='replace')
  for category,pattern in [('private key',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),('Stripe secret',r'\b(?:sk_live|sk_test|rk_live)_[A-Za-z0-9]{24,}\b'),('AWS key',r'\bAKIA[A-Z0-9]{16}\b')]:
   if re.search(pattern,text):problems.append({'file':rel,'issue':category})
  for token in re.findall(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',text):
   try:
    import base64
    payload=token.split('.')[1];role=json.loads(base64.urlsafe_b64decode(payload+'='*(-len(payload)%4))).get('role')
    if role=='service_role':problems.append({'file':rel,'issue':'private Supabase service-role token'})
   except Exception:pass
 if p.suffix=='.js':
  text=p.read_text(encoding='utf-8')
  mode='commonjs' if p.name=='sw.js' else 'module'
  check=subprocess.run(['node','--input-type='+mode,'--check'],input=text,encoding='utf-8',capture_output=True,cwd=str(ROOT))
  syntax.append({'file':rel,'passed':check.returncode==0})
  if check.returncode:problems.append({'file':rel,'issue':'JavaScript syntax error','diagnostic':check.stderr[:1000]})
  if re.search(r'\bfrom\s*[\'"](?:react|react-dom|motion/react|lucide-react|firebase/|@supabase/)',text):
   problems.append({'file':rel,'issue':'unresolved package/framework import'})
  for spec in re.findall(r'\bfrom\s*[\'"]([^\'"]+)[\'"]',text):
   if spec.startswith('.'):
    target=(p.parent/spec).resolve()
    if not str(target).startswith(str(SITE)) or not target.is_file():problems.append({'file':rel,'issue':'missing/out-of-scope module','module':spec})
class Page(HTMLParser):
 def __init__(self):super().__init__();self.ids=[];self.refs=[];self.inline=[];self.in_script=False;self.data=''
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if a.get('id'):self.ids.append(a['id'])
  if tag in {'link','script','img'}:
   ref=a.get('src') if tag in {'script','img'} else a.get('href')
   if ref and not ref.startswith(('http:','https:','data:','#')):self.refs.append(ref)
  if tag=='img' and 'alt' not in a:problems.append({'file':'index.html','issue':'image missing alt'})
  if tag=='script' and 'src' not in a:self.in_script=True;self.data=''
 def handle_data(self,data):
  if self.in_script:self.data+=data
 def handle_endtag(self,tag):
  if tag=='script' and self.in_script:self.inline.append(self.data);self.in_script=False
page=Page();page.feed((SITE/'index.html').read_text(encoding='utf-8'))
if len(page.ids)!=len(set(page.ids)):problems.append({'issue':'duplicate static HTML IDs'})
for ref in page.refs:
 if not (SITE/ref).is_file():problems.append({'file':'index.html','issue':'missing local asset','reference':ref})
for script in page.inline:
 result=subprocess.run(['node','--input-type=commonjs','--check'],input=script,encoding='utf-8',capture_output=True,cwd=str(ROOT))
 if result.returncode:problems.append({'file':'index.html','issue':'inline JavaScript syntax error'})
css=(SITE/'styles.css').read_text(encoding='utf-8')
if '@apply' in css or '@import "tailwind' in css or '@theme' in css:problems.append({'file':'styles.css','issue':'CSS requires compilation'})
if css.count('{')!=css.count('}'):problems.append({'file':'styles.css','issue':'unbalanced CSS blocks'})
settings=json.loads((SITE/'config/public.json').read_text(encoding='utf-8'))
required={'main','admin','app-store','authentication','cloud','documents','legal','music','social','store','streaming'}
if {x['id'] for x in settings['sites']}!=required:problems.append({'issue':'Sites navigation entry missing'})
payments=(SITE/'js/payments.js').read_text(encoding='utf-8')
if re.search(r'\bamount\s*:|\.price\b',payments):problems.append({'file':'js/payments.js','issue':'browser display price used in payment payload'})
if 'priceId:item.stripePriceId' not in payments:problems.append({'file':'js/payments.js','issue':'existing Stripe price reference missing'})
baseline=json.loads((OUT/'before-files.json').read_text(encoding='utf-8'))
original={x['path']:x for x in baseline}
configpath='website\\firebase-applet-config.json'
config_preserved=hashlib.sha256((ROOT/configpath).read_bytes()).hexdigest()==original[configpath]['sha256']
if not config_preserved:problems.append({'issue':'existing Firebase client configuration changed'})
preserved_assets=[]
for name in ['android-chrome-192x192.png','android-chrome-512x512.png','apple-touch-icon.png','favicon-16x16.png','favicon-32x32.png','favicon.ico','icon.svg','logo.svg']:
 before=original.get('website\\public\\'+name)
 okay=bool(before and (SITE/name).is_file() and hashlib.sha256((SITE/name).read_bytes()).hexdigest()==before['sha256'])
 preserved_assets.append({'file':name,'unchanged':okay})
 if not okay:problems.append({'file':name,'issue':'branding asset not preserved'})
placeholders=[x for x in baseline if Path(x['path']).name=='.gatekeep']
for entry in placeholders:
 p=ROOT/entry['path']
 if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=entry['sha256']:problems.append({'file':entry['path'],'issue':'.gatekeep not preserved'})
result={
 'passed':not problems,'verification_type':'Static inspection and syntax parsing only; application not executed',
 'deployable_file_count':len(files),'javascript_syntax_checks':syntax,'inline_script_checks':len(page.inline),
 'local_html_asset_references_checked':len(page.refs),'branding_assets':preserved_assets,
 'firebase_client_config_byte_for_byte_preserved':config_preserved,'gatekeep_files_preserved':len(placeholders),
 'framework_or_build_required':False,'dist_or_build_generated':False,
 'missing_site_urls':[x['label'] for x in settings['sites'] if not x['url']],
 'remote_operations':False,'payment_transactions':False,'live_service_changes':False,
 'runtime_functionality_verified':False,'problems':problems
}
(OUT/'verification.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
print(json.dumps(result,indent=2))
if problems:raise SystemExit(1)

import os,re,json,hashlib
from pathlib import Path
ROOT=Path(r'\\?\D:\Projects\Websites\store')
OUT=ROOT/'documentation/static-conversion';OUT.mkdir(parents=True,exist_ok=True)
files=[];hosts={};findings=[];stack=[ROOT]
while stack:
 folder=stack.pop()
 for p in folder.iterdir():
  st=p.stat(follow_symlinks=False)
  if st.st_file_attributes&1024:continue
  if p.is_dir():
   if p.name not in {'.git','node_modules','dist','build','.gradle'}:stack.append(p)
   continue
  rel=str(p.relative_to(ROOT));raw=p.read_bytes()
  files.append({'path':rel,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()})
  if p.suffix not in {'.ts','.tsx','.js','.mjs','.json','.html','.md','.css'} or len(raw)>2_000_000:continue
  text=raw.decode('utf-8',errors='replace')
  for host in re.findall(r'https?://((?:[a-z0-9-]+\.)*grstudios\.(?:shop|ai))',text,re.I):
   hosts.setdefault(host,[]).append(rel)
  for category,pattern in [('private key',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),('Stripe secret',r'\b(?:sk_live|sk_test|rk_live)_[A-Za-z0-9]{24,}\b'),('AWS credential',r'\bAKIA[A-Z0-9]{16}\b')]:
   for m in re.finditer(pattern,text):findings.append({'file':rel,'line':text.count('\n',0,m.start())+1,'category':category})
(OUT/'before-files.json').write_text(json.dumps(files,indent=2)+'\n',encoding='utf-8')
(OUT/'source-inspection.json').write_text(json.dumps({'official_domain_evidence':hosts,'credential_pattern_findings':findings,'scope':'Store directory only; no links followed; no external requests'},indent=2)+'\n',encoding='utf-8')
print(json.dumps({'source_files_inventoried':len(files),'official_domains_found':sorted(hosts),'credential_findings':findings},indent=2))

import {execFileSync} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import path from 'node:path';
const privateRepository=process.argv.includes('--private');
const root=process.cwd();
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const failures=[];
for(const file of files) {
 if(!privateRepository && (/(^|\/)src\/server\//.test(file)||/(^|\/)(server\.(ts|mjs|cjs)|firebaseAdmin\.ts)$/.test(file)||/(^|\/)(infrastructure|cloudflare-worker)\//.test(file)))failures.push({file,category:'private backend source'});
 const full=path.join(root,file);
 if(!/\.(tsx?|jsx?|mjs|cjs|json|md|xml|properties|kts|ya?ml|example)$/.test(file)||statSync(full).size>8000000)continue;
 const text=readFileSync(full,'utf8');
 const patterns=[
  ['private key',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['private Stripe credential',/\b(?:sk_live|sk_test|rk_live)_[A-Za-z0-9]{24,}\b/],
  ['AWS credential',/\bAKIA[A-Z0-9]{16}\b/],
  ['GitHub credential',/\b(?:ghp|gho|ghs)_[A-Za-z0-9]{30,}\b/]
 ];
 for(const [category,pattern] of patterns)if(pattern.test(text))failures.push({file,category});
 for(const token of text.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)||[]) {
  try {if(JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).role==='service_role')failures.push({file,category:'private Supabase key'});}catch{}
 }
}
if(failures.length) {
 console.error(JSON.stringify({passed:false,findings:failures},null,2));process.exitCode=1;
} else console.log(JSON.stringify({passed:true,files_checked:files.length,scope:privateRepository?'private backend':'public frontend'}));

'use strict';
// Independent structural controls. These detect broken references and contracts;
// they do not certify combat coefficients against the live game.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),mode=process.argv[2];process.chdir(root);
const errors=[];let checks=0;
function check(value,message){checks++;if(!value)errors.push(message);}
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
function walk(dir){return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.posix.join(dir,e.name)):[path.posix.join(dir,e.name)]);}
function reference(file,value,base=path.posix.dirname(file)){
 if(!value||/^(?:https?:|data:|blob:|mailto:|tel:|#|\/\/)/i.test(value))return;
 let clean;try{clean=decodeURIComponent(value.split(/[?#]/)[0]);}catch{check(false,file+': malformed URI '+value);return;}
 if(!clean)return;const target=path.resolve(root,base,clean),relative=path.relative(root,target);
 check(!relative.startsWith('..')&&!path.isAbsolute(relative),file+': outside project '+value);
 check(fs.existsSync(target),file+': missing '+value+' -> '+relative);
 // Case-exact names matter on GitHub Pages even when Windows resolves them.
 if(fs.existsSync(target)){let at=root;for(const part of relative.split(path.sep)){check(fs.readdirSync(at).includes(part),file+': case mismatch '+value);at=path.join(at,part);}}
}
function finite(value,at){if(typeof value==='number')check(Number.isFinite(value),at+': nonfinite number');else if(Array.isArray(value))value.forEach((v,i)=>finite(v,at+'['+i+']'));else if(value&&typeof value==='object')for(const[k,v]of Object.entries(value))finite(v,at+'.'+k);}
function data(){const context={};context.window=context;vm.createContext(context);for(const file of ['data/game-data.js','data/supplements.js','data/aha.js'])vm.runInContext(read(file),context,{filename:file});return context;}
function refs(items,table,label){for(const id of items||[])check(!!table[id],label+': missing '+id);}
async function main(){
 if(mode==='layout'){
  for(const name of fs.readdirSync(root)){const stat=fs.statSync(path.join(root,name));if(stat.isFile()&&!name.startsWith('.'))check(['index.html','tester.cjs'].includes(name),'Unexpected root file '+name);}
  for(const name of ['src','assets/css','data','tests','docs','scripts'])check(fs.statSync(path.join(root,name)).isDirectory(),'Missing directory '+name);
 }else if(mode==='syntax'){
  for(const file of [...walk('src'),...walk('tests'),...walk('scripts'),'tester.cjs'].filter(f=>/\.(?:js|cjs|mjs)$/.test(f))){const result=spawnSync(process.execPath,['--check',file],{cwd:root,encoding:'utf8',windowsHide:true});check(result.status===0,file+': '+(result.stderr||result.error?.message));}
 }else if(mode==='json'){
  for(const file of [...walk('data'),...walk('scripts/fixtures')].filter(f=>f.endsWith('.json')))try{finite(JSON.parse(read(file)),file);}catch(error){check(false,file+': '+error.message);}
 }else if(mode==='html-links'){
  for(const match of read('index.html').matchAll(/\b(?:src|href)="([^"]+)"/g))reference('index.html',match[1]);
  const ids=[...read('index.html').matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);check(new Set(ids).size===ids.length,'Duplicate HTML id');
 }else if(mode==='css-links'){
  for(const file of walk('assets/css'))for(const m of read(file).matchAll(/url\(\s*['"]?([^'"\s)]+)['"]?\s*\)/g))reference(file,m[1]);
 }else if(mode==='js-links'){
  for(const file of [...walk('src'),...walk('tests'),...walk('scripts')].filter(f=>/\.[cm]?js$/.test(f))){const text=read(file);
   for(const m of text.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)){let target=m[1];if(!path.extname(target))target+='.js';reference(file,target);}
   for(const m of text.matchAll(/new Worker\(['"]([^'"]+)['"]\)/g))reference(file,m[1],'.');
   for(const call of text.matchAll(/importScripts\(([^)]+)\)/g))for(const m of call[1].matchAll(/['"]([^'"]+)['"]/g))reference(file,m[1]);
   for(const m of text.matchAll(/readFileSync\(\s*['"]([^'"]+)['"]/g))reference(file,m[1],'.');
  }
 }else if(mode==='docs-links'){
  for(const file of walk('docs').filter(f=>f.endsWith('.md')))for(const m of read(file).matchAll(/\]\(<?([^\s)>]+)>?(?:\s+"[^"]*")?\)/g))reference(file,m[1]);
 }else if(mode==='deploy'){
  const workflows=walk('.github/workflows').map(read).join('\n');check(workflows.includes('cp index.html _site/'),'Deployment must include index.html');
  for(const name of ['src','data','assets'])check(new RegExp('cp -r [^\\n]*\\b'+name+'\\b[^\\n]*_site/').test(workflows),'Deployment missing '+name);
  for(const m of read('index.html').matchAll(/\b(?:src|href)="([^"#]+)"/g))if(!/^https?:/.test(m[1]))check(['src','data','assets'].includes(m[1].split('/')[0]),'Page dependency outside deployed directories '+m[1]);
 }else if(['catalog','characters','cones','relics'].includes(mode)){
  const {HSR_DATA:D}=data();
  if(mode==='catalog')for(const [table,rows]of Object.entries(D))if(rows&&typeof rows==='object'&&!Array.isArray(rows)){for(const [key,row]of Object.entries(rows)){if(row&&typeof row==='object'&&row.id!==undefined)check(String(row.id)===key,table+': ID/key mismatch '+key);finite(row,table+'.'+key);}}
  if(mode==='characters')for(const c of Object.values(D.characters)){
   check(!!c.name,c.id+': empty name');check([4,5].includes(c.rarity),c.id+': rarity');check(!!D.paths[c.path]&&!!D.elements[c.element],c.id+': path/element');check(c.ranks.length===6,c.id+': six eidolons');check(!!D.character_promotions[c.id],c.id+': stats');
   for(const [field,table]of [['skills','character_skills'],['skill_trees','character_skill_trees']])refs(c[field],D[table],c.id+'/'+field);
   if(c.previewSource&&Array.isArray(c.kit)){
    const supplemental=data().HSR_SUPPLEMENTS.preview_characters.find(entry=>entry.id===c.id);
    check(!!supplemental,c.id+': supplemental character must be registered');
    check(c.ranks.every(text=>typeof text==='string'&&text.trim().length>0),c.id+': six textual supplemental eidolons');
    check(JSON.stringify(c.ranks)===JSON.stringify(supplemental?.ranks),c.id+': supplemental eidolons differ from their source record');
   }else refs(c.ranks,D.character_ranks,c.id+'/ranks');
   for(const id of c.skill_trees){const t=D.character_skill_trees[id];if(t){refs(t.pre_points,D.character_skill_trees,id+'/parents');refs(t.level_up_skills?.map(s=>s.id),D.character_skills,id+'/skills');}}
  }
  if(mode==='cones')for(const c of Object.values(D.light_cones)){check(!!D.paths[c.path],c.id+': path');check([3,4,5].includes(c.rarity),c.id+': rarity');check(!!D.light_cone_promotions[c.id],c.id+': stats');const rank=D.light_cone_ranks[c.id];check(!!rank,c.id+': rank');if(rank)check(rank.params?.length===5,c.id+': five superimposition levels');}
  if(mode==='relics'){
   for(const r of Object.values(D.relics)){check(r.rarity===5&&r.max_level===15,r.id+': only max-level 5-star catalogue');check(!!D.relic_sets[r.set_id],r.id+': set');check(!!D.relic_main_affixes[r.main_affix_id]&&!!D.relic_sub_affixes[r.sub_affix_id],r.id+': affixes');}
   for(const set of Object.values(D.relic_sets)){const pieces=Object.values(D.relics).filter(r=>r.set_id===set.id);check([2,4].includes(pieces.length),set.id+': planar/cavern slots');check(new Set(pieces.map(p=>p.type)).size===pieces.length,set.id+': duplicate slot');for(const row of set.properties)for(const p of row)check(!!D.properties[p.type],set.id+': unknown property '+p.type);}
  }
 }else if(mode==='evidence'){
  const evidence=JSON.parse(read('data/mechanics-evidence.json')),ids=new Set();for(const c of evidence.controls){check(!ids.has(c.id),'Duplicate evidence '+c.id);ids.add(c.id);for(const field of evidence.recordContract.required)check(c[field]!==undefined,c.id+': missing '+field);check(evidence.recordContract.statuses.includes(c.status),c.id+': status');for(const id of c.sources)check(!!evidence.sources[id],c.id+': source '+id);const testFiles=Array.isArray(c.test)?c.test:[c.test];check(testFiles.length>0,c.id+': no tests');for(const file of testFiles){check(typeof file==='string'&&file.length>0,c.id+': invalid test path');if(typeof file==='string')reference('data/mechanics-evidence.json',file,'.');}for(const target of c.implementation){const file=target.split(':')[0];reference('data/mechanics-evidence.json',file,'.');}}
  for(const [id,source]of Object.entries(evidence.sources)){try{check(new URL(source.url).protocol==='https:',id+': secure source URL');}catch{check(false,id+': invalid source URL');}}
 }else if(mode==='coverage'){
  const {HSR_DATA:D}=data(),inventory=JSON.parse(read('data/hit-coverage.json'));const ids=new Set();check(inventory.schemaVersion===1,'Coverage schema');check(Array.isArray(inventory.abilities),'Coverage abilities array');for(const c of inventory.abilities){check(!ids.has(c.abilityId), 'Duplicate coverage '+c.abilityId);ids.add(c.abilityId);check(!!D.character_skills[c.abilityId],c.abilityId+': missing skill');check(c.owners?.length>0,c.abilityId+': no owner');for(const id of c.owners)check(!!D.characters[id],c.abilityId+': missing owner '+id);check(Array.isArray(c.needs),c.abilityId+': missing review scope');}
 }else if(mode==='fixtures'){
  for(const file of walk('scripts/fixtures'))if(file.endsWith('.json')){const value=JSON.parse(read(file));check(value&&typeof value==='object',file+': fixture object');finite(value,file);if(value.stationTags)check(new Set(value.stationTags).size===value.stationTags.length,file+': duplicate roster tags');}
 }else if(mode==='load-order'){
  const context={console,URL,TextEncoder,TextDecoder,setTimeout,clearTimeout};context.window=context;vm.createContext(context);const scripts=[...read('index.html').matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);for(const file of scripts){if(['src/app.js','src/planner.js'].includes(file))continue;vm.runInContext(read(file),context,{filename:file,timeout:30000});}
  for(const name of ['HSR_DATA','HSR','HSR_TEAM','HSR_INCOMING','HSR_ENCOUNTERS','HSR_EQUIPMENT','HSR_PHENOMENA'])check(!!context[name],'Missing browser global '+name);
 }else if(mode==='source-urls'){
  const evidence=JSON.parse(read('data/mechanics-evidence.json'));const urls=new Set(Object.values(evidence.sources).map(s=>s.url));for(const file of walk('docs').filter(f=>f.endsWith('.md')))for(const m of read(file).matchAll(/https?:\/\/[^\s)<>"`]+/g))urls.add(m[0]);
  const list=[...urls];console.log('Checking '+list.length+' unique URLs; HTTP failures include blocks/rate limits, not necessarily missing content.');let next=0;
  async function worker(){while(next<list.length){const url=list[next++];try{let res=await fetch(url,{method:'HEAD',signal:AbortSignal.timeout(15000),redirect:'follow'});if([403,405,501].includes(res.status)){res=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'follow'});await res.body?.cancel();}console.log(res.status+' '+url+' -> '+res.url);check(res.ok,url+': HTTP '+res.status);}catch(error){check(false,url+': '+error.message);}}}
  await Promise.all(Array.from({length:4},worker));
 }else throw Error('Unknown structural test '+mode);
 console.log(JSON.stringify({mode,checks,failures:errors.length},null,2));if(errors.length){for(const error of errors)console.error(error);process.exitCode=1;}
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});

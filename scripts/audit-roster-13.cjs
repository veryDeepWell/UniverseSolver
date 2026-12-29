// Section 13. Check the shipped catalog against OSPRODWin4.8.0, including LD.
// An optional directory argument reads the raw files by basename, offline.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
global.window=global;
for(const f of ['data/game-data','data/supplements','data/aha','src/equipment-effects','src/team-engine'])require('../'+f);
const root='https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/dde48a7383175f4f12782d145f57c3054d3a5c93/';
async function load(file){
  if(process.argv[2])return JSON.parse(await fs.readFile(path.join(process.argv[2],path.basename(file)+'.json'),'utf8'));
  const r=await fetch(root+file+'.json',{signal:AbortSignal.timeout(60000)});
  if(!r.ok)throw Error(file+' '+r.status);
  return r.json();
}
const release=async file=>(await load('ExcelOutput/'+file)).concat(await load('ExcelOutput/'+file+'LD'));

function compare(row,raw,key){
  const values=raw.map(x=>x.Value??0);
  assert.equal(row.length,values.length,key);
  // game-data.js stores some coefficients rounded to four decimal places.
  values.forEach((v,i)=>assert.ok(Math.abs(row[i]-v)<=.000051,key+' param '+(i+1)+' '+row[i]+' vs '+v));
}

async function audit(){
  const D=HSR_DATA;
  const [skills,trees,ranks,servants,servantSkills]=await Promise.all([
    release('AvatarSkillConfig'),release('AvatarSkillTreeConfig'),
    release('AvatarRankConfig'),load('ExcelOutput/AvatarServantConfig'),load('ExcelOutput/AvatarServantSkillConfig')
  ]);
  const pets=new Set(servants.map(x=>String(x.ServantID)));
  const byLevel=new Map(skills.map(r=>[r.SkillID+'_'+r.Level,r]));
  // Ascension rows are separate kit passives, selected by Aha's E2, not their owner's.
  let apotheosisCount=0;
  const rules=HSR_TEAM.apotheosisRules;
  const users=Object.values(D.characters).filter(c=>c.path==='Elation'&&HSR_TEAM.canonical(c.id)===c.id);
  assert.deepEqual(Object.keys(rules).sort(),users.map(c=>c.id).sort());
  for(const [id,rows] of Object.entries(rules)){
    assert.equal(rows.length,2);
    rows.forEach((row,index)=>{
      const key=id+'29_'+(index+1);
      compare(row,byLevel.get(key).ParamList,key);apotheosisCount++;
    });
  }
  // The catalog stores [] for entirely parameterless passives, while the
  // release repeats their empty parameter list at each level.
  const petIds=Object.keys(D.character_skills).filter(id=>pets.has(id.slice(0,-2)));
  assert.deepEqual(new Set(servantSkills.map(row=>String(row.SkillID))),new Set(petIds));
  const petLevels=new Set(),maxLevels=new Map();
  let emptyLevels=0;
  for(const row of servantSkills){
    const key=row.SkillID+'_'+row.Level,params=D.character_skills[row.SkillID].params;
    assert.ok(!petLevels.has(key),key);
    assert.ok(row.Level>=1&&row.Level<=row.MaxLevel,key);
    maxLevels.set(String(row.SkillID),row.MaxLevel);
    petLevels.add(key);
    if(!params.length){
      assert.deepEqual(row.ParamList,[],key);
      emptyLevels++;
    }else{
      assert.ok(params[row.Level-1],key);
      compare(params[row.Level-1],row.ParamList,key);
    }
  }
  for(const id of petIds){
    const rows=D.character_skills[id].params;
    if(rows.length)assert.equal(rows.length,maxLevels.get(id),id);
    for(let i=1;i<=maxLevels.get(id);i++)assert.ok(petLevels.has(id+'_'+i),id+'_'+i);
  }
  let skillCount=0,levelCount=0,traceCount=0;
  for(const [id,skill] of Object.entries(D.character_skills)){
    if(pets.has(id.slice(0,-2)))continue;
    skillCount++;
    skill.params.forEach((row,i)=>{
      const key=id+'_'+(i+1),ref=byLevel.get(key);
      assert.ok(ref,key);
      compare(row,ref.ParamList,key);levelCount++;
    });
  }
  for(const tree of trees)if(tree.ParamList.length){
    const key=tree.PointID+'_'+tree.Level;
    const row=D.character_skill_trees[tree.PointID]?.params?.[tree.Level-1];
    assert.ok(row,key);
    compare(row,tree.ParamList,key);traceCount++;
  }
  assert.equal(ranks.length,Object.keys(D.character_ranks).length);
  assert.equal(new Set(ranks.map(r=>r.RankID)).size,ranks.length);
  for(const rank of ranks){
    const expected={...rank.SkillAddLevelList};
    // Pearl E3 names the basic. The normal-attack node links both variants.
    if(rank.RankID===150303){
      const node=trees.find(t=>t.PointID===1503001&&t.Level===1);
      assert.deepEqual(node.LevelUpSkillID,[150301,150308,150310]);
      for(const variant of node.LevelUpSkillID)expected[variant]=expected[150301];
    }
    const actual=D.character_ranks[rank.RankID].level_up_skills;
    assert.equal(actual.length,Object.keys(expected).length,String(rank.RankID));
    assert.deepEqual(Object.fromEntries(actual.map(({id,num})=>[id,num])),expected,String(rank.RankID));
  }
  console.log({skillCount,levelCount,traceCount,rankCount:ranks.length,apotheosisCount,servantSkillCount:petIds.length,servantLevels:petLevels.size,emptyLevels});
}
audit().catch(e=>{console.error(e);process.exitCode=1;});

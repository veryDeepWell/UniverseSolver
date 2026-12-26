// Section 11. Optional path to cached files named by basename.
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
async function audit(){
  const {companionRules:{memories},copyRules}=HSR_TEAM;
  const servants=await load('ExcelOutput/AvatarServantConfig');
  assert.deepEqual(servants.map(x=>String(x.ServantID-10000)).sort(),Object.keys(memories).sort());
  for(const entry of servants){
    const id=String(entry.ServantID-10000),rule=memories[id],key=id+rule.source;
    for(const field of ['HPSkill','SpeedSkill'])if(entry[field])assert.equal(String(entry[field]),key);
    for(const [field,index] of Object.entries({HPBase:'hpFlat',HPInherit:'hpRatio',SpeedBase:'speedFlat',SpeedInherit:'speedRatio'})){
      assert.equal(entry[field],rule[index]?'#'+rule[index]:'0',id+' '+field);
    }
  }
  const skills=(await load('ExcelOutput/AvatarSkillConfig')).concat(await load('ExcelOutput/AvatarSkillConfigLD'));
  const routes=[150402,150502,150602,150702,150802,150809,150902,151002,151302,800902,151402];
  for(const id of routes){
    const skill=skills.find(s=>s.SkillID===id&&s.Level===1);
    assert.equal(skill.SkillCategory,'Skill');
    assert.equal(skill.SkillEffect,HSR_DATA.character_skills[id].effect);
    assert.equal(copyRules.effects.includes(skill.SkillEffect),id!==151002,String(id));
  }
  const c=await load('Config/ConfigAbility/Avatar/Avatar_Cerydra_00_Ability');
  const replay=c.GlobalTemplates.flatMap(t=>t.TaskList).find(t=>t?.ModifierName?.Value==='MCommon_Windfury');
  assert.equal(replay.DynamicValues._ReplaySkill.FixedValue.Value,1);
  const event=(await load('ExcelOutput/BattleEventData')).find(e=>e.BattleEventID===11514);
  assert.deepEqual(event.SkillIDList,[1151404]);
  console.log('OSPRODWin4.8.0: 7 servant parameter maps, 11 skill variants, Windfury and Sharkboo event verified.');
}
audit().catch(error=>{console.error(error);process.exitCode=1;});

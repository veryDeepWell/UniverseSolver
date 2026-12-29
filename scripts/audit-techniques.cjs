// Compare the local catalogue and selected battle hooks with OSPRODWin4.8.0.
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
function collect(obj,predicate,found=[]){
  if(obj&&typeof obj==='object'){
    if(predicate(obj))found.push(obj);
    for(const v of Object.values(obj))collect(v,predicate,found);
  }
  return found;
}
async function audit(){
  const T=HSR_TEAM,tech=T.techniqueRules,skills=await release('AvatarSkillConfig'),maze=await release('MazeSkill');
  const ids=Object.keys(T.models).filter(id=>T.canonical(id)===id);
  assert.equal(ids.length,96);
  for(const id of ids){
    const key=id+'07',s=skills.find(x=>x.SkillID===Number(key)&&x.Level===1);
    assert.equal(s.SkillCategory,'Maze',key);
    assert.deepEqual(s.ParamList.map(x=>x.Value),HSR_DATA.character_skills[key].params?.[0]??[],key);
    const cost=maze.find(x=>x.RelatedAvatarSkill===s.SkillID).MPCost;
    if(id==='1506'){
      assert.equal(cost,1);
      const bean=await load('Config/ConfigAdventureAbility/LocalPlayer/LocalPlayer_SilverWolf999_00_Ability');
      assert.ok(collect(bean,o=>o.CostMP===1&&o.EnterBattleSelectTargetType==='FirstHitTarget').length);
      assert.equal(tech.cost(id),0); // Separate summon from overworld auto-kill.
    }else assert.equal(tech.cost(id),cost,id);
    if(s.ShowStanceList[0].Value)assert.equal(T.techniqueType(id),'attack',id);
  }
  const players=await release('AdventurePlayer');
  async function abilities(id){
    const player=players.find(x=>x.AvatarID===Number(id));
    const key=path.basename(player.PlayerJsonPath).replace('LocalPlayer_','Avatar_').replace('_Config.json','_Ability');
    return (await load('Config/ConfigAbility/Avatar/'+key)).AbilityList.filter(x=>x.Name.includes('Maze'));
  }
  for(const id of ['1303','1412','1414','1502','1510','1515']){
    const hooks=await abilities(id);
    assert.equal(skills.find(x=>x.SkillID===Number(id+'02')).SPBase.Value,30,id);
    assert.ok(collect(hooks,o=>o.SkillType==='ControlSkill02'&&o.AutoCast).length,id);
    const mods=collect(hooks,o=>o.$type?.endsWith('ModifySkillPropertyByName')&&(!o.SkillTriggerKeyList||o.SkillTriggerKeyList.includes('Skill02')));
    assert.deepEqual(mods.flatMap(o=>o.Properties),[{PropertyType:'BPNeed',OperatorType:'Mul'}],id);
  }
  const f=await abilities('1220');
  assert.ok(collect(f,o=>o.WriteToKey==='MDF_WaveStageCount').length);
  assert.ok(collect(f,o=>o.StanceValue?.FixedValue?.Value===30&&o.AttackType==='Maze').length);
  for(const name of ['PlayerBoy_40','PlayerGirl_40']){
    const a=await load('Config/ConfigAdventureAbility/LocalPlayer/LocalPlayer_'+name+'_Ability');
    const roll=collect(a,o=>o.CompareType==='GreaterEqual'&&o.DynamicKey?.Value==='_random')[0];
    assert.deepEqual(roll.CompareValue.PostfixExpr.FixedValues.map(x=>x.Value),[.6,100]);
    assert.ok(collect(a,o=>o.DynamicKey?.Value==='_no_ssr_times').length);
  }
  const av=await load('Config/ConfigAdventureAbility/LocalPlayer/LocalPlayer_Aventurine_00_Ability');
  assert.equal(collect(av,o=>o.DynamicKey?.Value==='_sum_probability')[0].Value.PostfixExpr.DynamicHashes.length,3);
  console.log('OSPRODWin4.8.0: 96 techniques, costs, 6 automatic skills, Feixiao, two Trailblazer forms and Aventurine verified.');
}
audit().catch(error=>{console.error(error);process.exitCode=1;});

// Run with a raw48 directory, or without arguments for the pinned public release.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const C=require('../src/encounters');
const root='https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/dde48a7383175f4f12782d145f57c3054d3a5c93/';
async function load(file){
  if(process.argv[2])return JSON.parse(await fs.readFile(path.join(process.argv[2],path.basename(file)+'.json'),'utf8'));
  const r=await fetch(root+(file.includes('/')?file:'ExcelOutput/'+file)+'.json',{signal:AbortSignal.timeout(60000)});
  if(!r.ok)throw Error(file+' '+r.status);
  return r.json();
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' != '+y);
async function audit(){
  const maze=(await load('ChallengeMazeConfig')).find(x=>x.ID===15);
  assert.deepEqual(maze.EventIDList1,[30001151]);
  const stage=(await load('StageConfig')).find(x=>x.StageID===maze.EventIDList1[0]);
  const waves=C.setup({encounter:'memory15'});
  assert.deepEqual(waves.map(w=>w.map(e=>e.id)),stage.MonsterList.map(w=>Object.values(w)));
  const buff=(await load('MazeBuff')).find(x=>x.ID===maze.MazeBuffID);
  near(buff.ParamList[0].Value,.35);
  const hard=(await load('HardLevelGroup')).find(x=>x.Level===stage.Level&&x.HardLevelGroup===stage.HardLevelGroup);
  const configs=await load('MonsterConfig'),templates=await load('MonsterTemplateConfig');
  const skills=await load('MonsterSkillConfig'),groups=await load('EliteGroup');
  for(const enemy of waves.flat()){
    const m=configs.find(x=>x.MonsterID===enemy.id),template=templates.find(x=>x.MonsterTemplateID===m.MonsterTemplateID);
    const group=groups.find(x=>x.EliteGroup===m.EliteGroup);
    const stat=k=>template[k+'Base'].Value*m[k+'ModifyRatio'].Value*hard[k+'Ratio'].Value*group[k+'Ratio'].Value;
    assert.equal(enemy.level,stage.Level);
    near(stat('HP'),enemy.hp);near(stat('Speed'),enemy.speed);near(stat('Stance')/3,enemy.toughness);
    near(stat('Attack'),C.level65.attack);near(template.StatusResistanceBase.Value+hard.StatusResistance.Value,enemy.effectRes);
    near(hard.StatusProbability.Value,C.level65.effectHit);
    near(m.DebuffResist.find(x=>x.Key==='STAT_CTRL')?.Value.Value??0,enemy.controlRes);
    assert.deepEqual(m.StanceWeakList,enemy.weaknesses);
    for(const element of C.elements)near(m.DamageTypeResistance.find(x=>x.DamageType===element)?.Value.Value??0,enemy.resistances[element]);
    for(const id of m.SkillList){
      const s=skills.find(x=>x.SkillID===id);
      if(!s.SPHitBase?.Value)continue;
      const hit=C.attack(id);
      near(hit.power,stat('Attack')*s.ParamList[0].Value);
      near(hit.energy,s.SPHitBase.Value);
      if(hit.splash)near(hit.splash*hit.power,stat('Attack')*s.ParamList[1].Value);
      if(s.DamageType)assert.equal(hit.element,s.DamageType);
    }
  }
  const ai=await load('Config/ConfigAI/Monster_W1_Gepard_00_AI');
  const order=ai.DecisionList.map(d=>{
    const p=d.ConsiderAxisList[0].Predicate;
    return [(p.PredicateList?.[0]||p).CompareValue.FixedValue.Value,d.RootTask.TaskList.at(-1).SkillName,d.RootTask.TaskList[0].ResetValue.FixedValue.Value];
  }).sort((a,b)=>a[0]-b[0]);
  assert.deepEqual(order,[[1,'Skill01',2],[2,'Skill02',3],[3,'Skill12',4],[4,'Skill03',5],[5,'Skill04',1]]);
  const ability=await load('Config/ConfigAbility/Monster/Monster_W1_Gepard_00_Ability');
  const guard=ability.GlobalModifiers.MMonster_W1_Gepard_00_BlockDamage;
  assert.ok(guard._CallbackList.some(x=>x.Event==='OnAfterBeingAttacked'));
  assert.ok(ability.AbilityList.find(x=>x.Name.endsWith('Skill12_Phase02')).OnStart.some(x=>x.ModifierName?.Value==='MCommon_Servant'));
  console.log('Verified 4.8 stage, both waves, level scaling, resistances, enemy attacks and Gepard AI.');
}
audit().catch(error=>{console.error(error);process.exitCode=1;});

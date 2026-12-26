// Optional external checks against the pinned release. Pass the raw48 cache directory for offline use.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const base='https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/dde48a7383175f4f12782d145f57c3054d3a5c93/';
async function load(file,cache){
  if(process.argv[2])return JSON.parse(await fs.readFile(path.join(process.argv[2],cache+'.json'),'utf8'));
  const r=await fetch(base+file,{signal:AbortSignal.timeout(45000)});
  if(!r.ok)throw Error(r.status+' '+file);
  return r.json();
}
const avatar=name=>load('Config/ConfigAbility/Avatar/Avatar_'+name+'_'+(name==='Sunday'?'10':'00')+'_Ability.json','rules09-'+name);
function* nodes(x){
  if(x&&typeof x==='object'){
    yield x;
    for(const child of Object.values(x))yield* nodes(child);
  }
}
async function audit(){
  const hits=await load('ExcelOutput/MonsterSkillConfig.json','MonsterSkillConfig');
  for(const [id,n] of [[100402001,10],[100402004,15],[100202001,10]])
    assert.equal(hits.find(x=>x.SkillID===id)?.SPHitBase.Value,n,String(id));
  for(const name of ['Tingyun','Sunday','Huohuo','Phainon']){
    const source=await avatar(name);
    const key=name==='Huohuo'?'FixedAddMaxSPRatio':'FixedAddValue';
    const list=source.AbilityList.filter(x=>name==='Phainon'?x.Name.includes('Maze'):x.Name.includes('Skill03'));
    assert.ok([...nodes(list)].some(x=>x.$type==='RPG.GameCore.ModifySPNew'&&x[key]),name);
  }
  const cones=await load('Config/ConfigAbility/EquipmemtAbility.json','rules09-EquipmemtAbility.json');
  for(const id of [20008,20012,20013,21004,21007,21021,24003]){
    const all=[...nodes(cones.AbilityList.find(x=>x.Name==='Ability'+id))];
    assert.ok(all.some(x=>x.$type==='RPG.GameCore.ModifySPNew'&&x.AddValue),String(id));
    if([20012,20013,21004].includes(id))assert.ok(all.some(x=>x.Event==='OnListenTurnEnd'),String(id));
  }
  const rin=await avatar('TohsakaRin');
  assert.ok([...nodes(rin)].some(x=>x.$type==='RPG.GameCore.SetDynamicValueByBPChange'&&x.ValueType==='UnclampedDelta'));
  const pearl=await avatar('Pearl'),key='MAvatar_Pearl_00_Skill04_Buff';
  const buff=[...nodes(pearl.AbilityList)].find(x=>x.ModifierName?.Value===key&&x.DynamicValues);
  assert.equal(buff.InheritCaster,'TargetSelf');
  assert.deepEqual(Object.keys(buff.DynamicValues),['MDF_PropertyValue']);
  assert.ok([...nodes(pearl.GlobalModifiers[key])].some(x=>x.ReadTargetType?.Alias==='ModifierOwnerEntity'));
  console.log('Release 4.8 resource and Pearl source checks passed.');
}
audit().catch(error=>{console.error(error);process.exitCode=1;});

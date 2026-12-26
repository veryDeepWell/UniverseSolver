// Optional external evidence check. No network or dump required to run the solver or its tests.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const base='https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Avatar/';
const profiles={Gepard:-80,Mydeimos:-80,FuXuan:-70,Bailu:-70,Huohuo:-70,Advanced_Huohuo:-70,GlobalSkill_Castorice:-69};
function* nodes(x){
  if(x&&typeof x==='object'){
    yield x;
    for(const child of Object.values(x))yield* nodes(child);
  }
}
async function load(id){
  if(process.argv[2])return JSON.parse(await fs.readFile(path.join(process.argv[2],'rules08-'+id+'.json'),'utf8'));
  const folder=id.includes('_')?id.split('_')[0]+'/':'';
  const url=base+folder+'Avatar_'+id+'_00_Ability.json';
  const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error(response.status+' '+url);
  return response.json();
}
async function audit(){
  for(const [id,priority]of Object.entries(profiles)){
    const data=await load(id);
    const callbacks=[...nodes(data)].filter(item=>item.Event==='OnLimboWaitHeal');
    assert.deepEqual(callbacks.map(item=>item.Priority),[priority],id);
    const insert=[...nodes(callbacks)].find(item=>item.InsertAbilityPriority);
    assert.equal(insert.InsertAbilityPriority,priority===-80?'AvatarReviveSelf':'AvatarReviveOthers',id);
    const ability=data.AbilityList.find(a=>a.Name===insert.AbilityName.Value);
    assert.ok(ability,id);
    const tasks=[...nodes(ability)].filter(o=>o.$type);
    const has=type=>tasks.findIndex(t=>t.$type==='RPG.GameCore.'+type);
    if(id==='GlobalSkill_Castorice'){
      assert.equal(tasks[has('SetHP')].ModifyValue.FixedValue.Value,1);
      const moon=data.GlobalModifiers.MAvatar_GlobalSkill_Castorice_DeathTime._CallbackList;
      for(const event of ['OnHPChange','OnListenInitShield'])assert.ok([...nodes(moon.find(c=>c.Event===event))].some(x=>x.$type?.endsWith('.RemoveSelfModifier')));
      const tick=[...nodes(moon.find(c=>c.Event==='OnPhase1'))];
      assert.ok(tick.some(x=>x.CompareValue?.FixedValue?.Value===2));
      assert.ok(tick.some(x=>x.$type?.endsWith('.ForceKill')&&x.AllowRevive));
    }else if(id==='Gepard')assert.ok(has('SetHP')>=0);
    else assert.ok(has('DispelStatus')>=0&&has('HealHP')>has('DispelStatus'),id);
    console.log(id,priority,insert.InsertAbilityPriority,ability.Name);
  }
}
audit().catch(error=>{console.error(error);process.exitCode=1;});

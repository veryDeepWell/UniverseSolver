// HSR 4.8 release snapshot dde48a7383175f4f12782d145f57c3054d3a5c93.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
global.window=global;
require('../data/game-data');
const dir=process.argv[2]||path.join(__dirname,'../artifacts/test-results/raw48');
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
const rows=Object.values(read('RelicSetSkillConfig.json'));
const configs=['Equip_RelicAbility','RelicAbility'].map(name=>read('rules09-'+name+'.json.json').AbilityList);
const pairs={
  101:[[.1],[]],102:[[.12],[.06,.1]],103:[[.15],[.2]],104:[[.1],[.25,2]],
  105:[[.1],[.05,5]],106:[[.08],[.5,.08,5]],107:[[.1],[.12,.12]],
  108:[[.1],[.1,.1]],109:[[.1],[.2,1]],110:[[.1],[.25]]
};
const triggers={
  51011:'OnEnterBattle',51021:'OnBeforeHitAll',51031:'OnStack',
  51041:'OnBeforeSkillUse OnStack',51051:'OnAfterAttack OnAfterBeingAttacked OnStack',
  51060:'OnStack',51061:'OnPhase1',51071:'OnBeforeHitAll OnAfterSkillUse OnStack OnAfterAttack',
  51081:'OnBeforeHitAll',51091:'OnBeforeSkillUse OnStack',51101:'OnAfterSkillUse'
};
function events(node,result=new Set()){
  if(node&&typeof node==='object'){
    if(node.Event)result.add(node.Event);
    for(const child of Object.values(node))events(child,result);
  }
  return result;
}
for(const [id,pair] of Object.entries(pairs))pair.forEach((params,i)=>{
  const found=rows.filter(r=>r.SetID===Number(id)&&r.RequireNum===2*(i+1));
  assert.equal(found.length,1,id);
  const [row]=found;
  assert.deepEqual(row.AbilityParamList.map(p=>p.Value),params,id);
  assert.deepEqual(HSR_DATA.relic_sets[id].properties[i],
    row.PropertyList.map(p=>({type:p.FODBMMCKAEN,value:p.MNDFOPKBHKP.Value})),id);
  const key='5'+id+i;
  assert.equal(row.AbilityName,triggers[key]?'Ability'+key:'',id);
  if(!triggers[key])return;
  for(const list of configs){
    const abilities=list.filter(a=>a.Name===row.AbilityName);
    assert.equal(abilities.length,1,key);
    assert.deepEqual(events(abilities[0]),new Set(triggers[key].split(' ')),key);
    if(key==='51061')for(const token of ['HealHP','HealByTargetMaxHP','LessEqual','ModifySPNew'])
      assert.ok(JSON.stringify(abilities[0]).includes(token),token);
  }
});
console.log('14.01: 20 set rows and 11 ability event sets in both 4.8 configurations verified.');

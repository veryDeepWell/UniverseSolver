// Exercise the planner with isolated storage and no network.
const assert=require('node:assert/strict');
global.window=global;
for(const file of ['data/game-data','data/supplements','data/aha','src/database','src/optimizer-engine',
  'src/equipment-effects','src/team-engine','src/set-engine','src/relic-engine','src/phenomena'])require('../'+file);
let saved;
const handlers={},modal={showModal(){this.open=true;}};
const root={addEventListener(type,fn){handlers[type]=fn;},querySelector(key){return key==='[data-dialog]'?modal:{focus(){}};}};
global.document={querySelector:()=>root};
global.localStorage={getItem:()=>null,setItem:(key,json)=>{saved=JSON.parse(json);}};
global.location={hash:'#plan/build'};
global.scrollTo=()=>{};
require('../src/planner');

for(const id of Object.keys(HSR_DATA.characters)){
  const overview=USPlan.buildOverview(id,true);
  assert.equal(overview.match(/<dt>/g)?.length,4,id);
  assert.doesNotMatch(overview,/NaN|undefined|Infinity/,id);
}
assert.equal(saved,undefined,'Browsing builds must not change the active plan');
USPlan.openBuild('1515');
assert.deepEqual(saved.members,['1515']);
assert.match(root.innerHTML,/Билд · Астра Яо/);
assert.match(root.innerHTML,/Сияй как она/);
assert.match(root.innerHTML,/4\s?000 силы атаки/);
assert.match(root.innerHTML,/Восст\. энергии<strong>19,44%/);
assert.equal(root.innerHTML.match(/43,2%/g)?.length,2);
assert.doesNotMatch(root.innerHTML,/data-form="build"/);
for(const id of ['1514','1217','1309'])USPlan.openBuild(id);
USPlan.openBuild('1515');
assert.deepEqual(saved.members,['1515','1514','1217','1309']);
assert.equal(saved.hero,'1515');
assert.match(root.innerHTML,/data-form="build"/);
assert.match(root.innerHTML,/data-action="hero-1515"\s+aria-pressed="true"/);
assert.equal(root.innerHTML.match(/class="plan-info"/g)?.length,4);
assert.doesNotMatch(USPlan.buildOverview('1002',true),/data-plan-build/);
USPlan.openBuild('1002');
assert.deepEqual(saved.members,['1515','1514','1217','1309']);
console.log('Verified build previews, partial team, selection and full-team comparison controls.');

assert.match(root.innerHTML,/name="incomingPower"/);
assert.match(root.innerHTML,/name="incomingEnergy"/);
assert.match(root.innerHTML,/name="castoriceOwned"/);
const submit=(form,fields)=>handlers.submit({preventDefault(){},target:{dataset:{form},fields,closest(){return null;}}});
global.FormData=class extends Map{constructor(form){super(Object.entries(form.fields));}};
FormData.prototype.getAll=function(key){return this.get(key)||[];};
assert.match(root.innerHTML,/name="techniquePoints"/);
submit('prebattle',{technique:['1515','1514'],techniquePoints:'3','hp-1514':'65'});
assert.deepEqual(saved.scenario.prebattle,[{id:'1515'},{id:'1514'}]);
assert.equal(saved.scenario.techniquePoints,3);
assert.deepEqual(saved.scenario.startingHP,{1514:65});
assert.equal(saved.scenario.entryId,undefined);
assert.match(root.innerHTML,/Расход · 2 из 3/);
submit('prebattle',{technique:[]});
assert.equal(saved.scenario.techniquePoints,undefined);
assert.equal(saved.scenario.startingHP,undefined);
const general={enemyEffectRes:'40',enemyDefenseBonus:'0',enemyMitigation:'0',incomingPower:'2150',incomingEnergy:'6.5',incomingResistance:'25',incomingReduction:'10',incomingArea:'on',castoriceOwned:'on',incomingElement:'Ice'};
submit('scenario',general);
assert.equal(saved.scenario.incomingArea,true);
assert.equal(saved.scenario.castoriceOwned,true);
assert.equal(saved.scenario.incomingPower,2150);
assert.equal(saved.scenario.incomingEnergy,6.5);
assert.equal(saved.scenario.incomingResistance,.25);
assert.equal(saved.scenario.incomingReduction,.1);
assert.equal(saved.scenario.incomingElement,'Ice');
assert.match(root.innerHTML,/name="incomingArea" type="checkbox" checked/);
const scene={...saved.scenario,targets:1,cycles:1,allowPartial:true,energyPercent:0,toughness:0,incomingPower:1e6};
const input=HSR_TEAM.battleInput(['1106'],{1106:{...HSR_TEAM.defaults('1106',HSR_DATA),speed:30}},scene,HSR_DATA);
submit('replay',{replay:JSON.stringify(input)});
assert.match(modal.innerHTML,/щит поглотил/);
assert.match(modal.innerHTML,/Лунный кокон/);
assert.doesNotMatch(modal.innerHTML,/NaN|undefined|Infinity/);
delete general.incomingArea;delete general.castoriceOwned;general.incomingElement='';
submit('scenario',general);
assert.equal(saved.scenario.incomingArea,false);
assert.equal(saved.scenario.castoriceOwned,false);
assert.equal(saved.scenario.incomingElement,undefined);
console.log('Verified incoming scenario form, percentages, checkboxes and replay log.');

assert.match(root.innerHTML,/Воспоминание 15, I/);
assert.match(root.innerHTML,/Свои волны/);
const custom={...general,encounter:'waves','wave-count':'2'};
for(let w=0;w<2;w++){
  const key='wave-'+w+'-0-';
  custom['wave-size-'+w]='1';
  const fields={name:'Контроль <'+w+'>',speed:100,level:65,hp:100,toughness:10,effectRes:10+w,controlRes:25,power:22,energy:5,hits:2,element:'Ice','weak-Ice':'on'};
  for(const el of HSR_TEAM.encounters.elements)fields['res-'+el]=el==='Ice'?0:20;
  for(const [name,value] of Object.entries(fields))custom[key+name]=String(value);
}
submit('scenario',custom);
assert.equal(saved.scenario.waves[1][0].effectRes,.11);
assert.equal(saved.scenario.waves[0][0].resistances.Physical,.2);
assert.deepEqual(saved.scenario.waves[0][0].weaknesses,['Ice']);
assert.match(root.innerHTML,/Контроль &lt;1&gt;/);
assert.ok(!Object.keys(saved.scenario).some(k=>k.startsWith('wave-')));
const wavesReplay=HSR_TEAM.battleInput(['8001'],{'8001':{...HSR_TEAM.defaults('8001',HSR_DATA),speed:125,policy:'basic'}},
  {...saved.scenario,allowPartial:true,focus:'8001',energyPercent:0},HSR_DATA);
submit('replay',{replay:JSON.stringify(wavesReplay)});
assert.match(modal.innerHTML,/волн пройдено 2\/2/);
assert.match(modal.innerHTML,/урон по волнам/);
assert.doesNotMatch(modal.innerHTML,/Контроль <1>|фаз пройдено/);
const debtReplay=HSR_TEAM.battleInput(['1511'],{'1511':{...HSR_TEAM.defaults('1511',HSR_DATA),eidolon:6,speed:125,policy:'basic'}},
  {...saved.scenario,allowPartial:true,focus:'1511',energyPercent:0},HSR_DATA);
submit('replay',{replay:JSON.stringify(debtReplay)});
assert.match(modal.innerHTML,/потеря HP от Долга Радости/);
assert.match(modal.innerHTML,/накоплено .*доступно до /);
assert.doesNotMatch(modal.innerHTML,/NaN|undefined|Infinity/);
console.log('Verified custom waves form, saved profiles, debt and replay summary.');

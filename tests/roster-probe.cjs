// Section 13. Isolate real casts at the first legal ultimate window.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
global.window=global;
for(const f of ['data/game-data','data/supplements','data/aha','src/equipment-effects','src/team-engine'])require('../'+f);
const T=HSR_TEAM,D=HSR_DATA,source=fs.readFileSync(require.resolve('../src/team-engine'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
const scene={targets:1,cycles:1,enemyLevel:80,toughness:0,initialSP:0,energyPercent:0,seed:42,audit:true,allowPartial:true};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function probe(body,ids=['1106'],options={},profiles={}){
  const c={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};c.window=c;
  const injected="const [a,b,c,d]=actors;const snap=(...xs)=>record(a,'test',0,'sample',null,{xs});"+body+";return {events,actors,sp,maxSP,turnSPSpent,initialStats,spirits:memories,aha,dummies,breakdown:[],memories:[]};";
  assert.ok(source.includes(marker));
  vm.runInNewContext(source.replace(marker,marker.replace('runUlts();',injected)),c);
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),hp:3000,baseHP:3000,def:0,baseDef:0,atk:1000,baseAtk:500,crit:0,speed:30,policy:'basic',...profiles[id]}]));
  return c.HSR_TEAM.simulate(ids,p,{...scene,...options},D,true);
}
const events=(r,kind)=>Array.from(r.events.filter(e=>e.kind===kind));
const samples=r=>events(r,'sample').map(e=>Array.from(e.xs));
const hits=r=>events(r,'damage-calculation');
const boss={encounter:'gepard'};
module.exports={T,D,source,scene,near,probe,events,samples,hits,boss};

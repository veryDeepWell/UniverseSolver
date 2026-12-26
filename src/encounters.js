// HSR 4.8 • ChallengeMazeConfig 15, side 1 • StageConfig 30001151.
// All numbers come from the release tables checked by scripts/audit-encounters.cjs.
(function installEncounters(root){
  const elements=['Physical','Fire','Ice','Thunder','Wind','Quantum','Imaginary'];
  const level65={level:65,attack:18*21.502996,hpRatio:73.85566,effectHit:.12,effectRes:.06};
  const guard=1002050,cannon=1002030,soldier=1002040,gepard=1004020;
  const templates={
    [guard]:['Стрелок Среброгривых Стражей',102.3,100,60,['Physical','Ice']],
    [cannon]:['Канонир Среброгривых Стражей',195.3,100,90,['Physical','Ice','Imaginary']],
    [soldier]:['Солдат Среброгривых Стражей',120.9,83,60,['Wind','Quantum']],
    [gepard]:['Гепард',1023,120,300,['Physical','Thunder','Imaginary']]
  };
  const skills={
    100205001:['Выстрел',3,10],100204001:['Удар солдата',3,10],
    100203001:['Обстрел',1.3,10,1],100203003:['Огневая поддержка',2.2,12,1.5],
    100402001:['Удар Гепарда',3,10],100402002:['Тяжёлый удар Гепарда',4.5,15],
    100402004:['Ледяной водопад',3.5,15]
  };
  function profile(id){
    const [name,base,speed,stance,weaknesses]=templates[id];
    const resistances=Object.fromEntries(elements.map(e=>[e,weaknesses.includes(e)?0:id===gepard&&e==='Ice'?.4:.2]));
    return {id,name,level:65,hp:base*level65.hpRatio,speed,toughness:stance/3,weaknesses:[...weaknesses],
      effectRes:level65.effectRes+(id===gepard?.2:.1),controlRes:id===gepard?.5:0,resistances};
  }
  function attack(skillId){
    const [name,ratio,energy,splash]=skills[skillId];
    return {skillId,name,power:ratio*level65.attack,level:65,element:skillId>=100402000?'Ice':'Physical',
      energy,hits:1,area:skillId===100402004,splash:splash?splash/ratio:0};
  }
  function check(waves){
    if(!Array.isArray(waves)||!waves.length||waves.length>5)throw Error('Выбери от одной до пяти волн.');
    for(const [w,wave] of waves.entries()){
      if(!Array.isArray(wave)||!wave.length||wave.length>5)throw Error('В каждой волне нужно от 1 до 5 врагов.');
      for(const [i,e] of wave.entries()){
        const invalid=key=>{throw Error('Волна '+(w+1)+', враг '+(i+1)+' · проверь поле «'+key+'».');};
        if(!e||typeof e.name!=='string'||!e.name.trim()||e.name.length>64)invalid('Имя');
        for(const [key,min,max,integer] of [['hp',1,1e9],['speed',1,1000],['toughness',0,1000],
          ['level',1,100,true],['effectRes',0,1],['controlRes',0,1],['power',0,1e7],['energy',0,100],['hits',1,10,true]]){
          const n=e[key];
          if(!Number.isFinite(n)||n<min||n>max||integer&&!Number.isInteger(n))invalid(key);
        }
        if(!elements.includes(e.element)||typeof e.area!=='boolean')invalid('Атака');
        if(!Array.isArray(e.weaknesses)||new Set(e.weaknesses).size!==e.weaknesses.length||e.weaknesses.some(x=>!elements.includes(x)))invalid('Уязвимости');
        if(!e.resistances||Object.keys(e.resistances).length!==7||elements.some(x=>!Number.isFinite(e.resistances[x])||e.resistances[x]<-1||e.resistances[x]>2))invalid('Сопротивления');
      }
    }
  }
  function setup(s){
    if(s.encounter==='memory15')return [[guard,cannon,cannon,soldier],[guard,gepard,cannon]].map(w=>w.map(profile));
    if(s.encounter==='waves'){
      check(s.waves);
      return s.waves.map(w=>w.map(e=>({name:e.name,hp:e.hp,level:e.level,speed:e.speed,toughness:e.toughness,
        weaknesses:e.weaknesses,resistances:e.resistances,effectRes:e.effectRes,controlRes:e.controlRes,
        attack:{name:e.name+' · атака',level:e.level,element:e.element,power:e.power,area:e.area,hits:e.hits,energy:e.energy}})));
    }
    return null;
  }
  const api={guard,cannon,soldier,gepard,level65,profile,attack,check,setup,elements,rulesSource:()=>installEncounters.toString()};
  root.HSR_ENCOUNTERS=api;
  if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);

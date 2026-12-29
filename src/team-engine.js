/* Discrete-event training-dummy simulation. No team tier lists. */
(function installTeam(root){
  const G=root.HSR_EQUIPMENT;
  const encounters=root.HSR_ENCOUNTERS||(typeof require==='function'&&require('./encounters.js'));
  if(!encounters)throw Error('Не загружены правила боёв.');
  const incomingRules=root.HSR_INCOMING||(typeof require==='function'&&require('./incoming.js'));
  if(!incomingRules)throw Error('Не загружены правила входящего урона.');
  const elements=['Physical','Fire','Ice','Thunder','Wind','Quantum','Imaginary'];
  const statusRules={
    controls:['freeze','entangle','imprisonment','strongReverberation'],
    kinds:['freeze','entangle','imprisonment','strongReverberation','atkDown','defDown','slow','healingBlock','mark','bleed','burn','shock','wind'],
    dots:['bleed','burn','shock','wind'],
    unsupported:['dominated','outrage','alienDream','actionLock','snarelock','terrified','happinessPuppet','grudgeAblaze'],
    chance:(base,hit,resistance,control=0,specific=0)=>Math.max(0,Math.min(1,base*(1+hit)*(1-Math.max(0,Math.min(1,resistance)))*(1-control)*(1-specific))),
    isControl(kind){return this.controls.includes(kind);}
  };
  function validateStatusScenario(s){
    const ratio=(v,label)=>{if(!Number.isFinite(v)||v<0||v>1)throw Error('Некорректное сопротивление: '+label);};
    function profile(p){
      if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Некорректный профиль статусов.');
      for(const key of ['effectRes','controlRes'])if(p[key]!==undefined)ratio(p[key],key);
      if(p.statusRes!==undefined){if(!p.statusRes||typeof p.statusRes!=='object'||Array.isArray(p.statusRes))throw Error('Некорректная карта сопротивлений статусам.');for(const [key,value]of Object.entries(p.statusRes)){if(!statusRules.kinds.includes(key)&&!['bleed','burn','shock','wind'].includes(key))throw Error('Неизвестное сопротивление статусу: '+key);ratio(value,key);}}
      if(p.immunities!==undefined&&(!Array.isArray(p.immunities)||p.immunities.some(k=>!statusRules.kinds.includes(k)&&!['bleed','burn','shock','wind','control'].includes(k))))throw Error('Неизвестный иммунитет.');
      if(p.buffs!==undefined){
        if(!Array.isArray(p.buffs))throw Error('Некорректные усиления врага.');
        for(const b of p.buffs)if(!b||!['defenseBonus','mitigation','speedPct','effectRes','controlRes','attackPct'].includes(b.kind)||!Number.isFinite(b.value)||b.value<0||b.value>1||!Number.isInteger(b.turns)||b.turns<1||b.turns>10||b.dispellable!==undefined&&typeof b.dispellable!=='boolean')throw Error('Некорректное усиление врага.');
      }
    }
    if(s.enemyStatusProfiles!==undefined){if(!Array.isArray(s.enemyStatusProfiles)||s.enemyStatusProfiles.length>(s.encounter==='gepard'?3:s.targets))throw Error('Некорректные профили статусов врагов.');s.enemyStatusProfiles.forEach(profile);}
    if(s.allyStatusProfiles!==undefined){if(!s.allyStatusProfiles||typeof s.allyStatusProfiles!=='object'||Array.isArray(s.allyStatusProfiles))throw Error('Некорректные профили статусов союзников.');for(const [id,p]of Object.entries(s.allyStatusProfiles)){if(!models[id])throw Error('Неизвестный союзник профиля статусов.');profile(p);if(p.buffs)throw Error('Усиления врага нельзя назначить союзнику.');}}
    if(s.initialDebuffs!==undefined){
      if(!Array.isArray(s.initialDebuffs))throw Error('Некорректные начальные ослабления.');
      for(const d of s.initialDebuffs)if(!d||!models[d.id]||!statusRules.kinds.includes(d.kind)||!Number.isInteger(d.turns)||d.turns<1||d.turns>10||!Number.isFinite(d.value)||d.value<0||d.value>1||d.removable!==undefined&&typeof d.removable!=='boolean'||d.delay!==undefined&&(!Number.isFinite(d.delay)||d.delay<0||d.delay>1)||d.power!==undefined&&(!Number.isFinite(d.power)||d.power<0||d.power>10000000)||statusRules.dots.includes(d.kind)&&(!Number.isFinite(d.power)||d.power<0||d.power>10000000))throw Error('Некорректное или неподдержанное начальное ослабление.');
    }
  }
  // Modern toughness units: ordinary basic = 10. No intermediate rounding.
  const breakRules={
    level80:3767.5533,
    efficiency:value=>Math.max(0,Math.min(4,value)),
    maxFactor:toughness=>.5+toughness/40,
    bleedBase:(hp,toughness,major=false)=>Math.min(hp*(major?.07:.16),2*3767.5533*(.5+toughness/40)),
    windStacks:(previous,major=false)=>Math.min(5,previous+(major?3:1))
  };
  // Shared numerical contract. Internal values retain IEEE-754 double
  // precision; display formatting never feeds back into combat state.
  const damageRules={
    precision:'float64-no-intermediate-rounding',
    resistance:(resistance,penetration=0)=>1-Math.max(-1,Math.min(.9,resistance-penetration)),
    defense:(attackerLevel,enemyLevel,reduction=0,bonus=0)=>(attackerLevel+20)/((enemyLevel+20)*Math.max(0,1+bonus-reduction)+attackerLevel+20),
    elationBase:(coefficient,elation,points)=>7535.107*coefficient*(1+elation)*(1+5*points/(points+240)),
    product(factors){const value=factors.reduce((product,factor)=>product*factor,1);if(!Number.isFinite(value))throw Error('Неконечный результат формулы урона.');return Math.max(0,value);}
  };
  // Amounts in the battle files are energy (SP) and shared skill points (BP).
  // Keep the two units separate at the simulation boundary.
  // Indices follow the one-based parameters of AvatarServantConfig.
  const companionRules={
    memories:{
      '1402':{name:'Швея',source:'04',hpRatio:5,hpFlat:6,speedRatio:4,body:true},
      '1407':{name:'Крылья Смерти',source:'03',fixedHP:34000,speedFlat:1,body:false},
      '1409':{name:'Ика',source:'04',hpRatio:1,body:true},
      '1413':{name:'Тьмуша',source:'04',hpRatio:5,speedFlat:4,body:true},
      '8007':{name:'Мемо',source:'04',hpRatio:2,hpFlat:4,speedFlat:1,body:true},
      '1415':{name:'Демиург',source:'03',hpRatio:1,body:false},
      '1512':{name:'Музыканты ясного неба',source:'04',hpRatio:1,speedRatio:2,body:true}
    },
    shared:['bronyaUlt','astaUlt','ruanSpeed','huohuoUlt','cipher','watchmaker','dahliaBE','fugueBreak','sundaySkill','sundayCrit','netherRoar','saverAura'],
    summons:{'1204':'lord','1112':'numby','1222':'fuyuan','1414':'dragon','1514':'sharkboo'},
    hasSummon(a){
      if(!a||a.defeated||a.departed)return false;
      const key=this.summons[a.id];
      return Boolean(a.memoryActive||(key==='fuyuan'?a.fuyuanActive:key==='dragon'?a.dragonActive:key));
    },
    base(id,p,hp,speed){
      const rule=this.memories[id],value=i=>i?p[i-1]:0;
      return {baseHP:rule.fixedHP??(hp*value(rule.hpRatio)+value(rule.hpFlat)),
        baseSpeed:speed*value(rule.speedRatio)+value(rule.speedFlat)};
    }
  };
  const copyRules={
    effects:['SingleAttack','Blast','AoEAttack','Bounce'],
    // Only restore state borrowed by these handlers. Other gains, including
    // reactions from allies, belong to the battle even during a replay.
    borrowed:{
      '1014':['resonance','resonanceEarned','resource'],
      '1212':['syzygy','resource','distance','transmigration','jingliuPen'],
      '1401':['answers']
    }
  };
  const resourceRules={
    alternate:{'1220':6,'1308':9,'1407':34000,'1408':12,'1415':24,'1506':60,'1511':8},
    fixed:['fixed','fixed-technique','ally-fixed','ally-percent','percent','floor'],
    threshold(actor,base){
      if(actor.id==='1415'&&actor.ripple)return 12;
      if(actor.id==='1221')return 120;
      return this.alternate[actor.id]??base;
    },
    cap(actor,base){
      if(actor.id==='1014')return base+(actor.s.eidolon>=6?200:120);
      if(actor.id==='1507')return base+80;
      if(actor.id==='1512'&&actor.fever&&actor.s.eidolon>=6)return 2*base;
      return base;
    },
    credit(before,amount,limit,rate){
      if(![before,amount,limit,rate].every(Number.isFinite)||amount<0||limit<0||rate<0)
        throw Error('Некорректное начисление ресурса.');
      const requested=amount*rate,actual=Math.min(requested,Math.max(0,limit-before));
      return {before,amount,rate,requested,actual,after:before+actual,overflow:requested-actual,limit};
    }
  };
  function validateDamageScenario(s){
    if(!s||typeof s!=='object'||Array.isArray(s))throw Error('Некорректные условия боя.');
    const names=['Physical','Fire','Ice','Thunder','Wind','Quantum','Imaginary'];
    const profile=(value,label)=>{
      if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Некорректный профиль RES: '+label);
      for(const [element,resistance]of Object.entries(value))if(!names.includes(element)||!Number.isFinite(resistance)||resistance< -1||resistance>.9)throw Error('RES должен быть от −100% до 90%: '+label+'/'+element);
    };
    for(const key of ['castoriceOwned','incomingArea'])if(s[key]!==undefined&&typeof s[key]!=='boolean')throw Error('Некорректный флаг '+key);
    if(s.incomingElement!==undefined&&!names.includes(s.incomingElement))throw Error('Некорректный элемент атаки.');
    for(const [key,min,max]of [['incomingEnergy',0,100],['incomingPower',0,1e7],['incomingResistance',-1,.9],['incomingReduction',0,1],['incomingVulnerability',0,10],['incomingPenetration',0,2]])
      if(s[key]!==undefined&&(!Number.isFinite(s[key])||s[key]<min||s[key]>max))throw Error('Некорректный параметр '+key);
    if(s.enemyResistances!==undefined)profile(s.enemyResistances,'enemyResistances');
    if(s.targetResistances!==undefined){
      const count=s.encounter==='gepard'?3:s.targets;
      if(!Array.isArray(s.targetResistances)||s.targetResistances.length>count)throw Error('Некорректное число индивидуальных профилей RES.');
      s.targetResistances.forEach((value,index)=>profile(value,'targetResistances/'+index));
    }
    for(const [key,max]of [['enemyMitigation',1],['enemyDefenseBonus',10]])if(s[key]!==undefined&&(!Number.isFinite(s[key])||s[key]<0||s[key]>max))throw Error('Некорректный множитель цели: '+key);
  }
  const models={
    '1415':{role:'support',notes:'Кирена E0: Воспоминания, Будущее, зона истинного урона, первая активация ульт команды, Демиург SPD 0 и оды. Политика Демиурга: сначала ода основному кору, затем неполученные оды союзников; иначе атака. Подробные границы — FINAL_ROSTER.md.'},
    '1505':{role:'dps',notes:'Эванесса E0: энергия ↔ Настоящий хит без рекурсивного удвоения, Учитель Лиса за 240 накопленной энергии, дополнительные отскоки ульты, Радость от CD, перенос Хита предыдущих участников и истёкших порций.'},
    '1506':{role:'dps',notes:'Серебряный Волк ур. 999 E0: Скрытые очки вместо энергии, Непобедимый игрок на три усиленные базовые, 100 отскоков, коробочки и усиленный навык Радости. Выбор подарка коробочки — параметр сценария; скрытые вероятности не выдумываются.'},
    '1510':{role:'dps',notes:'Химеко: Нова E0: общий заряд поддержки, Звездопроходец, два протокола, 6 лучей и импульсы ульты. Политика поддержки: компаньоны Освоения используют её перед своим обычным действием, прочие союзники — только по явной настройке. Политика не перебирается.'},
    '1512':{role:'support',notes:'Зарянка: Яснопея E0: Музыканты ясного неба, Настроение, Раж с отдельным отсчётом SPD 140, HP-урон, бафы от полученного Настроения и Особый гость. Игнорирование DEF не даёт выигрыша при DEF 0.'},
    '1513':{role:'dps',notes:'Авантюрин: Прибой E0: Пыл, Юмор от атак команды, внеочередной навык Радости и усиление следующего Мига Ахи. В одиночку на Пути Радости навыки Радости считаются бонус-атаками; длительность Хита 3 хода.'},
    '1413':{role:'dps',notes:'Темень E0: Тьмуша SPD 160, отдельный HP, Мемория от потери HP и действий духов, усиленное исчезновение, Загадка тьмы и крит. урон духов. Без входящих атак заряд набирается только от собственных расходов HP и действий команды.'},
    '8007':{role:'support',notes:'Первопроходец Памяти E0: Мемо SPD 130, заряд от энергии команды, продвижение и истинный урон основного кора, Эпос и совместная базовая. Поддержка владельца не переносится на духа: это эффект E1.'},
    '1501':{role:'dps',notes:'Искра E0: стрим до 20 расходов SP, подарки по seed, Взрыв вместо SP, Юмор, ход Ахи и отдельный урон Радости. Авто расходует доступные SP/Взрыв до лимита. Шанс подарка задаётся в условиях боя (по умолчанию 20%, предположение: распределения в снимке нет).'},
    '1502':{role:'support',notes:'Яо Гуан E0: Радость от SPD, зона, Юмор, дополнительный ход Ахи за 20 Юмора, RES PEN и Великая удача после атак. Настоящий хит хранит независимые длительности.'},
    '1503':{role:'sustain',notes:'Жемчуг E0: DEF-атаки и лечение, бессрочный Настоящий хит, Глубокое обучение кора, продвижение и усиленные базовые. Болванки не атакуют: поглощение урона не расходуется. В команде из четырёх Радостей выдаёт отдельный ход с временным Хитом и Юмором.'},
    '8009':{role:'support',notes:'Первопроходец Радости E0: Юмор после атак, Настоящий хит, командное восстановление энергии, продвижение кора или немедленный навык Радости. Дополнительный урон навыка учитывает максимальный Настоящий хит команды.'},
    '1504':{role:'dps',notes:'Эшвейл E0: Приманка, три заряда, бонус-атаки после атак союзников, Прожорливость и усиленная бонус-атака ульты. Нет добиваний и переходов на новую Приманку при бесконечном HP.'},
    '1507':{role:'dps',notes:'Мортенакс Блэйд E0: HP-урон, Безмерная ярость с отсчётом SPD 70, бесплатный навык, бонус-атака за 9 атак и энергия с переполнением 80. Без входящих атак нет зарядов за полученные удары.'},
    '1508':{role:'dps',notes:'Рин Тосака E0: энергия камней от расходов/возвратов SP, усиленный навык с расходом лишних SP до остатка 2, командный CD, совместная бонус-атака с Арчером и лимит SP +2. Камни считаются отдельно от энергии ульты.'},
    '1509':{role:'dps',notes:'Гильгамеш E0: Энтузиазм от действий союзников, скорость, энергия от ульт команды, постоянный режим навыков после 10 зарядов, совместная бонус-атака с Сэйбер. DEF ignore не усиливает урон при DEF 0.'},
    '1402':{role:'dps',notes:'Аглая E0: Швея с отдельными HP, ходами и SPD, Связующая нить, Высшая форма с отсчётом SPD 100, совместная базовая и ATK от скорости. Умения духа ур. 6. Адресные бафы не наследуются автоматически.'},
    '1407':{role:'dps',notes:'Кастория E0: Новое цветение от потери HP и лечения, включая избыточное с лимитом на действие, бесплатные навыки, Крылья Смерти SPD 165 и полный цикл дыханий с завершением. Техники и воскрешение без входящего урона не срабатывают.'},
    '1409':{role:'sustain',notes:'Гиацина E0: Ика с HP и SPD 0, накопление исходящего лечения, пассивное лечение после потери HP, дополнительная атака после действий Гиацины в После дождя, командный HP и след SPD >200. Избыточное лечение входит в накопление.'},
    '1408':{role:'dps',notes:'Фаенон E0: Ядро пламени, Каослана с 8 специальными действиями и уходом союзников, Бедствие, усиленные атаки и завершающий удар. Авто чередует набор Бедствия базовыми и расход 4 усиленным навыком; контратакующий навык не выбирается без входящих атак.'},
    '8001':{role:'dps',notes:'Первопроходец Разрушения E0, мужская форма: взрывной навык, выбор одиночной/взрывной ульты по числу целей, ATK и DEF за собственные пробития, начальная энергия. Другие Пути Первопроходца не могут быть в этой же команде.'},
    '8003':{role:'sustain',notes:'Первопроходец Сохранения E0, мужская форма: Воля магмы, усиленная базовая, DEF-ульт, малые щиты после действий и энергия от щита. Без атак болванок нет зарядов за входящие попадания. Один Путь Первопроходца на команду.'},
    '1001':{role:'sustain',notes:'Март 7 Сохранения: DEF-щит, массовая Заморозка и контратаки при тренировочных атаках по союзнику под щитом. Нельзя одновременно с Март Охоты.'},
    '1008':{role:'dps',notes:'Арлан E0: навык без SP за 15% максимального HP, рост урона от потерянного HP и взрывная ульта. HP не опускается ниже 1; лечение после убийств и защита от входящего урона здесь не активируются.'},
    '1110':{role:'sustain',notes:'Рысь E0: HP-базовая, Реакция выживания с прибавкой HP, лечение навыком/ультой и периодическое лечение на 3 хода с добавкой по цели навыка. Без атак противников нет энергии от получения удара.'},
    '1312':{role:'dps',notes:'Миша E0: количество ударов ульты от SP команды, энергия таланта, навык и отскакивающая ульта до 10 ударов с Заморозкой, EHR и крит. уроном по замороженным целям.'},
    '1014':{role:'dps',notes:'Сэйбер E0: Резонанс ядра, энергия до 480, Вспышка маны, навык с конвертацией зарядов, ульта с 10 отскоками и обязательная усиленная базовая. Подготовка техникой даёт ATK и Резонанс ядра.'},
    '1015':{role:'dps',notes:'Арчер E0: навык за 2 SP до пяти раз в ход, рост урона цепи, лимит SP +2, заряды ульты и бонус-атака с возвратом SP. Авто использует максимально доступную цепь, без перебора ротаций.'},
    '1404':{role:'dps',notes:'Мидей E0: HP-масштабирование, заряд от фактической потери HP, Кровная месть, бесплатный автоматический навык и дополнительный ход за 150 заряда. Без атак противников заряд зависит от расхода HP и лечения команды.'},
    '1412':{role:'support',notes:'Керидра E0: Боевые заслуги, заряд, Воинский титул, копия атакующего навыка перед оригиналом, ATK, SPD, CD навыка и RES PEN. Копия не тратит SP/HP/особые ресурсы и не даёт базовую энергию умения; некоторые атаки сохраняют пакетное приближение.'},
    '1414':{role:'sustain',notes:'Дань Хэн: Освободитель Пустошей E0: Соратник — адресат бафов, суммируемый щит до 300%, ATK Соратника, Душа дракона SPD 165 с продвижением, два усиленных действия и урон элемента Соратника. Не дух памяти.'},
    '1201':{role:'dps',notes:'Цинцюэ E0: случайные кости трёх мастей, добор за SP без конца хода, Закрытый конг, усиленная базовая без SP и четыре одинаковые кости ульты. Seed определяет добор; E4 и E6 не включены.'},
    '1207':{role:'support',notes:'Юйкун E0: две Ревущие тетивы с расходом на ходах союзников, ATK, криты ульты, командный мнимый бонус и усиленная базовая через ход. Расстановка скорости влияет на получателей бафов.'},
    '1215':{role:'support',notes:'Ханья E0: Ноша на первой цели, один возврат SP за две подходящие атаки, два возврата на наложение, DMG и ATK следа, адресные ATK/SPD ульты. Ноша не считается ослаблением.'},
    '1223':{role:'dps',notes:'Моцзэ E0: Жертва, Отсутствие со снятием собственной шкалы, девять зарядов, дополнительный урон и FUA раз за три расхода, возврат SP с перезарядкой, ульта как FUA. Соло не использует навык.'},
    '1224':{role:'dps',notes:'Март 7 Охоты E0: Учитель — адресат бафов, заряды от его атак/ульт, усиленная базовая с seed-проками, эффекты Пути Учителя, криты и BE после усиленной базовой. E2/E6 не включены.'},
    '1310':{role:'dps',notes:'Светлячок: Полное сгорание с отсчётом SPD 70, усиленные атаки, ATK → BE и собственное суперпробитие. Novaflare усиливает суперпробитие и продлевает состояние от пробитий. Техника добавляет огненную уязвимость перед уроном.'},
    '1315':{role:'dps',notes:'Бутхилл E0: Дуэль без завершения хода, Карманное преимущество от пробитий, усиленная базовая и повторный физический брейк. Начинает без сохранённых зарядов; основная цель — первая болванка.'},
    '1317':{role:'dps',notes:'Раппа E0: три усиленные базовые, эффективность, заряды от пробитий, дополнительный брейк и суперпробитие. Болванки считаются обычными: без дополнительного заряда/энергии за элитных врагов.'},
    '1321':{role:'support',notes:'Георгина E0: зона эффективности и суперпробития до слома, партнёр — первый кор, пятиударная FUA, SP и BE от лечения/щитов. Все цели уже имеют уязвимости; добавление уязвимости всё равно активирует её след.'},
    '8005':{role:'support',notes:'Первопроходец Гармонии E0: пять попаданий навыка, усиленное первое истощение, командный BE, суперпробитие от числа целей, энергия и задержка при сломе. Мужская форма; E4/E6 не включены.'},
    '1301':{role:'sustain',notes:'Галлахер E0: Мертвецки пьян с уязвимостью к пробитию, продвижение ультой, усиленная базовая и лечение от BE. Входящего урона у болванок нет.'},
    '1214':{role:'dps',notes:'Сюэи E0: BE → бонус урона, Карма от фактически истощённой стойкости, перенос избытка и трёхударная FUA. Ульта учитывает истощение стойкости.'},
    '1111':{role:'dps',notes:'Лука E0: Воля к битве, усиленная базовая с дополнительными ударами, Кровотечение и его подрыв, включая кровотечение пробития. При бесконечном HP обычное Кровотечение ограничено ATK.'},
    '1206':{role:'dps',notes:'Сушан E0: Стойка меча, гарантированная по пробитой цели, усиление ультой, скорость и продвижение при сломе. Возврат SP E1 не включён.'},
    '1108':{role:'dps',notes:'Сампо E0: пять отскоков навыка, Выветривание до 5, AoE-ульт и уязвимость к DoT, включая периодический урон пробития. Подрыв E4 не включён.'},
    '1221':{role:'dps',notes:'Юньли E0: навык с лечением, ульта за 120 энергии, Блок до следующего хода и чередование Вырубки/Истребления по следу. Тренировочные попадания включают обычные контратаки, энергию таланта и Истребление во время Блока.'},
    '1222':{role:'sustain',notes:'Линша E0: Фуюань SPD 90 с запасом действий, продвижение навыком/ультой, лечение, ATK и исцеление от BE, экстренная бонус-атака от потери HP. Стойкость, эффективность и уязвимость к пробитию участвуют в расчёте.'},
    '1225':{role:'support',notes:'Фуга E0: Молитва лисы, усиленная базовая, возврат первого SP, ослабление DEF. Экзостойкость 40%, суперпробитие 100%, задержка и командный BE при сломе.'},
    '1307':{role:'dps',notes:'Чёрный Лебедь E0: Аркан до 50, соседний DoT при 3 уровнях, сброс/сохранение Прозрением, EHR в урон, стаки от собственных атак и DoT союзников. Игнорирование DEF не даёт выигрыша при DEF 0.'},
    '1308':{role:'dps',notes:'Ахерон E0: отдельный ресурс с началом 5, 1 заряд за умение с ослаблением, переполнение до 3, Багровые узлы, три Клинка дождя, завершение и шесть ударов следа. Энергия и ERR не восстанавливают её ресурс.'},
    '1401':{role:'dps',notes:'Великая Герта E0: Интерпретация, Ответ, энергия от атак, повторяющийся навык, Вдохновение и усиленный навык, немедленный ход после ульты и бонусы двух Эрудиций. Основная болванка получает приоритет перераспределения.'},
    '1403':{role:'support',notes:'Трибби E0: командный RES PEN, зона получаемого урона, дополнительный HP-урон за поражённые цели, FUA после ульт союзников, энергия от их атак и HP от команды. Разбивка попаданий для Герцога требует сверки.'},
    '1405':{role:'dps',notes:'Анакса E0: пять попаданий с приоритетом разных целей, бесплатный дополнительный навык, бонус количества Эрудиций. У болванок все семь уязвимостей: Проявление качеств активно постоянно, новые уязвимости не добавляются.'},
    '1406':{role:'dps',notes:'Цифер E0: постоянная уязвимость, ATK навыка, FUA раз за собственный ход, запись фактически нанесённого неистинного урона, пороги SPD и истинный урон ульты без повторных множителей. Разбивка попаданий для Герцога требует сверки.'},
    '1410':{role:'dps',notes:'Гисиленса E0: четыре разных DoT, стартовая зона и SP, уязвимость навыка, дополнительные DoT зоны с лимитом 8 на цель за ход/атаку, подрыв ультой и урон от EHR. Кровотечение ограничено ATK при бесконечном HP цели.'},
    '1006':{role:'support',notes:'Серебряный Волк: имплант уязвимости, срез сопротивления и Баги. Novaflare учитывает первый слот, перенос импланта и массовую ульту.'},
    '1107':{role:'dps',notes:'Клара E0: базовая, AoE-навык, ульта и заряды усиленной контратаки. Тренировочные попадания включают метки Сварога, обычные и усиленные контратаки.'},
    '1112':{role:'dps',notes:'Топаз E0: Справка о задолженности, базовая и навык как бонус-атаки, Счетовод с SPD 80, продвижение от бонус-атак и два усиленных действия после ульты. Разбивка попаданий для Герцога требует сверки.'},
    '1209':{role:'dps',notes:'Яньцин E0: Эмпатическая связь, криты ульты, вероятностная бонус-атака и Заморозка, дополнительный ледяной урон и скорость следа. Расход HP союзником не снимает связь. Разбивка попаданий для Герцога требует сверки.'},
    '1213':{role:'dps',notes:'Пожиратель Луны E0: четыре уровня базовой, отдельные удары, Праведное сердце, Громкий рёв, Чешуя дракона вместо SP. Авто выбирает максимальное доступное усиление; политика базовых отключает усиление. Перебор ротаций не выполняется.'},
    '1217':{role:'sustain',notes:"Хохо Novaflare: стартовые энергия и талант, лечение, продление таланта ультой, ATK для высокоэнергетических союзников и спасение E2. Снятие ослаблений ждёт модели ослаблений союзников."},
    '1218':{role:'dps',notes:'Цзяоцю E0: Жаркий пепел до 5 уровней, Горение, уязвимость и зона урона ульт с шестью активациями на ходах противников, ATK от EHR, начальная энергия. Эйдолоны не используются.'},
    '1304':{role:'sustain',notes:'Авантюрин E0: базовая и урон от DEF, начальные и суммируемые щиты, КШ от DEF, Паника, случайные заряды ульты, заряды от бонус-атак союзников и семиударная бонус-атака. Болванки не дают заряды входящими атаками.'},
    '1313':{role:'support',notes:'Воскресенье E0: продвижение кора и поддержанных призывов/духов, урон и КШ навыка, Блаженный с CD и энергией не менее 40, возврат SP и начальная энергия. Гармония не продвигается навыком.'},
    '1314':{role:'dps',notes:'Яшма E0: взрывная базовая, Сборщик долгов с SPD и расходом HP, дополнительный урон от ATK Яшмы, заряды за поражённые цели, бонус-атаки, Залог до 50 и усиление двух бонус-атак ультой. Разбивка попаданий для Герцога требует сверки.'},
    '1004':{role:'dps',notes:"Вельт Novaflare: пять попаданий навыка, Невесомость, снижение DEF и SPD, задержки, командные стаки урона и конвертация ШПЭ."},
    '1302':{role:'dps',notes:'Аргенти E0: AoE, энергия за каждую поражённую цель, Апофеоз и шесть отскоков полной ульты. Авто ждёт 180 энергии; убийств и низкого HP у болванок нет.'},
    '1212':{role:'dps',notes:'Цзинлю: Сизигия, трансмиграция с продвижением и крит. шансом. Novaflare рассчитывает урон от HP и учитывает Лунный свет.'},
    '1303':{role:'support',notes:'Жуань Мэй E0: скорость союзников, урон навыка с масштабированием от эффекта пробития, зона RES PEN, энергия следа. Эффективность 50%, брейк таланта и задержка восстановления Цветением; BE задаётся в статах.'},
    '1309':{role:'support',notes:'Зарянка E0: бафы команды, начальное продвижение, Концерт с отдельным отсчётом SPD 90 и продвижением союзников, энергия за атаки и дополнительный физический урон с фиксированными критами.'},
    '1306':{role:'support',notes:'Искорка Novaflare: Шифр, Иллюзия, крит. урон и продвижение союзника, 6 SP от ульты с запасом переполнения. Подготовка техникой даёт 3 SP и 20 энергии.'},
    '1203':{role:'sustain',notes:'Лоча E0: лечение от ATK, автоматический навык без SP с перезарядкой, Цветок Бездны, поле лечения атакующего и остальных союзников, AoE-ульт. У болванок нет усилений для снятия.'},
    '1211':{role:'sustain',notes:'Байлу E0: лечение от HP, два случайных отскока с ослаблением, командная ульта и повышение максимального HP при избыточном лечении. Бодрость и воскрешение не срабатывают без атак и смертей.'},
    '1104':{role:'sustain',notes:'Гепард E0: ATK от DEF, щит команды, навык с Заморозкой, дополнительный урон и продвижение цели после разморозки. Авто использует базовые; навык можно включить политикой. Без входящих атак щит не расходуется.'},
    '1208':{role:'sustain',notes:'Фу Сюань E0: Матрица с HP и крит. шансом команды, HP-масштабирование базовой и ульты, лечение союзников и собственное восстановление HP. Расход HP союзником не перенаправляется Матрицей.'},
    '1002':{role:'dps',notes:'Дань Хэн E0: замедление от критических попаданий навыка, усиление ульты по замедленной цели, скорость следа и пробитие RES следующей атаки от умений союзников. Четыре удара навыка используют свои броски крита и замедления.'},
    '1109':{role:'dps',notes:'Хук E0: Горение, дополнительный урон и энергия таланта, усиленный взрывной навык после ульты, лечение и продвижение действия следов.'},
    '1210':{role:'dps',notes:'Гуйнайфэнь E0: Горение навыком и базовой, подрыв всех Горений ультой, Огненный поцелуй до трёх уровней, начальное продвижение. Авто: навык при отсутствии собственного Горения, иначе базовая.'},
    '1102':{role:'dps',notes:"Зеле Novaflare: бесплатный навык по порогу HP, добивания и дополнительные ходы, усиление и истинный урон E6. Пороговые эффекты требуют конечного HP."},
    '1220':{role:'dps',notes:'Фэйсяо E0: заряды от атак команды, бонус-атаки, усиление навыка и ульта. Удары ульты учитывают наличие стойкости цели.'},
    '1101':{role:'support',notes:'Броня E0: продвижение кора, баф урона, командная ульта, продвижение после базовой и основные следы.'},
    '1202':{role:'support',notes:'Тинъюнь E0: Благословение со снимком ATK на применении, дополнительный урон, энергия и баф урона ульты.'},
    '1106':{role:'support',notes:'Пела E0: базовые атаки, ульта, энергия таланта. Снижение DEF не усиливает урон по болванкам с нулевой DEF.'},
    '1009':{role:'support',notes:'Аста E0: пять отскоков навыка, Заряд, командная скорость, Горение и основные следы. Отскоки воспроизводятся по seed.'},
    '1103':{role:'dps',notes:'Сервал E0: взрывной навык, Шок, продление Шока ультой, дополнительный урон таланта и начальная энергия.'},
    '1013':{role:'dps',notes:'Герта выполняет вращение при снижении HP цели до 50% или ниже. Для срабатывания нужна цель с конечным запасом HP.'},
    '1105':{role:'sustain',notes:'Наташа E0: базовые атаки и генерация SP, лечение навыком и ультой при потере HP союзниками, периодическое исцеление и следы.'},
    '1003':{role:'dps',notes:'Химеко E0: навык, AoE-ульт, Горение, крит. шанс при высоком HP. При пробитии набирает заряды и запускает бонус-атаку; болванки обычного ранга.'},
    '1005':{role:'dps',notes:"Кафка Novaflare: заряды бонус-атак, подрывы DoT основной и соседних целей, командный ATK от ШПЭ и усиленные эйдолоны."},
    '1204':{role:'dps',notes:'Цзин Юань E0: Повелитель молний с собственной шкалой, скоростью и количеством ударов; навык и ульта AoE.'},
    '1305':{role:'dps',notes:'Рацио E0: собственное ослабление, шанс бонус-атаки от числа ослаблений, усиления следов и две активации метки ульты.'},
    '1205':{role:'dps',notes:'Блэйд: расход и восстановление HP, усиленная базовая, заряды и бонус-атака. В Novaflare урон масштабируется от HP, а Адский пейзаж повышает агрессию.'}
  };
  const aliases={'8002':'8001','8004':'8003','8006':'8005','8008':'8007','8010':'8009'};
  for(const [id,base] of Object.entries(aliases))models[id]={...models[base],notes:models[base].notes.replace('мужская форма','женская форма').replace('Мужская форма','Женская форма')+' Общая боевая механика с мужской формой, отдельный профиль характеристик.'};
  const canonical=id=>aliases[id]||id;
  models['1514']={role:'dps',notes:'Эллен · Сила укуса, Акулабу и Нулевая связь. Распределение стойкости отскоков, выбор метки и подсчёт источников усиления требуют сверки.'};
  models['1515']={role:'support',notes:'Астра Яо · усиление базовых атак и Нулевая связь. Порядок Синкоп и расход SP в цепочке требуют сверки.'};
  const catalogNovaflare=new Set(['1004','1005','1006','1102','1205','1212','1217','1306','1307','1310']);
  const novaflareModels=new Set(catalogNovaflare);
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const attackTechniques=new Set('1001 1005 1006 1008 1009 1015 1103 1105 1106 1107 1109 1111 1205 1206 1210 1213 1214 1215 1220 1301 1308 1310 1317 1402 1408 1505 1507 1510 1513 1514'.split(' '));
  const domainTechniques=new Set('1003 1004 1212 1218 1305 1309 1312 1321 1410 1415 1509 1511 8007'.split(' '));
  const techniqueType=id=>attackTechniques.has(canonical(id))?'attack':domainTechniques.has(canonical(id))?'domain':'prepare';
  const techniqueRules={
    waves:['1220','1308','1309','1310','1408','1506','1510'],
    targeted:['1412','1414','1503'],
    priority(id){
      if(['1407','1503'].includes(id))return -81;
      if(id==='1006')return -70;
      if(['1307','1406','1412','1414','1502','1506','1510','1511','1515'].includes(id))return -55;
      if(id==='1221')return 10001;
      if(['1001','1107','1215','1507'].includes(id))return -80;
      return techniqueType(id)==='attack'||['1218','1302','1314','1404','1501','1504','1509','8007'].includes(id)?-60:-80;
    },
    cost(id){return ['1408','1510'].includes(id)?2:id==='1506'?0:1;},
    capacity(ids){return 5+(ids.includes('1408')?3:0)+(ids.includes('1510')?3:0);},
    uses(step){return step.outcomes?.length??step.uses??1;},
    pulledMultiplier(p,count){return Math.min(p[5],p[2]+(count-1)*p[4]);}
  };
  function validatePrebattle(steps=[]){
    if(!Array.isArray(steps)||steps.length>11)throw Error('Некорректная подготовка к бою.');
    const seen=new Set();
    for(const step of steps){
      if(!step||typeof step.id!=='string'||!Object.hasOwn(models,step.id))throw Error('Неизвестная техника.');
      const id=canonical(step.id),validOutcome=v=>Number.isInteger(v)&&v>=0&&v<=(id==='1304'?2:1);
      if(seen.has(id))throw Error('Повтор техники. Укажи число применений в одной строке.');
      seen.add(id);
      if(step.ally!==undefined&&(!techniqueRules.targeted.includes(id)||typeof step.ally!=='string'||!Object.hasOwn(models,step.ally)))
        throw Error('Некорректный получатель техники.');
      if(id==='1503'&&step.ally===id)throw Error('Жемчуг не может передать образец себе.');
      if(step.uses!==undefined&&(id!=='1202'||!Number.isInteger(step.uses)||step.uses<1||step.uses>11))
        throw Error('Некорректное число применений техники.');
      if(step.pulled!==undefined&&(id!=='1220'||!Number.isSafeInteger(step.pulled)||step.pulled<1))
        throw Error('Укажи число притянутых Фэйсяо противников от 1.');
      if(step.outcome!==undefined&&(!['1304','8009'].includes(id)||!validOutcome(step.outcome)&&!(id==='8009'&&step.outcome==='roll')))
        throw Error('Недопустимый результат техники.');
      if(step.outcomes!==undefined&&(id!=='1304'||step.outcome!==undefined||!Array.isArray(step.outcomes)||
          !step.outcomes.length||step.outcomes.length>11||!Array.from(step.outcomes).every(validOutcome)))
        throw Error('Укажи от 1 до 11 результатов техники Авантюрина.');
    }
    if(steps.filter(step=>techniqueType(step.id)==='attack').length>1)
      throw Error('Бой может начать одна атакующая техника.');
    if(steps.filter(step=>techniqueType(step.id)==='domain').length>1)
      throw Error('Одновременно может действовать одно пространство техники.');
  }
  function preparation(ids,s){
    const steps=s.prebattle??[],cap=techniqueRules.capacity(ids),budget=s.techniquePoints??cap;
    validatePrebattle(s.prebattle);
    if(!Number.isInteger(budget)||budget<0||budget>cap)throw Error('Доступно от 0 до '+cap+' очков техники.');
    if(s.entryId!==undefined&&!ids.includes(s.entryId))throw Error('Инициатор боя вне команды.');
    if(s.enemyInitiates!==undefined&&typeof s.enemyInitiates!=='boolean')throw Error('Некорректный способ входа.');
    const attack=steps.find(step=>techniqueType(step.id)==='attack');
    if(s.enemyInitiates&&(attack||s.entryId))throw Error('Вход по атаке противника несовместим с атакой отряда.');
    if(attack&&s.entryId&&attack.id!==s.entryId)throw Error('Инициатор не совпадает с атакующей техникой.');
    if(s.startingHP!==undefined){
      if(!s.startingHP||typeof s.startingHP!=='object'||Array.isArray(s.startingHP)||Object.entries(s.startingHP)
        .some(([id,hp])=>!ids.includes(id)||!Number.isFinite(hp)||hp<=0||hp>100))throw Error('Начальные HP участника должны быть больше 0 и не выше 100%.');
    }
    let cost=0,uses=0;
    for(const step of steps){
      if(!ids.includes(step.id))throw Error('Техника персонажа вне команды.');
      if(step.ally&&!ids.includes(step.ally))throw Error('Получатель техники вне команды.');
      const n=techniqueRules.uses(step);
      uses+=n;cost+=n*techniqueRules.cost(step.id);
    }
    if(cost>budget)throw Error('Для подготовки нужно '+cost+' очков техники, доступно '+budget+'.');
    if(cost===budget&&steps.some(step=>step.id==='1506'))throw Error('Для призыва Боба нужно сохранить хотя бы 1 очко техники.');
    return {cost,uses,budget,attack:attack?.id};
  }
  // Project a saved plan onto a candidate without moving a targeted buff.
  function forTeam(ids,s){
    const result={...s};
    if(s.prebattle)result.prebattle=s.prebattle.filter(x=>ids.includes(x.id)&&(!x.ally||ids.includes(x.ally)));
    if(s.entryId&&!ids.includes(s.entryId))delete result.entryId;
    if(s.startingHP)result.startingHP=Object.fromEntries(Object.entries(s.startingHP).filter(([id])=>ids.includes(id)));
    if(s.initialDebuffs)result.initialDebuffs=s.initialDebuffs.filter(x=>ids.includes(x.id));
    if(s.techniquePoints!==undefined)result.techniquePoints=Math.min(s.techniquePoints,techniqueRules.capacity(ids));
    return result;
  }
  function compatible(ids){return ids.filter(id=>/^80(?:0[1-9]|10)$/.test(id)).length<=1&&!(ids.includes('1001')&&ids.includes('1224'));}
  if(root.HSR_DATA?.characters['1511'])models['1511']={role:'support',notes:'Эон Аха: Эманатор, заряды, Миг Ахи и его истинный урон. Долг Радости ограничивает HP конечных целей. Многоликая Радость открывает Апофеоз союзников.'};
  function defaults(id,data){const v=data.character_promotions[id].values[6],get=key=>v[key].base+79*v[key].step;return {hp:get('hp'),atk:get('atk'),def:get('def'),baseHP:get('hp'),baseDef:get('def'),baseAtk:get('atk'),baseSpeed:get('spd'),speed:get('spd'),crit:get('crit_rate'),critDamage:get('crit_dmg'),damageBonus:0,elementBonus:0,effectHit:0,effectRes:0,breakEffect:0,elation:0,energyRegen:1,policy:'auto'};}
  function validateStats(stats){
    if(!stats||typeof stats!=='object'||Array.isArray(stats))throw Error('Некорректный профиль персонажа.');
    if(stats.incomingResistances!==undefined)validateDamageScenario({enemyResistances:stats.incomingResistances});
    for(const [key,max]of [['incomingReduction',1],['incomingVulnerability',10],['resPen',2],['weaken',1]])if(stats[key]!==undefined&&(!Number.isFinite(stats[key])||stats[key]<0||stats[key]>max))throw Error('Некорректная характеристика '+key+'.');
    if(stats.eidolon!==undefined&&(!Number.isInteger(stats.eidolon)||stats.eidolon<0||stats.eidolon>6))throw Error('Эйдолоны: целое число E0–E6.');
    for(const key of ['novaflare','exEidolon'])if(stats[key]!==undefined&&typeof stats[key]!=='boolean')throw Error('Некорректный флаг '+key+'.');
    for(const [key,min,max] of [['baseHP',1,1000000],['baseDef',0,100000],['effectRes',0,10],['elementBonus',0,20],['healingBonus',0,20],['healingTaken',0,20]])if(stats[key]!==undefined&&(!Number.isFinite(stats[key])||stats[key]<min||stats[key]>max))throw Error('Некорректная характеристика '+key+'.');
    if(stats.elation!==undefined&&(!Number.isFinite(stats.elation)||stats.elation<0||stats.elation>20))throw Error('Некорректная Радость.');
    if(stats.breakEffect!==undefined&&(!Number.isFinite(stats.breakEffect)||stats.breakEffect<0||stats.breakEffect>20))throw Error('Некорректный эффект пробития.');
    for(const [key,min,max] of [['hp',1,1000000],['atk',1,100000],['def',0,100000],['baseAtk',1,100000],['baseSpeed',1,500],['speed',1,1000],['crit',0,3],['critDamage',0,20],['damageBonus',0,20],['effectHit',0,10],['energyRegen',.1,10]])if(!Number.isFinite(stats[key])||stats[key]<min||stats[key]>max)throw Error(`Некорректная характеристика ${key}.`);
    if(!['auto','basic','skill'].includes(stats.policy))throw Error('Неизвестная политика действий.');return stats;
  }
  function validateScenario(s){if(s.encounter==='waves')encounters.check(s.waves);validateDamageScenario(s);validateStatusScenario(s);validatePrebattle(s.prebattle);if(s.entryId!==undefined&&!models[s.entryId])throw Error('Неизвестный инициатор боя.');if(s.enemyEffectRes!==undefined&&(!Number.isFinite(s.enemyEffectRes)||s.enemyEffectRes<0||s.enemyEffectRes>1))throw Error('Сопротивление эффектам должно быть от 0 до 1.');if(s.enemyDebuff!==undefined&&!['off',...statusRules.controls].includes(s.enemyDebuff))throw Error('Неизвестное ослабление тренировочной атаки.');if(s.encounter!==undefined&&!['dummy','gepard','waves','memory15'].includes(s.encounter))throw Error('Неизвестный противник.');if(s.encounter==='gepard'&&s.enemyHP!==undefined&&(!Number.isInteger(s.enemyHP)||s.enemyHP<1||s.enemyHP>10000000))throw Error('HP фазы должно быть от 1 до 10 000 000.');if(s.trials!==undefined&&(!Number.isInteger(s.trials)||s.trials<1||s.trials>32))throw Error('Число прогонов должно быть от 1 до 32.');if(s.enemyLevel!==undefined&&(!Number.isInteger(s.enemyLevel)||s.enemyLevel<0||s.enemyLevel>100))throw Error('Уровень противника должен быть от 0 до 100.');if(s.enemyAttacks!==undefined&&!['off','training'].includes(s.enemyAttacks))throw Error('Неизвестный режим атак болванок.');if(s.incomingHits!==undefined&&(!Number.isInteger(s.incomingHits)||s.incomingHits<1||s.incomingHits>10))throw Error('Число попаданий должно быть от 1 до 10.');if(s.requireSustain!==undefined&&typeof s.requireSustain!=='boolean')throw Error('Некорректное условие састейна.');if(s.wolfBoxGift!==undefined&&!['cycle','sword','sp','punchline'].includes(s.wolfBoxGift))throw Error('Неизвестная политика коробочек.');if(s.novaAssistPolicy!==undefined&&!['crew','all','off'].includes(s.novaAssistPolicy))throw Error('Неизвестная политика поддержки.');if(s.sparxieRefundPercent!==undefined&&(!Number.isFinite(s.sparxieRefundPercent)||s.sparxieRefundPercent<0||s.sparxieRefundPercent>100))throw Error('Шанс подарка Искры должен быть от 0 до 100%.');for(const [key,min,max] of [['targets',1,5],['cycles',1,20],['initialSP',0,5],['energyPercent',0,100],['seed',1,2147483647]])if(!Number.isInteger(s[key])||s[key]<min||s[key]>max)throw Error(`Некорректное поле боя: ${key}.`);if(s.toughness!==undefined&&(!Number.isFinite(s.toughness)||s.toughness<0||s.toughness>1000))throw Error('Стойкость должна быть от 0 до 1000.');}
  // AvatarSkillConfig, suffix 29. Row 2 replaces row 1 at Aeon Aha E2.
  const apotheosisRules={
    '1501':[[.15,10,1,8,.5],[.2,10,1,12,1.2]],
    '1502':[[.2,12,0,10],[.4,30,0,10]],
    '1503':[[75,.1,.1],[75,.2,.2]],
    '1505':[[.75,.1,60,480],[1.5,.24,240,480]],
    '1506':[[360,.2,.4],[999,.4,.4]],
    '1511':[[.1,.3,.12],[.1,.6,.2]],
    '1513':[[0,.15,1,1],[0,.25,2,2]],
    '8009':[[.2,2,.2],[.3,3,.2]]
  };
  const battleVersion='67', dataVersion='universesolver-catalog-4.8';
  // Damage and toughness are separate inputs. These legacy allocations keep
  // previous results until the per-hit toughness is independently verified.
  const packetPlans={
    '100201':{abilityId:'100201',coverage:'toughness-unverified',packets:[{damageShare:.45,toughness:4.5},{damageShare:.55,toughness:5.5}]},
    '100202':{abilityId:'100202',coverage:'toughness-unverified',packets:[{damageShare:.3,toughness:6},{damageShare:.15,toughness:3},{damageShare:.15,toughness:3},{damageShare:.4,toughness:8}]},
    '120901':{abilityId:'120901',coverage:'toughness-unverified',packets:[{damageShare:.5,toughness:5},{damageShare:.25,toughness:2.5},{damageShare:.25,toughness:2.5}]},
    '120902':{abilityId:'120902',coverage:'toughness-unverified',packets:[{damageShare:.25,toughness:5},{damageShare:.25,toughness:5},{damageShare:.25,toughness:5},{damageShare:.25,toughness:5}]}
  };
  const packetRules={
    validate(plan){
      if(!plan||!Array.isArray(plan.packets)||!plan.packets.length||plan.packets.some(p=>!p||!Number.isFinite(p.damageShare)||p.damageShare<0||!Number.isFinite(p.toughness)||p.toughness<0)||Math.abs(plan.packets.reduce((sum,p)=>sum+p.damageShare,0)-1)>1e-8)throw Error('Пакеты требуют независимые доли урона и величины стойкости.');
      return plan;
    },
    targets(requested,living,policy='locked',choose=()=>0){
      if(!['locked','random-living'].includes(policy))throw Error('Неизвестное правило смены цели.');
      const valid=[...new Set(requested)].filter(i=>Number.isInteger(i)&&living.includes(i));
      if(valid.length||policy==='locked'||!living.length)return valid;
      return [living[choose(living.length)]];
    }
  };
  const timeline={
    advance(distance,ratio){if(!Number.isFinite(distance)||distance<0||!Number.isFinite(ratio)||ratio<0)throw Error('Некорректное продвижение шкалы.');return Math.max(0,distance-10000*ratio);},
    delay(distance,ratio){if(!Number.isFinite(distance)||distance<0||!Number.isFinite(ratio)||ratio<0)throw Error('Некорректная задержка шкалы.');return distance+10000*ratio;},
    select(candidates){
      let next=null;
      for(const candidate of candidates){
        if(candidate.delta===Infinity)continue;
        if(!Number.isFinite(candidate.delta)||candidate.delta<0)throw Error('Некорректное время события.');
        if(!next||candidate.delta<next.delta-1e-9)next=candidate;
      }
      return next;
    },
    limit(stage,maximum){const error=Error('Расчёт не завершён: достигнут лимит '+stage+' ('+maximum+').');error.code='BATTLE_WORK_LIMIT';error.calculationStatus='incomplete';error.stage=stage;error.maximum=maximum;throw error;}
  };
  // Compatibility checksum, not a security signature. Sort keys so equivalent
  // parsed catalogues have the same identity. Recompute data to detect mutations.
  function stableJSON(value){
    if(value===null||typeof value!=='object')return JSON.stringify(value);
    if(Array.isArray(value))return '['+value.map(stableJSON).join(',')+']';
    return '{'+Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>JSON.stringify(key)+':'+stableJSON(value[key])).join(',')+'}';
  }
  function checksum(value){let a=2166136261,b=5381;for(let i=0;i<value.length;i++){const c=value.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c;}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
  function battleIdentity(data){
    const sourceText=text=>text.replace(/\r\n?/g,'\n');
    const equipment=Object.fromEntries(Object.entries(G||{}).map(([key,value])=>[key,typeof value==='function'?sourceText(value.toString()):value]));
    const methods=object=>Object.fromEntries(Object.entries(object).map(([key,value])=>[key,typeof value==='function'?sourceText(value.toString()):value]));
    const runtimeRules={techniques:methods(techniqueRules),companions:methods(companionRules),copies:methods(copyRules),encounters:methods(encounters),encounterSource:sourceText(encounters.rulesSource()),resources:methods(resourceRules),incoming:methods(incomingRules),incomingSource:sourceText(incomingRules.rulesSource()),models,statusRules:methods(statusRules),aliases,packetPlans,timeline:methods(timeline),packetRules:methods(packetRules),damageRules:methods(damageRules),breakRules:methods(breakRules),novaflare:[...novaflareModels],catalogNovaflare:[...catalogNovaflare]};
    return {algorithm:'compatibility-checksum-v1',catalog:checksum(stableJSON(data)),supplements:checksum(stableJSON(root.HSR_SUPPLEMENTS||null)),rules:checksum(sourceText(installTeam.toString())+'\n'+sourceText(G?.rulesSource?.()||'')+'\n'+stableJSON(equipment)+'|'+stableJSON(runtimeRules))};
  }
  function validateBattleRequest(ids,profiles,scenario,data){
    if(!Array.isArray(ids)||ids.length<1||ids.length>4||ids.some(id=>typeof id!=='string'||!Object.hasOwn(models,id)||!Object.hasOwn(data.characters,id)))throw Error('Некорректный состав боя.');
    if(new Set(ids.map(canonical)).size!==ids.length||!compatible(ids))throw Error('В команде доступен один Путь Первопроходца и одна форма Март 7.');
    if(!profiles||typeof profiles!=='object'||Array.isArray(profiles)||!scenario||typeof scenario!=='object'||Array.isArray(scenario))throw Error('Некорректные входные данные боя.');
    const ancestors=new Set();
    function portable(value,depth=0){
      if(depth>100||typeof value==='number'&&!Number.isFinite(value)||['function','symbol','bigint'].includes(typeof value))throw Error('Вход боя содержит непереносимое значение.');
      if(value&&typeof value==='object'){
        if(ancestors.has(value))throw Error('Вход боя содержит циклическую ссылку.');
        ancestors.add(value);for(const child of Object.values(value))portable(child,depth+1);ancestors.delete(value);
      }
    }
    portable({profiles,scenario});
    validateScenario(scenario);validateRotation(scenario.rotation);
    if(scenario.prebattle!==undefined||scenario.entryId!==undefined||scenario.startingHP!==undefined||scenario.techniquePoints!==undefined||scenario.enemyInitiates!==undefined)preparation(ids,scenario);
    for(const key of ['allowPartial','audit','rollCrits'])if(scenario[key]!==undefined&&typeof scenario[key]!=='boolean')throw Error('Некорректный флаг боя '+key+'.');
    if(scenario.externalDebuffs!==undefined&&(!Number.isInteger(scenario.externalDebuffs)||scenario.externalDebuffs<0||scenario.externalDebuffs>100))throw Error('Некорректное число внешних ослаблений.');
    for(const id of ids){
      if(profiles[id]!==undefined&&(!profiles[id]||typeof profiles[id]!=='object'||Array.isArray(profiles[id])))throw Error('Некорректный профиль персонажа.');
      const profile={...defaults(canonical(id),data),...profiles[id]};validateStats(profile);
      if(profile.novaflare&&!novaflareModels.has(canonical(id)))throw Error('У формы нет ветки Novaflare.');
      if(profile.exEidolon&&!['1308','1204','1213'].includes(canonical(id)))throw Error('У формы нет поддержанного EX-эйдолона.');
    }
    if(scenario.rotation&&(!ids.includes(scenario.rotation.actor)||scenario.rotation.ally!==undefined&&!ids.includes(scenario.rotation.ally)))throw Error('Участник ротации отсутствует в составе.');
  }
  function validateRotation(rotation){
    if(rotation===undefined)return;
    if(!rotation||!models[rotation.actor]||
      rotation.ally!==undefined&&(!models[rotation.ally]||rotation.ally===rotation.actor)||
      rotation.reserve!==undefined&&![1,2].includes(rotation.reserve)||
      rotation.enemy!==undefined&&(rotation.actor!=='1002'||rotation.enemy!=='weakest')||
      rotation.opening!==undefined&&(!Array.isArray(rotation.opening)||rotation.opening.length>2||rotation.opening.some(action=>!['basic','skill'].includes(action)))||
      rotation.ultimate!==undefined&&rotation.ultimate!=='buff')
      throw Error('Некорректные настройки ротации.');
  }
  function battleInput(ids,profiles,scenario,data){
    validateBattleRequest(ids,profiles,scenario,data);
    return JSON.parse(JSON.stringify({format:2,battleVersion,dataVersion,identity:battleIdentity(data),ids,
      profiles:Object.fromEntries(ids.map(id=>[id,{...defaults(canonical(id),data),...profiles[id]}])),
      scenario}));
  }
  function replayBattle(input,data){
    if(input?.format!==2||input.battleVersion!==battleVersion||input.dataVersion!==dataVersion)
      throw Error('Версия записи боя не поддерживается.');
    if(stableJSON(input.identity)!==stableJSON(battleIdentity(data)))throw Error('Данные или правила боя изменились: точный повтор этой записи невозможен.');
    if(!Array.isArray(input.ids)||input.ids.some(id=>!models[id])||!input.profiles||!input.scenario)
      throw Error('Некорректная запись боя.');
    return simulate(input.ids,input.profiles,{...input.scenario,audit:true},data,true);
  }
  function simulate(rawIds,rawProfiles,rawScenario,data,keepLog=false,chooseBranch){
    validateBattleRequest(rawIds,rawProfiles,rawScenario,data);
    validateRotation(rawScenario.rotation);
    if(rawScenario.initialDebuffs!==undefined){
      if(!Array.isArray(rawScenario.initialDebuffs)||rawScenario.initialDebuffs.some(d=>
        !rawIds.includes(d.id)||!statusRules.kinds.includes(d.kind)||
        !Number.isInteger(d.turns)||d.turns<1||d.turns>10||
        !Number.isFinite(d.value)||d.value<0||d.value>1))
        throw Error('Некорректные начальные ослабления союзников.');
    }
    const ids=rawIds.map(canonical);if(new Set(ids).size!==ids.length||!compatible(rawIds))throw Error('В команде доступен один Путь Первопроходца и одна форма Март 7.');
    const profiles=Object.fromEntries(rawIds.map(id=>[canonical(id),rawProfiles[id]||defaults(id,data)])),scenario={...rawScenario,focus:canonical(rawScenario.focus)};
    if(rawScenario.initialDebuffs)scenario.initialDebuffs=rawScenario.initialDebuffs.map(d=>({...d,id:canonical(d.id)}));
    if(rawScenario.entryId)scenario.entryId=canonical(rawScenario.entryId);
    if(rawScenario.startingHP)scenario.startingHP=Object.fromEntries(Object.entries(rawScenario.startingHP).map(([id,hp])=>[canonical(id),hp]));
    if(rawScenario.prebattle)scenario.prebattle=rawScenario.prebattle
      .map(step=>({...step,id:canonical(step.id),ally:step.ally?canonical(step.ally):undefined}));
    if(rawScenario.rotation)scenario.rotation={...rawScenario.rotation,actor:canonical(rawScenario.rotation.actor),ally:canonical(rawScenario.rotation.ally)};
    const result=battleSimulate(ids,profiles,scenario,data,keepLog,chooseBranch),out=Object.fromEntries(rawIds.map(id=>[canonical(id),id]));
    result.ids=[...rawIds];result.initialStats=Object.fromEntries(Object.entries(result.initialStats).map(([id,s])=>[out[id]||id,s]));
    for(const row of result.breakdown)row.id=out[row.id]||row.id;for(const e of result.events){e.actor=out[e.actor]||e.actor;if(e.recipient&&out[e.recipient])e.recipient=out[e.recipient];if(e.initiator&&out[e.initiator])e.initiator=out[e.initiator];}for(const m of result.memories)m.owner=out[m.owner]||m.owner;return result;
  }
  const trialScenario=(scenario,index)=>({
    ...scenario,rollCrits:true,seed:1+((scenario.seed-1+index*104729)%2147483647)
  });
  function evaluate(ids,profiles,scenario,data){
    const count=scenario.trials??1;
    if(scenario.trials===undefined)return simulate(ids,profiles,scenario,data);
    validateScenario(scenario);
    const runs=Array.from({length:count},(_,i)=>simulate(ids,profiles,trialScenario(scenario,i),data));
    const result=aggregateRuns(runs);
    return {...result,trials:{count,min:Math.min(...runs.map(run=>run.total)),max:Math.max(...runs.map(run=>run.total))}};
  }
  function aggregateRuns(runs,weights){
    const count=runs.length;
    const first=runs[0],mean=values=>values.reduce((sum,value)=>sum+value,0)/count;
    const average=values=>weights?values.reduce((sum,value,i)=>sum+value*weights[i],0):mean(values);
    const total=average(runs.map(run=>run.total));
    return {...first,hitCoverage:{unverifiedToughness:[...new Set(runs.flatMap(run=>run.hitCoverage?.unverifiedToughness||[]))]},total,per100AV:first.encounter?.waveCount?average(runs.map(run=>run.per100AV)):total/first.horizon*100,
      ...(first.encounter?{encounter:{...first.encounter,wins:weights?average(runs.map(run=>Number(run.encounter.result==='victory'))):runs.filter(run=>run.encounter.result==='victory').length,count:weights?1:count,...(first.encounter.waveCount?{meanWaves:average(runs.map(run=>run.encounter.wavesCleared))}:{}),meanPhases:average(runs.map(run=>run.encounter.phasesCleared)),meanFinishAV:average(runs.map(run=>run.encounter.finishAV))}}:{}),
      damageByTarget:first.damageByTarget.map((_,i)=>average(runs.map(run=>run.damageByTarget[i]))),
      breakdown:first.breakdown.map((row,i)=>({...row,
        ...Object.fromEntries(['damage','memoDamage','breakDamage','superDamage','turns','ults','followups'].map(key=>[key,average(runs.map(run=>run.breakdown[i][key]))]))
      })),
      ...(first.checkpoints?{checkpoints:first.checkpoints.map((sample,i)=>({...sample,total:average(runs.map(run=>run.checkpoints[i].total))}))}:{})
    };
  }
  function exactBattle(input,data){
    const {ids,profiles,scenario}=input;
    const pending=[{choices:[],weight:1}],runs=[],weights=[];
    const branchPoint={};
    // Resume by replaying the prefix. Bound the work before the tree can grow.
    const limit=128;
    let visited=0;
    while(pending.length){
      const {choices,weight}=pending.pop();
      let cursor=0;
      try{
        const run=simulate(ids,profiles,{...scenario,rollCrits:true},data,false,probabilities=>{
          if(cursor<choices.length)return choices[cursor++];
          branchPoint.probabilities=probabilities;
          throw branchPoint;
        });
        runs.push(run);
        weights.push(weight);
      }catch(error){
        if(error!==branchPoint)throw error;
        for(const [choice,probability] of branchPoint.probabilities.entries())
          if(probability>0)pending.push({choices:[...choices,choice],weight:weight*probability});
      }
      visited++;
      if(visited+pending.length>limit)return null;
    }
    return {result:aggregateRuns(runs,weights),outcomes:runs.length};
  }
  function pairedInterval(differences){
    const count=differences.length;
    if(count<2)return null;
    const mean=differences.reduce((sum,delta)=>sum+delta,0)/count;
    const variance=differences.reduce((sum,delta)=>sum+(delta-mean)**2,0)/(count-1);
    // Two-sided 95% Student t critical values for 1–31 degrees of freedom.
    const critical=[12.706,4.303,3.182,2.776,2.571,2.447,2.365,2.306,2.262,2.228,2.201,2.179,2.160,2.145,2.131,2.120,2.110,2.101,2.093,2.086,2.080,2.074,2.069,2.064,2.060,2.056,2.052,2.048,2.045,2.042,2.040];
    const margin=critical[count-2]*Math.sqrt(variance/count);
    return {lower:mean-margin,upper:mean+margin};
  }
  function compareBattles(base,variant,data,{preferExact=true}={}){
    const inputs=[base,variant];
    if(preferExact&&inputs.every(input=>input.scenario.cycles===1)){
      const a=exactBattle(base,data),b=a&&exactBattle(variant,data);
      if(b)return {method:'exact',rows:[a.result,b.result],outcomes:[a.outcomes,b.outcomes]};
    }
    const count=base.scenario.trials??1,seed=base.scenario.seed;
    return compareSamples(sampleBattles(base,count,seed,data),sampleBattles(variant,count,seed,data));
  }
  function sampleBattles({ids,profiles,scenario},count,seed,data){
    return Array.from({length:count},(_,index)=>
      simulate(ids,profiles,trialScenario({...scenario,seed},index),data));
  }
  function compareSamples(base,variant){
    const differences=variant.map((run,index)=>run.total-base[index].total);
    return {method:'paired',rows:[aggregateRuns(base),aggregateRuns(variant)],count:base.length,interval:pairedInterval(differences)};
  }
  function createFarmSearch(ids,baseline,variants,scenarios,data){
    if(!variants.length||!scenarios.length)throw Error('Добавь варианты реликвий и условия боя.');
    const total=variants.length*scenarios.length;
    let checked=0;
    const rows=variants.map(({id})=>({id,fights:[]}));
    const baselineRuns=[];
    return {step(batch=1){
      for(let i=0;i<batch&&checked<total;i++,checked++){
        const index=Math.floor(checked/scenarios.length),scenarioIndex=checked%scenarios.length;
        const scenario=scenarios[scenarioIndex],count=scenario.trials??1,seed=scenario.seed;
        baselineRuns[scenarioIndex]??=sampleBattles({ids,profiles:baseline,scenario},count,seed,data);
        const variant={ids,profiles:variants[index].profiles,scenario};
        rows[index].fights.push(compareSamples(baselineRuns[scenarioIndex],sampleBattles(variant,count,seed,data)));
      }
      return {total,checked,done:checked===total,rows};
    }};
  }
  function battleSimulate(ids,profiles,scenario,data,keepLog=false,chooseBranch){
    if(!compatible(ids))throw Error('В команде доступен один Путь Первопроходца и одна форма Март 7.');
    validateScenario(scenario);if((!scenario.allowPartial&&ids.length!==4)||ids.length<1||ids.length>4||new Set(ids).size!==ids.length)throw Error('В команде должны быть четыре разных персонажа.');
    for(const id of ids){if(!models[id])throw Error('Нет модели боя для '+(data.characters[id]?.name||id));validateStats(profiles[id]||defaults(id,data));}
    const dotKeys=['shock','kafkaShock','burn','himekoBurn','hookBurn','guiBurn','ashenBurn','arcana','hysiWind','hysiBleed','hysiBurn','hysiShock','hysiWindE1','hysiBleedE1','hysiBurnE1','hysiShockE1','lukaBleed','sampoWind'],burnKeys=['burn','himekoBurn','hookBurn','guiBurn','ashenBurn','hysiBurn','hysiBurnE1'];
    const shockKeys=['shock','kafkaShock','hysiShock','hysiShockE1'];
    let dotSerial=0;
    const waves=encounters.setup(scenario),memory15=scenario.encounter==='memory15';
    const boss=waves?{phase:1,wave:1,shield:0,result:'timeout',cleared:0,defeated:0}:scenario.encounter==='gepard'?{phase:1,shield:0,hp:scenario.enemyHP??100000,result:'timeout',cleared:0}:null;
    const targetCount=waves?waves[0].length:boss?3:scenario.targets;
    if(waves)scenario={...scenario,targets:targetCount,enemyLevel:memory15?65:scenario.enemyLevel,enemyDefenseBonus:0,enemyMitigation:0,enemyDebuff:'off'};
    const checkpoints=(scenario.sampleCycles||[]).map(cycles=>({cycles,av:150+(cycles-1)*100}));
    let sampleIndex=0,nextEnemy=0,nextCycle=150,enemySequenceDepth=0;
    let horizon=150+100*(scenario.cycles-1);
    const events=[],damageByTarget=Array(waves?5:targetCount).fill(0),encounterLog=[];
    function enemySlot(index,spec=waves?.[boss.wave-1]?.[index]){
      const base={turn:0,distance:10000,slowUntil:0,firekiss:0,firekissUntil:0,shock:null,kafkaShock:null,burn:null,himekoBurn:null,ratioDebuff:0,exposed:0,exo:0,breaks:0};
      if(spec)return {...base,...spec,maxHP:spec.hp,maxToughness:spec.toughness,uid:++nextEnemy,buffs:[],
        resistances:{...spec.resistances},weaknesses:[...spec.weaknesses],statusProfile:{effectRes:spec.effectRes,controlRes:spec.controlRes}};
      const nativeWeaknesses=boss?(index===0?['Physical','Thunder','Imaginary']:['Fire','Ice','Quantum']):elements;
      const resistances={...Object.fromEntries(elements.map(element=>[element,boss&&!nativeWeaknesses.includes(element)?.2:0])),
        ...(scenario.enemyResistances||{}),...(scenario.targetResistances?.[index]||{})};
      return {...base,maxToughness:scenario.toughness||0,
        resistances,statusProfile:scenario.enemyStatusProfiles?.[index]||{},
        buffs:(scenario.enemyStatusProfiles?.[index]?.buffs||[]).map((b,i)=>({...b,expires:b.turns,order:i})),
        ...(boss?{hp:index===0?boss.hp:boss.hp*.2,maxHP:index===0?boss.hp:boss.hp*.2,name:index===0?'Гепард':'Страж Среброгривых',speed:index===0?100:90,
          weaknesses:index===0?['Physical','Thunder','Imaginary']:['Fire','Ice','Quantum']}:{}),toughness:scenario.toughness||0,exo:0,breaks:0};
    }
    const dummies=Array.from({length:targetCount},(_,index)=>enemySlot(index));
    const maxSP=5+(ids.includes('1306')?2+(profiles['1306']?.eidolon>=4?1:0):0)+(ids.includes('1015')?2:0)+(ids.includes('1508')?2:0);
    let copying=null,turnOwner=null,packetSerial=0;
    const packetWarnings=new Set();
    let now=0,sp=scenario.initialSP,steps=0,attacks=0,turnSPSpent=0,activeActor=null,enemySerial=0,enemyPhase=false,enemyIndex=-1,actionSerial=0,eventSerial=0,hpLossSerial=0;
    const creditedDebuffs=new Set(),breakBase=3767.5533;

    const randomStreams=new Map();
    function roll(key){
      let stream=randomStreams.get(key);
      if(stream===undefined){
        stream=scenario.seed;
        for(let i=0;i<key.length;i++)stream=Math.imul(stream^key.charCodeAt(i),16777619);
        stream=Math.imul(stream^(stream>>>16),0x85ebca6b);
        stream=Math.imul(stream^(stream>>>13),0xc2b2ae35);
        stream^=stream>>>16;
        stream=stream||1;
      }
      stream^=stream<<13;stream^=stream>>>17;stream^=stream<<5;
      randomStreams.set(key,stream);
      return (stream>>>0)/4294967296;
    }
    function chanceOf(key,probability){
      if(!(probability>0))return false;
      if(probability>=1)return true;
      const result=chooseBranch?chooseBranch([1-probability,probability])===1:roll(key)<probability;
      if(scenario.audit&&keepLog)record(activeActor,'Бросок · '+key,0,'random',null,{mechanic:key,probability,outcome:result});
      return result;
    }
    function pick(key,count){
      if(count<=1)return 0;
      return chooseBranch?chooseBranch(Array(count).fill(1/count)):Math.floor(roll(key)*count);
    }
    function choose(key,weights){
      if(weights.length<=1)return 0;
      const total=weights.reduce((sum,weight)=>sum+weight,0);
      if(chooseBranch)return chooseBranch(weights.map(weight=>weight/total));
      let draw=roll(key)*total;
      for(let i=0;i<weights.length-1;i++){
        draw-=weights[i];
        if(draw<0)return i;
      }
      return weights.length-1;
    }
    const actors=ids.map(id=>({id,s:{...defaults(id,data),...(profiles[id]||{})},distance:10000,turn:0,buffs:[],energy:resourceRules.alternate[id]?0:(data.characters[id].max_sp||0)*scenario.energyPercent/100,resource:id==='1220'?3:id==='1308'?5:0,fuaReady:true,fuaSinceTurn:true,charges:0,blessing:null,total:0,normal:0,ults:0,followups:0,actionKind:'basic',currentHP:(profiles[id]||defaults(id,data)).hp,hpLost:0,bladeCharges:0,ratioStacks:0,ratioMarks:0}));
    actors.forEach(a=>{const d=defaults(a.id,data);a.s.baseHP??=d.hp;a.s.baseDef??=d.def;a.s.breakEffect??=0;if(G)G.init(a,data,scenario.targets);});
    const lord=ids.includes('1204')?{distance:10000,hits:3,exUntil:4}:null;
    const numby=ids.includes('1112')?{distance:10000,enhanced:0,acting:false}:null;
    const fuyuan=ids.includes('1222')?{distance:10000,actions:0,acting:false}:null;
    const dragon=ids.includes('1414')?{distance:10000,active:false,enhanced:0,acting:false}:null;
    const finalQueue=[],extraTurns=[],aha={distance:10000,punchline:0,acting:false,count:0},elationActors=actors.filter(a=>data.characters[a.id].path==='Elation');
    let entryReady=false,reactionOrder=0,novaUltimateWindow=false;
    const memories=[],memo=id=>memories.find(m=>m.owner.id===id),form={active:false,distance:0,turns:0,scourge:0};
    const find=id=>actors.find(a=>a.id===id),core=find(scenario.focus)||actors[0],kitId=id=>catalogNovaflare.has(id)&&find(id)?.s.novaflare?'1'+id:id,skill=(id,suffix)=>data.character_skills[kitId(id)+suffix];
    const aeon=find('1511'),ellen=find('1514'),astra=find('1515');
    const debtParams=aeon&&data.character_skills['151131'].params[0];
    const facesActive=()=>present(aeon)&&aeon.facesUntil>aeon.turn;
    const ascent=id=>facesActive()?apotheosisRules[id]?.[aeon.s.eidolon>=2?1:0]:undefined;
    const waveSolo=()=>elationActors.length===1||elationActors.length===2&&facesActive();
    let moonAvailable=Boolean(find('1407')||scenario.castoriceOwned);
    let sharkDistance=10000;
    const melodyOwners=actors.filter(a=>a.s.cone?.id==='23067');
    let improvDefenseIgnore=0, subspaceBreakEffect=0;
    const skillLevels={};
    for(const actor of actors){
      for(const rankId of data.characters[actor.id].ranks.slice(0,actor.s.eidolon||0)){
        for(const {id,num} of data.character_ranks[kitId(actor.id)===actor.id?rankId:'1'+rankId]?.level_up_skills||[])skillLevels[id]=(skillLevels[id]||0)+num;
      }
    }
    function params(id,suffix,base=suffix==='01'?5:9){
      const levels=skill(id,suffix)?.params;
      if(!levels?.length)return [];
      const bonus=skillLevels[kitId(id)+suffix]||0;
      return levels[bonus?Math.min(levels.length-1,base+bonus):base]||[];
    }
    // Memosprite skills cap at level 6 before the owner's rank bonuses.
    function servantParams(skillId){
      return data.character_skills[skillId].params[5+(skillLevels[skillId]||0)];
    }
    // Production 4.8. Use the same attack, resource, timing and reaction paths as other actors.
    const present=a=>a&&!a.defeated&&!a.departed;
    const zoneActive=()=>present(astra)&&astra.zoneUntil>astra.turn;
    const songActive=()=>present(astra)&&astra.songUntil>astra.turn;
    function highestHP(indices){
      return indices.reduce((best,i)=>best===undefined||dummies[i].hp>dummies[best].hp?i:best,undefined);
    }
    function biteMark(target){
      if(!present(ellen)||!dummies[target]||dummies[target].biteMark)return;
      dummies[target].biteMark=true;
      record(ellen,'След от укуса',0,'bite-mark',null,{targets:[target]});
    }
    function ensureMark(){
      if(!present(ellen))return;
      const living=allTargets();
      if(!living.some(i=>dummies[i].biteMark))biteMark(highestHP(living));
    }
    function bite(amount,source){
      if(!present(ellen))return;
      const before=ellen.resource;
      ellen.resource=Math.min(6,before+amount);
      const overflow=before+amount-ellen.resource;
      const count=Math.min(overflow,2-(ellen.biteAdvances||0));
      if(count>0){
        ellen.biteAdvances=(ellen.biteAdvances||0)+count;
        ellen.distance=timeline.advance(ellen.distance,.1*count);
      }
      record(ellen,'Сила укуса · '+source,0,'bite',null,{before,after:ellen.resource,overflow,advance:count*.1});
    }
    function syncopate(amount){
      if(!present(astra))return;
      const [,duration,max]=params(astra.id,'04');
      astra.resource=Math.min(max,astra.resource+amount);
      astra.syncUntil=astra.turn+duration;
      if(scenario.audit)record(astra,'Синкопа',0,'syncopation',null,{stacks:astra.resource,expires:astra.syncUntil});
    }
    function collaborationStats(actor,r,excludeConverted){
      if(present(astra)){
        if(songActive()&&!excludeConverted)r.atk+=astra.songAtk;
        if(astra.resource>0){
          r.damage+=.4;
          if(astra.s.eidolon>=2)r.critDamage+=Math.min(.4,.04*astra.resource);
        }
        if(zoneActive()&&astra.s.eidolon>=6)r.resPen+=.2;
        if(actor===astra){
          r.crit+=.5;
          r.critDamage+=.2*clamp(Math.floor((r.atk-2000)/200),0,10);
        }
      }
      if(actor===ellen){
        const providers=new Set(actor.buffs.filter(b=>b.expires>=actor.turn&&b.source!==actor.id&&present(find(b.source))).map(b=>b.source));
        if(present(astra)&&(songActive()||astra.resource||zoneActive()&&astra.s.eidolon>=6))providers.add(astra.id);
        // These timed team buffs are stored on their caster, outside actor.buffs.
        const robin=find('1309'),mei=find('1303');
        if(present(robin)&&(robin.robinSkillUntil>robin.turn||robin.concertoUntil>now))providers.add(robin.id);
        if(present(mei)&&(mei.meiSkillUntil>mei.turn||mei.meiUltUntil>mei.turn))providers.add(mei.id);
        r.critDamage+=.64*Math.min(2,providers.size);
        if(providers.size>=2)r.damage+=.48;
      }
    }
    function astraSkill(a){
      const [fraction,turns,flat]=params(a.id,'02');
      a.songAtk=stat(a,true).atk*(fraction+(a.s.eidolon>=2?.12:0))+flat;
      a.songUntil=a.turn+turns;
      record(a,'Радуга сияет для тебя',0,'astra-skill',null,{flatAtk:a.songAtk,expires:a.songUntil});
      for(const ally of actors)if(present(ally))assist(ally,a);
    }
    function collabAttackStart(a,kind){
      if(a.collabAction===a.actionKey||kind==='additional'||kind==='dot')return;
      a.collabAction=a.actionKey;
      a.basicTotal=0;
      if(astra)syncopate(kind==='basic'?2:1);
      if(ellen){
        ensureMark();
        if(['skill','ultimate','basic'].includes(kind)&&!a.diving&&!a._memo)bite(1,kind);
      }
    }
    function astraAdditional(a,targets){
      const total=a.basicTotal||0;
      a.basicTotal=0;
      const living=targets.filter(i=>!boss||dummies[i].hp>0);
      if(!zoneActive()||!living.length)return;
      const primary=highestHP(living);
      hit(astra,params(astra.id,'03')[3],living,'Зона Астры Яо',{kind:'additional',triggerSource:a.id,toughness:0});
      if(astra.s.eidolon>=1&&total>0)trueHit(a,total*.24,[primary],'Астра Яо E1 · истинный урон','true',false,astra.id);
    }
    // HitSplitRatio from 4.8 ConfigAbility. The proportional toughness split is
    // recorded separately as an assumption until verified against a combat log.
    function releasePackets(abilityId,shares,toughness){
      const plan={abilityId,coverage:'toughness-unverified',
        packets:shares.map(damageShare=>({damageShare,toughness:toughness*damageShare}))};
      if(!packetWarnings.has(abilityId)){
        packetWarnings.add(abilityId);
        if(scenario.audit)record(null,'Распределение стойкости не подтверждено',0,'coverage',null,{abilityId});
      }
      return plan;
    }
    function blast(a,main,side,label,options={}){
      const primary=enemyFor(a),adjacent=allTargets().filter(i=>Math.abs(i-primary)===1);
      const shares=a===astra?[1]:a.diving?[.3,.7]:[.1,.1,.1,.1,.6];
      const id=a===astra?'151512':a.diving?(options.linked?'151410':'151408'):'151402';
      const plan=releasePackets(id,shares,20),sequenceId=++packetSerial;
      for(const [index,{damageShare,toughness}] of plan.packets.entries()){
        const packet={sequenceId,index:index+1,count:shares.length,abilityId:id,coverage:plan.coverage};
        hit(a,main*damageShare,[primary],label,{...options,packet,toughness});
        if(adjacent.length)hit(a,side*damageShare,adjacent,label+' · соседние цели',{...options,packet,toughness:toughness/2});
      }
    }
    function sharkAttack(immediate=false){
      if(!present(ellen)||controlled(ellen)||form.active||!allTargets().length)return;
      beginAction(ellen);ellen.actionKind='followup';ellen.followups++;
      const targets=allTargets();
      ensureMark();
      const target=targets.find(i=>dummies[i].biteMark)??targets[0];
      const e2=ellen.s.eidolon>=2;
      record(ellen,'Акулабу',0,'sharkboo',null,{immediate,targets:[target]});
      G?.followupStart(ellen,actors);
      splitHit(ellen,params(ellen.id,'04')[1],target,'Акулабу · бонус-атака',
        releasePackets('151404',[.05,.05,.05,.05,.05,.05,.05,.05,.6],10),{summon:'sharkboo',followup:true,group:true});
      G?.followupEnd(ellen);
      energy(ellen,5);
      bite(e2?2:1,'Акулабу');
      if(e2)ellen.sharkBuff=true;
      afterAttack(ellen,false,'followup');
    }
    function dive(linked){
      const a=ellen,rank=a.s.eidolon||0;
      const [main,side,bounce]=params(a.id,'08',5),[linkDamage,linkCount]=params(a.id,'05');
      const spent=linked?0:a.resource;
      a.resource-=spent;
      const count=linked?linkCount:Math.max(0,spent-3);
      const options={extraCritDamage:a.sharkBuff?.4:0,defIgnore:rank>=4?.24:0,
        extraResPen:(rank>=1?.2:0)+(rank>=6?.2:0)};
      a.sharkBuff=false;
      a.diving=true;
      const target=enemyFor(a);
      biteMark(target);
      record(a,'Погружение в ледяное море',0,'dive',null,{spent,linked,bounces:count});
      blast(a,main,side,'Погружение',{...options,linked});
      for(let n=0;n<count&&allTargets().length;n++){
        const nearby=allTargets().filter(i=>Math.abs(i-target)<=1);
        const pool=nearby.length?nearby:allTargets();
        const i=pool.length===1?pool[0]:pool[pick('ellen-bounce',pool.length)];
        hit(a,linked?linkDamage:bounce,[i],'Погружение · отскок',{...options,toughness:5});
      }
      a.diving=false;
      if(rank>=1&&spent===6)a.distance=timeline.advance(a.distance,.25);
      if(rank>=2)queueTriggered('sharkboo',a,()=>sharkAttack(true));
    }
    function collabBasic(a,variant){
      a.actionKind='basic';
      G?.beforeBasic(a);
      const skillId=a.id+variant,action=data.character_skills[skillId];
      if(action.sp)gainSP(action.sp,'basic',a);
      energy(a,action.energy);
      if(variant==='08'||variant==='10'){
        if(a===ellen)dive(variant==='10');
        else{
          energy(a,a.s.eidolon>=1?20:10);
          splitHit(a,params(a.id,'08',5)[0]*(a.s.eidolon>=4?1.6:1),allTargets(),'Пение, ниспадающая каденция',
            releasePackets(skillId,[.3,.3,.4],20));
        }
      }else if(a===astra&&variant==='12'){
        const [main,side]=params(a.id,'12',5);
        blast(a,main,side,'Танец, биение нот');
      }else{
        hit(a,params(a.id,'01')[0],[enemyFor(a)],a===ellen?'Заточка зубов':'Пируэт, биение нот',{toughness:10});
        if(variant==='12')bite(1,'Нулевая связь');
      }
      afterAttack(a);
      G?.afterBasic(a);
    }
    function feast(){
      if(!present(ellen)||!ellen.feast)return;
      ellen.feast--;
      bite(6,'Мгновение пиршества');
      queueExtraTurn(ellen,'Мгновение пиршества',{allowsUltimate:true});
    }
    function linkAfterUlt(a){
      if(a!==ellen&&a!==astra)return;
      if(a===ellen&&a.s.eidolon>=6)a.feast=Math.min(2,(a.feast||0)+1);
      if(a===astra){
        if(!ellen)energy(a,params(a.id,'05')[0]);
        if(a.s.eidolon>=6&&(a.ults-1)%4===0){
          energy(a,240,'fixed');
          record(a,'Астра Яо E6 · фиксированная энергия',0,'energy',null,{amount:240});
        }
      }
      if(!present(ellen)||!present(astra)||!allTargets().length)return;
      const partner=a===ellen?astra:ellen;
      cleanseControl(partner,a);
      if(controlled(partner))return;
      const chain=a===ellen?[[ellen,'10'],[astra,'12']]:[[astra,'10'],[ellen,'12'],[ellen,'10']];
      for(const [member,variant] of chain){
        if(!present(member)||controlled(member)||!allTargets().length)break;
        withActionContext(()=>{
          beginAction(member);
          record(member,'Нулевая связь',0,'chain',null,{initiator:a.id,skillId:member.id+variant});
          collabBasic(member,variant);
        });
      }
      if(a===ellen)queueExtraTurn(astra,'Нулевая связь',{allowsUltimate:true});
      feast();
    }
    function melody(a){
      const cone=a.eq?.cone;
      if(cone?.id!=='23067')return;
      const [,advance,critDamage,turns]=cone.params;
      a.melodyUntil=a.turn+turns;
      for(const ally of actors)if(present(ally)){
        ally.distance=timeline.advance(ally.distance,advance);
        record(a,'Сияй как она · Наша мелодия',0,'advance',null,{recipient:ally.id,advance,critDamage,expires:a.melodyUntil});
      }
    }
    function availableAlly(actor){
      const rule=scenario.rotation;
      if(rule?.actor!==actor.id||!rule.ally)return null;
      const ally=find(rule.ally);
      return ally&&!ally.departed&&!ally.defeated?ally:null;
    }
    const focusFor=actor=>actor.openingTarget||availableAlly(actor)||(core!==actor&&!core.departed&&!core.defeated?core:actors.filter(a=>a!==actor&&!a.departed&&!a.defeated).sort((a,b)=>(models[b.id].role==='dps')-(models[a.id].role==='dps')||b.s.atk-a.s.atk)[0]||actor);
    for(const id of ['1402','1407','1409','1413','8007','1415','1512']){const owner=find(id),{name}=companionRules.memories[id];if(owner){const m={owner,name,active:false,distance:10000,baseHP:0,baseSpeed:0,stacks:0,turn:0,acting:false};m.unit={id,s:owner.s,turn:0,buffs:[],currentHP:0,hpLost:0,bladeCharges:0,_memo:m};memories.push(m);}}
    function buff(target,source,key,values,duration){if(target.defeated)return;target.buffs=target.buffs.filter(b=>!(b.source===source&&b.key===key));const expires=target.turn+duration;target.buffs.push({source,key,values,expires});if(G&&(values.elation||values.atk||values.flatAtk||values.def||values.speed||values.speedPct))for(const actor of actors)refreshPunklorde(actor);if(scenario.audit)record(target,'Эффект · '+key,0,'buff',null,{source,expires,values,...(target._memo?{recipientType:'memosprite'}:{})});}
    function sundayCrit(target,source){
      const [crit,duration]=params('1313','04');
      const previous=target.buffs.find(b=>b.key==='sundayCrit'&&b.source===source.id&&b.expires>=target.turn);
      const stacks=source.s.eidolon>=6?Math.min(3,(previous?.values.crit||0)/crit+1):1;
      buff(target,source.id,'sundayCrit',{crit:crit*stacks},duration+(source.s.eidolon>=6?1:0));
    }
    // Read the normal combat stats without evaluating threshold bonuses again.
    let readingThresholdStats=false;
    function thresholdStats(actor){
      const previous=readingThresholdStats;
      readingThresholdStats=true;
      try{return stat(actor);}
      finally{readingThresholdStats=previous;}
    }
    function stat(actor,excludeConverted=false,forMemo=false){
      if(actor._memo)return memoStat(actor._memo);
      const shared=companionRules.shared;
      const bonus={atk:0,hp:0,def:0,flatHP:0,flatAtk:0,speed:0,speedPct:0,crit:0,critDamage:0,damage:0,resPen:0};for(const b of actor.buffs)if(b.expires>=actor.turn&&(!forMemo||shared.includes(b.key)))for(const [k,v] of Object.entries(b.values))bonus[k]=(bonus[k]||0)+v;
      if(!forMemo)for(const status of allyDebuffs(actor)){
        if(status.kind==='atkDown')bonus.atk-=status.value;
        if(status.kind==='defDown')bonus.def-=status.value;
        if(status.kind==='slow')bonus.speedPct-=status.value;
        if(status.kind==='imprisonment')bonus.speedPct-=status.value||.1;
      }
      const eq=G?G.modifiers(actor,actors,data,G.has(actor,'321')?(form.active?1:actors.filter(a=>!a.defeated&&!a.departed).length+memories.filter(m=>m.active&&!m.owner.defeated&&!m.owner.departed).length):undefined,forMemo):{};for(const key of ['atk','hp','def','speed','speedPct','crit','critDamage','damage'])bonus[key]+=(eq[key]||0);
      if(G&&!readingThresholdStats){
        const threshold=G.thresholdModifiers(actor,actors,thresholdStats);
        bonus.atk+=threshold.atk;
        bonus.critDamage+=threshold.critDamage;
      }
      const asta=find('1009');
      if(present(asta)){bonus.atk+=asta.charges*params('1009','04')[0];if(data.characters[actor.id].element==='Fire')bonus.damage+=.18;}
      if(actor===asta)bonus.def+=asta.charges*.06;
      const bronya=find('1101');if(bronya&&!bronya.defeated)bonus.damage+=.1;
      const ruan=find('1303'),robin=find('1309'),sparkle=find('1306'),fu=find('1208');
      if(present(ruan)){if(ruan.meiSkillUntil>ruan.turn)bonus.damage+=params('1303','02')[0]+Math.min(.36,Math.floor(Math.max(0,(readingThresholdStats?0:breakValue(ruan))-1.2)*10+1e-8)*.06);if(ruan.meiUltUntil>ruan.turn)bonus.resPen+=params('1303','03')[0];}
      if(present(robin)){bonus.critDamage+=params('1309','04')[0];if(robin.robinSkillUntil>robin.turn)bonus.damage+=params('1309','02')[0];if(robin.concertoUntil>now){bonus.flatAtk+=robin.concertoATK;if(robin.s.eidolon>=1)bonus.resPen+=.24;if(robin.s.eidolon>=2)bonus.speedPct+=.16;if(robin.s.eidolon>=4)bonus.effectRes=(bonus.effectRes||0)+.5;}}
      const luochaAura=find('1203');if(luochaAura?.s.eidolon>=1&&luochaAura.fieldUntil>luochaAura.turn)bonus.atk+=.2;
      if(sparkle?.s.novaflare&&!sparkle.defeated){
        bonus.atk+=.45;
        if(actor.buffs.some(b=>b.key==='sparkleSkill'&&b.expires>=actor.turn))bonus.resPen+=.1;
        if(sparkle.s.eidolon>=1&&actor.buffs.some(b=>b.key==='cipher'&&b.expires>=actor.turn))bonus.atk+=.4;
      }else if(sparkle&&!sparkle.s.novaflare){if(sparkle.s.eidolon>=1&&actor.buffs.some(b=>b.key==='cipher'&&b.expires>=actor.turn))bonus.atk+=.4;const n=actors.filter(a=>data.characters[a.id].element==='Quantum').length;bonus.atk+=.15;if(data.characters[actor.id].element==='Quantum')bonus.atk+=n>=3?.3:n===2?.15:.05;const stacks=actor.buffs.find(b=>b.source==='1306'&&b.key==='sparkleTalent')?.values.stacks||0;bonus.damage+=stacks*(params('1306','04')[1]+(actor.buffs.some(b=>b.source==='1306'&&b.key==='cipher')?params('1306','03')[2]:0));}
      if(fu&&!fu.defeated&&!fu.departed&&fu.matrixUntil>fu.turn){bonus.crit+=params('1208','02')[4];bonus.flatHP+=fu.matrixHP;if(fu.s.eidolon>=1)bonus.critDamage+=.3;}
      const hh=find('1217');if(hh?.s.eidolon>=1&&!hh.defeated&&hh.divineUntil>hh.turn)bonus.speedPct+=.12;
      const avent=find('1304');
      if(actor.avenShield?.expires>=actor.turn){
        bonus.effectRes=(bonus.effectRes||0)+params('1304','04')[3];
        if(avent?.s.eidolon>=1)bonus.critDamage+=.2;
      }
      if(actor.id==='1304'&&actor.s.eidolon>=6)bonus.damage+=.5*Math.min(3,actors.filter(a=>activeShields(a).length).length);
      const sanctifier=find('1403');if(sanctifier&&sanctifier.sanctifyUntil>sanctifier.turn)bonus.resPen+=params(sanctifier.id,'02')[0];
      let r={hp:actor.s.hp+actor.s.baseHP*bonus.hp+bonus.flatHP,def:actor.s.def+actor.s.baseDef*bonus.def,atk:actor.s.atk+actor.s.baseAtk*bonus.atk+bonus.flatAtk,speed:actor.s.speed+actor.s.baseSpeed*bonus.speedPct+bonus.speed,crit:actor.s.crit+bonus.crit,critDamage:actor.s.critDamage+bonus.critDamage,damage:actor.s.damageBonus+bonus.damage,resPen:(actor.s.resPen||0)+bonus.resPen,energyRegen:actor.s.energyRegen+(eq.energyRegen||0)+(bonus.energyRegen||0),effectHit:actor.s.effectHit+(eq.effectHit||0)+(bonus.effectHit||0),effectRes:(actor.s.effectRes||0)+(eq.effectRes||0)+(bonus.effectRes||0)+(present(find('1104'))&&find('1104').s.eidolon>=4?.2:0)};
      if(actor.id==='1302'){r.crit+=(actor.apotheosis||0)*params(actor.id,'04')[1];if(actor.s.eidolon>=1)r.critDamage+=(actor.apotheosis||0)*.04;}
      if(actor.id==='1212'&&actor.transmigration){
        r.crit+=params(actor.id,'04')[6];r.effectRes+=.35;
        if(actor.s.novaflare){r.critDamage+=(actor.moonlight||0)*(.44+(actor.s.eidolon>=4?.2:0));if(actor.s.eidolon>=6)r.resPen+=.3;}
        else if(actor.s.eidolon>=6)r.critDamage+=.5;
      }
      if(actor.id==='1006'&&actor.s.novaflare)r.atk+=actor.s.baseAtk*Math.min(.5,r.effectHit);
      if(actor.id==='1111'&&actor.s.eidolon>=4)r.atk+=actor.s.baseAtk*Math.min(4,actor.lukaE4||0)*.05;
      if(actor.id==='1207'&&actor.s.eidolon>=4&&actor.bow>0)r.damage+=.3;
      if(actor.id==='1104')r.atk+=actor.gepardATK||0;
      if(actor.id==='1209'){if(actor.soulUntil>=actor.turn){const p=params(actor.id,'04');r.crit+=p[0];r.critDamage+=p[1];r.effectRes+=.2;if(actor.s.eidolon>=2)r.energyRegen+=.1;}if(actor.s.eidolon>=4&&actor.currentHP>=r.hp*.8)r.resPen+=.12;}
      if(actor.id==='1218')r.atk+=actor.s.baseAtk*Math.min(2.4,Math.max(0,r.effectHit-.8)*4);
      if(actor.id==='1304')r.crit+=Math.min(.48,Math.max(0,r.def-1600)*.0002);
      const rapper=find('1317');if(rapper?.s.eidolon>=4&&rapper.ink>0)r.speed+=actor.s.baseSpeed*.12;
      const herta=find('1401');if(herta?.s.eidolon>=4&&data.characters[actor.id].path==='Mage')r.speed+=actor.s.baseSpeed*.12;
      if(actor.id==='1401'&&actor.s.eidolon>=6)r.resPen+=.2;
      if(actor.id==='1314'){if(actor.s.eidolon>=2&&actor.pawn>=15)r.crit+=.18;if(actor.s.eidolon>=6&&actor.debtUntil>actor.turn)r.resPen+=.2;r.critDamage+=(actor.pawn||0)*.024;r.atk+=actor.s.baseAtk*(actor.pawn||0)*.005;}
      const swan=find('1307');
      if(swan?.s.novaflare&&!swan.defeated&&(swan===actor||!readingThresholdStats))
        r.damage+=Math.min(.72,(swan===actor?r.effectHit:thresholdStats(swan).effectHit)*.6);
      else if(actor.id==='1307'&&!actor.s.novaflare)r.damage+=Math.min(.72,r.effectHit*.6);
      const kafka=find('1005');
      if(kafka?.s.novaflare&&!kafka.defeated&&r.effectHit>=.75)r.atk+=actor.s.baseAtk;
      if(actor.id==='1004'&&actor.s.novaflare)
        r.atk+=actor.s.baseAtk*.2*clamp(Math.floor((r.effectHit-.4+1e-9)/.1),0,4);
      const hysi=find('1410');if(actor.id==='1410'||(!excludeConverted&&hysi?.s.eidolon>=2&&hysi.hysiUntil>hysi.turn))r.damage+=Math.min(.9,Math.max(0,(actor===hysi?r.effectHit:stat(hysi).effectHit)-.6)*1.5);
      if(actor.id==='1222')r.atk+=actor.s.baseAtk*Math.min(.5,breakValue(actor)*.25);
      if(actor.id==='1310'&&actor.combustionUntil>now){r.effectRes+=.3;r.speed+=params(actor.id,'03')[2];if(actor.s.eidolon>=4)r.effectRes+=.5;if(actor.s.eidolon>=6)r.resPen+=.2;}
      if(actor.id==='1205'){if(actor.s.eidolon>=2&&actor.bladeUntil>actor.turn)r.crit+=.15;r.hp+=actor.s.baseHP*(actor.bladeE4||0)*.2;}
      const yukong=find('1207'),cerydra=find('1412'),dhpt=find('1414');
      if(yukong?.bow>0){r.atk+=actor.s.baseAtk*params('1207','02')[1];if(yukong.bowCrit){const p=params('1207','03');r.crit+=p[1];r.critDamage+=p[2];}}
      if(yukong&&data.characters[actor.id].element==='Imaginary')r.damage+=.12;
      if(actor.id==='1014'){r.crit+=.2;r.critDamage+=Math.min(8,actor.resonanceEarned||0)*.04;if(actor.s.eidolon>=4)r.resPen+=.08+.04*Math.min(3,actor.ults);}
      if(actor.id==='1008')r.damage+=params(actor.id,'04')[0]*(1-actor.currentHP/Math.max(1,r.hp));
      if(actor.id==='8003')r.def+=actor.s.baseDef*(actor.trailDefense||0)*.1;
      if(actor.id==='8001'){r.atk+=actor.s.baseAtk*(actor.destroyStacks||0)*params(actor.id,'04')[0];r.def+=actor.s.baseDef*(actor.destroyStacks||0)*params(actor.id,'04')[0]*.5;}
      if(actor.id==='1407'){if(!forMemo&&actor.currentHP>=r.hp*.5)r.speed+=actor.s.baseSpeed*.4;r.damage+=(actor.castBoostUntil>actor.turn?actor.castStacks||0:0)*.2;if(memo('1407')?.active)r.resPen+=.2;if(actor.s.eidolon>=6)r.resPen+=.2;}
      else if(memo('1407')?.active)r.resPen+=.2;
      const hyacine=find('1409');if(hyacine?.rainUntil>hyacine?.turn)r.hp+=actor.s.baseHP*(hyacine.s.eidolon>=1?.8:.3)+600;
      if(memo('1409')?.active&&hyacine.s.eidolon>=6)r.resPen+=.2;
      if(find('1413')?.s.eidolon>=6)r.resPen+=.2;
      if(actor.id==='1413'&&actor.s.eidolon>=2)r.critDamage+=.4;
      if(actor.id==='1409'){r.effectRes+=.5;r.crit+=1;if(r.speed>200){r.hp+=actor.s.baseHP*.2;if(actor.s.eidolon>=4)r.critDamage+=(r.speed-200)*.02;}}
      const gm=memo('1402');if(actor.id==='1402'&&actor.supremeUntil>now&&gm?.active){if(!forMemo)r.speed+=actor.s.baseSpeed*.15*gm.stacks;if(actor.s.eidolon>=6)r.resPen+=.2;const ownerSpeed=forMemo?stat(actor).speed:r.speed;r.atk+=7.2*ownerSpeed+3.6*memoSpeed(gm);}
      if(actor.id==='1408'){r.atk+=actor.s.baseAtk*((actor.phainonAtkStacks||0)*.5+(form.active?.8:0));if(form.active){r.hp+=actor.phainonFormHP||0;if(actor.s.eidolon>=2)r.resPen+=.2;if(actor.s.eidolon>=1&&form.actions<=3)r.critDamage+=.5;}}
      if(actor.id==='1015'&&actor.archerCritUntil>=actor.turn)r.critDamage+=1.2;
      if(actor.id==='1404'){r.crit+=actor.mydeiCrit||0;if(actor.vendetta){r.hp+=actor.vendettaHP||0;r.def=0;if(actor.s.eidolon>=4)r.critDamage+=.3;}}
      if(actor.id==='1201'&&actor.kong)r.atk+=actor.s.baseAtk*.72;
      if(actor.id==='1412'){r.crit+=1;r.critDamage+=Math.min(3.6,Math.max(0,r.atk-2000)*.0018);}
      if(!forMemo&&!excludeConverted&&cerydra?.merit===actor.id){r.atk+=(cerydra===actor?(cerydra.meritOwnAtk||0):stat(cerydra,true).atk)*.24;if(cerydra.cCharge>=6||actor.peerageOriginal)r.resPen+=.1;if(cerydra.s.eidolon>=2)r.damage+=.4;}if(cerydra?.merit&&(actor===cerydra||actor.id===cerydra.merit)){if(cerydra.s.eidolon>=6)r.resPen+=.2;if(actor===cerydra&&cerydra.s.eidolon>=2)r.damage+=1.6;}
      if(!forMemo&&!excludeConverted&&dhpt?.bondmate===actor.id)r.atk+=(dhpt===actor?dhpt.bondOwnAtk||0:stat(dhpt,true).atk)*.15;
      if(actor.id==='1315'){const be=breakValue(actor);r.crit+=Math.min(.3,be*.1);r.critDamage+=Math.min(1.5,be*.5);}
      if(find('1222')?.s.eidolon>=6&&(fuyuan.actions>0||fuyuan.acting))r.resPen+=.2;
      if(actor.id==='1224'&&actor.s.eidolon>=1&&actor.master)r.speed+=actor.s.baseSpeed*.1;
      if(actor.id==='1214')r.damage+=Math.min(2.4,breakValue(actor));
      if(actor.id==='1406'){r.crit+=r.speed>=170?.5:r.speed>=140?.25:0;}
      const erudition=actors.filter(a=>data.characters[a.id].path==='Mage').length,anaxa=find('1405'),tribbi=find('1403');
      if(find('1401')&&erudition>=2)r.critDamage+=.8;
      if(anaxa){if(erudition>=2||anaxa.s.eidolon>=6)r.damage+=.5;if(actor===anaxa&&(erudition===1||anaxa.s.eidolon>=6))r.critDamage+=1.4;}
      if(tribbi?.tribZoneUntil>tribbi?.turn&&actor===tribbi){const sum=actors.reduce((n,a)=>n+(a===actor?r.hp:stat(a).hp),0);r.hp+=sum*.09;}
      if(tribbi===actor&&actor.tribStacksUntil>actor.turn)r.damage+=(actor.tribStacks||0)*.72;
      if(actor.id==='1308'){r.damage+=actor.acheronBoost||0;if(actor.acheronUlting)r.resPen+=params('1308','04')[1];}
      if(actor===aeon&&facesActive())r.crit+=ascent('1511')[2];
      if(actor.id==='1204'&&actor.s.exEidolon&&actor.turn<=lord.exUntil)r.damage+=2.4;
      const sunday=find('1313');
      if(present(sunday)&&sunday.beatified===actor.id&&sunday.beatifiedUntil>sunday.turn){
        r.critDamage+=sunday.beatifiedCD;
        if(sunday.s.eidolon>=2)r.damage+=.3;
      }
      if(sunday?.s.eidolon>=6){
        const crit=actor.buffs.find(b=>b.key==='sundayCrit'&&b.expires>=actor.turn)?.values.crit||0;
        r.critDamage+=Math.min(crit,Math.max(0,r.crit-1))*2;
      }
      if(actor.id==='1003'&&actor.currentHP>=r.hp*.8)r.crit+=.15;
      if(actor.id==='1009'&&actor.s.eidolon>=4&&actor.charges>=2)r.energyRegen+=.15;
      if(actor.id==='1013')r.crit+=(actor.hertaCritStacks||0)*.03;
      if(actor.id==='1305'){r.crit+=actor.ratioStacks*.025;r.critDamage+=actor.ratioStacks*.05;}
      if(ellen||astra)collaborationStats(actor,r,excludeConverted);
      for(const owner of melodyOwners)if(present(owner)&&owner.melodyUntil>owner.turn)r.critDamage+=owner.eq.cone.params[2];
      sixthStats(actor,r,forMemo);finalStats(actor,r,forMemo);
      if(G){const extra=G.conditional(actor,r,forMemo);r.crit+=extra.crit;r.critDamage+=extra.critDamage;r.damage+=extra.damage;r.atk+=actor.s.baseAtk*extra.atk;}if(!Number.isFinite(r.speed)||r.speed<=0)throw Error('После бонусов наборов скорость должна оставаться положительной.');return r;
    }
    function record(actor,label,damage=0,kind='effect',crits=null,details={}){if(keepLog)events.push({eventId:events.length+1,sourceAction:activeActor?.actionKey??null,...(copying?{copyOf:copying.id}:{}),...(activeActor?.jointKey?{jointKey:activeActor.jointKey}:{}),time:now,actor:actor?.id||'dummy',label,damage,kind,...details,...(boss?{enemyHP:dummies.map(d=>d.hp),phase:boss.phase,...(waves?{wave:boss.wave,enemyIds:dummies.map(d=>d.uid)}:{})}:{}),...(crits?.length?{crits}:{}),sp,energy:actor?.energy||0,resource:actor?.resource||0,special:actor?.mood??actor?.fervor??actor?.gems??actor?.resource??0,punchline:aha.punchline,banger:actor?banger(actor):0,memory:memories.filter(m=>m.active).map(m=>m.name+' '+Math.round(m.unit.currentHP)+'/'+Math.round(memoStat(m).hp)+' HP').join(' · ')+(form.active?' · Каослана '+form.turns+'/8':'')+(elationActors.length?' · Юмор '+aha.punchline+' · Хит '+(actor?banger(actor):0):''),toughness:dummies.map(d=>d.toughness),exo:dummies.map(d=>d.exo)});}
    function beginAction(actor){updateDebt();if(!turnOwner)turnSPSpent=0;for(const ally of actors)refreshPunklorde(ally);actor.advanceSnapshot=Object.fromEntries(actors.map(a=>[a.id,a.distance]));activeActor=actor;actor.jointKey=null;actor.actionKey=++actionSerial;actor.actionSPSpent=0;const mydei=find('1404');if(mydei)mydei.healCharge=0;actor.tribAttackDamage=0;const aglaea=find('1402');if(aglaea?.s.eidolon>=2)aglaea.aglaeaChain=actor===aglaea?Math.min(3,(aglaea.aglaeaChain||0)+1):0;actor.arcanaProcs={};actor.struckWeightless=false;actor.kafkaDebuffedTargets=null;actor.toughnessUsed={};actor.breakHits={};actor.karmaTargets=new Set();const cast=find('1407');if(cast)cast.healCaps=new Map();for(const d of dummies)d.hysiCount=0;}
    function acheronGain(amount,target=0,reason='Умение Ахерон'){const a=find('1308');if(!a||a.defeated||a.acheronUlting)return;const before=a.resource;a.resource=Math.min(12,a.resource+amount);if(dummies[target])dummies[target].knots=(dummies[target].knots||0)+amount;if(scenario.audit)record(a,'Рассечённый сон · '+reason,0,'resource',null,{targets:[target],before,after:a.resource});}
    // Only transient action bookkeeping is restored. Damage, resources, buffs,
    // gauges and other combat outcomes of the nested action remain committed.
    function withActionContext(callback){
      const parent=activeActor,owner=turnOwner,spent=turnSPSpent;
      const keys=['actionKey','actionKind','actionSPSpent','advanceSnapshot','tribAttackDamage','basicTotal','collabAction','diving','arcanaProcs','struckWeightless','kafkaDebuffedTargets','toughnessUsed','breakHits','karmaTargets','attackTargets','attackFollowup'];
      const saved=parent?keys.map(key=>[key,Object.hasOwn(parent,key),parent[key]]):[];
      const shared=parent?actors.flatMap(actor=>['healCharge','healCaps'].map(key=>[actor,key,Object.hasOwn(actor,key),actor[key]])):[];
      const hysi=dummies.map(enemy=>[enemy,enemy.hysiCount]);
      try{return callback();}
      finally{
        if(parent)for(const [key,exists,value]of saved){if(exists)parent[key]=value;else delete parent[key];}
        for(const [actor,key,exists,value]of shared){if(exists)actor[key]=value;else delete actor[key];}
        if(parent)for(const [enemy,count]of hysi)if(dummies.includes(enemy))enemy.hysiCount=count;
        activeActor=parent;turnOwner=owner;turnSPSpent=spent;
      }
    }
    function isolatedAction(handler){return function(...args){return withActionContext(()=>handler(...args));};}
    function endRecipientEffects(actor){
      if(actor.extraTurnActive||actor.seeleExtraPending||actor.seeleExtraActive)return;
      if(scenario.audit)for(const effect of actor.buffs)if(effect.expires<=actor.turn)
        record(actor,'Истёк эффект · '+effect.key,0,'buff-expired');
      actor.buffs=actor.buffs.filter(effect=>effect.expires>actor.turn);
      expireBangers(actor);
      for(const key of incomingRules.shields)
        if(actor[key]?.expires<=actor.turn)removeShield(actor,key,'expired');
      actor.currentHP=Math.min(actor.currentHP,stat(actor).hp);
      if(G)G.endTurn(actor);
    }
    function mostKnots(){
      const targets=allTargets();
      return targets.reduce((a,b)=>(dummies[a].knots||0)>=(dummies[b].knots||0)?a:b,targets[0]);
    }
    function acheronEX(actor){
      // A reaction rejected by control must not spend the once-per-turn trigger.
      actor.exTurn=actor.turn;
      beginAction(actor);
      actor.followups++;
      if(G)G.followupStart(actor,actors);
      const options={followup:true,ultimate:true,group:true,toughness:0};
      hit(actor,3,allTargets(),'Ахерон EX · бонус-атака',options);
      for(let n=0;n<6;n++)hit(actor,.8,[randomTarget()],'Ахерон EX · отскок',options);
      acheronGain(1,mostKnots(),'EX-эйдолон');
      if(G)G.followupEnd(actor);
      afterAttack(actor,false,'followup');
    }
    function imbibitorEX(actor){
      beginAction(actor);
      actor.followups++;
      buff(actor,actor.id,'imbibitorEX',{damage:2.4},3);
      if(G)G.followupStart(actor,actors);
      for(let n=0;n<6;n++)hit(actor,5/6,allTargets(),'Пожиратель Луны EX · удар',{kind:'basic',basicAttack:false,followup:true,group:true,toughness:0});
      actor.squama=Math.min(params('1213','03')[3]+1,(actor.squama||0)+1);
      actor.resource=actor.squama;
      if(G)G.followupEnd(actor);
      afterAttack(actor,false,'followup');
    }
    function lordAdd(actor,regular,extra){
      const extraHits=actor.s.exEidolon&&actor.turn<=lord.exUntil?extra:0;
      lord.hits=Math.min(actor.s.exEidolon?30:10,lord.hits+regular+extraHits);
      if(lord.hits>=30)lord.distance=0;
    }
    const defenseDebuffs=['exposed','swUltUntil','swDefUntil','swanDefUntil','fugueDefUntil','anaxaDefUntil','mishaDefUntil','wiltUntil','weightlessUntil','pelaTechniqueUntil'];
    function applyDefenseDebuff(actor,index,key,duration){
      const target=dummies[index];
      target[key]=target.turn+duration;
      if(G?.has(actor,'132',4)&&!actor.eq.smithTriggered){
        actor.eq.smithTriggered=true;
        for(const ally of actors)buff(ally,'132','comburent',{damage:.15},2);
      }
      debuffApplied(actor,index);
    }
    function debuffApplied(actor,target=0){if(G)G.debuff(actor);const key=activeActor?'a'+activeActor.actionKey:'e'+enemySerial+':'+actor.id;if(!creditedDebuffs.has(key)){creditedDebuffs.add(key);acheronGain(1,target,'Ослабление · '+data.characters[actor.id].name);}}
    function arcanaAdd(index,chance,amount=1,guaranteed=false){
      const actor=find('1307');
      if(!actor||actor.defeated||(boss&&dummies[index].hp<=0)||!guaranteed&&!chanceOf('arcana',effectChance(actor,chance??params(actor.id,'04')[1],index)))return;
      const d=dummies[index];
      if(actor.s.novaflare){
        const extra=d.epiphanyUntil>d.turn?Array.from({length:amount},()=>Number(chanceOf('arcana-epiphany',.5))).reduce((sum,n)=>sum+n,0):0;
        d.arcanaStacks=(d.arcanaStacks||0)+(amount+extra)*(actor.s.eidolon>=6?2:1);
      }else d.arcanaStacks=Math.min(50,(d.arcanaStacks||0)+amount+(actor.s.eidolon>=6&&chanceOf('arcana-e6',.5)?1:0));
      setDot(d,'arcana',{owner:actor.id,expires:Infinity,coefficient:2.4});debuffApplied(actor,index);
    }
    function blackSwanDefense(actor,index){
      if(chanceOf('black-swan-defense',effectChance(actor,1,index)))applyDefenseDebuff(actor,index,'swanDefUntil',3);
    }
    function blackSwanEntry(actor,added=dummies){
      for(const index of allTargets())if(added.includes(dummies[index])){
        arcanaAdd(index);
        if(actor.s.novaflare){blackSwanDefense(actor,index);if(actor.s.eidolon>=2)arcanaAdd(index,1,30);}
      }
    }
    function swanEpiphanyEnergy(enemy){
      const swan=find('1307');
      if(!swan||swan.defeated||!(swan.s.eidolon>=4)||!(enemy.epiphanyUntil>enemy.turn))return;
      if(!swan.s.novaflare&&enemy.swanEnergyUsed)return;
      enemy.swanEnergyUsed=true;
      energy(swan,8);
      record(swan,'Чёрный Лебедь E4 · 8 энергии');
    }
    function setDot(enemy,key,value){
      const old=enemy[key];
      value.appliedOrder=old?.expires>=enemy.turn&&old.owner===value.owner?(old.appliedOrder??++dotSerial):++dotSerial;
      enemy[key]=value;return value;
    }
    function dotDefeat(index){
      const fallen=dummies[index],living=allTargets();
      if(!living.length)return;
      const jiao=find('1218'),swan=find('1307'),sampo=find('1108');
      if(present(jiao)&&jiao.s.eidolon>=6&&fallen.ashenBurn?.expires>=fallen.turn){
        const stacks=i=>dummies[i].ashenBurn?.expires>=dummies[i].turn?dummies[i].ashStacks:0;
        const minimum=Math.min(...living.map(stacks));
        const tied=living.filter(i=>stacks(i)===minimum);
        const to=tied[pick('jiaoqiu-e6-transfer',tied.length)];
        const d=dummies[to];
        d.ashStacks=Math.min(9,stacks(to)+fallen.ashStacks);
        setDot(d,'ashenBurn',{owner:jiao.id,expires:d.turn+params(jiao.id,'04')[4],coefficient:fallen.ashenBurn.coefficient});
        debuffApplied(jiao,to);
        record(jiao,'Цзяоцю E6 · перенос Жаркого пепла',0,'effect',null,{targets:[to],stacks:d.ashStacks});
      }
      if(present(swan)&&!swan.s.novaflare&&swan.s.eidolon>=2&&fallen.arcana?.expires>=fallen.turn)
        for(const i of living)if(Math.abs(i-index)===1)arcanaAdd(i,1,6);
      if(present(sampo)&&sampo.s.eidolon>=2&&dotTypes(index).has('wind'))sampoWind(sampo,living,1);
    }
    function dotInventory(index){
      const d=dummies[index],entries=[];
      for(const key of dotKeys)if(d[key]?.expires>=d.turn){
        const type=shockKeys.includes(key)?'shock':burnKeys.includes(key)?'burn':['hysiBleed','hysiBleedE1','lukaBleed'].includes(key)?'bleed':'wind';
        const types=key==='arcana'&&(d.epiphanyUntil>d.turn||find('1307')?.s.novaflare)?['wind','bleed','burn','shock']:[type];
        entries.push({key,owner:d[key].owner,types,break:false,appliedOrder:d[key].appliedOrder??0});
      }
      for(const [element,type]of [['Physical','bleed'],['Fire','burn'],['Wind','wind'],['Thunder','shock']]){
        const status=d.breakStatuses?.[element];
        if(status?.remaining>0)entries.push({key:'break:'+element,owner:status.owner,types:[type],break:true,element,appliedOrder:status.appliedOrder??0});
      }
      return entries;
    }
    function dotTypes(index){return new Set(dotInventory(index).flatMap(entry=>entry.types));}
    function orderedDots(index){return dotInventory(index).sort((a,b)=>Number(a.key==='arcana')-Number(b.key==='arcana')||a.appliedOrder-b.appliedOrder);}
    function naturalDots(index){
      const enemy=dummies[index],pending=orderedDots(index);
      for(const entry of pending){
        if(dummies[index]!==enemy||boss&&enemy.hp<=0)break;
        if(entry.break){
          if(enemy.breakStatuses?.[entry.element]?.remaining>0)breakTick(index,1,true,entry.element,true);
        }else if(enemy[entry.key]?.expires>=enemy.turn){
          dotHit(index,entry.key,1,entry.key==='arcana'?'Тик Аркана':burnKeys.includes(entry.key)?'Тик Горения':'Тик DoT',true);
        }
      }
    }
    function hysiApply(targets){const actor=find('1410');if(!present(actor))return;for(const i of targets){const d=dummies[i],have=dotTypes(i),missing=['wind','bleed','burn','shock'].filter(k=>!have.has(k)),type=(missing.length?missing:['wind','bleed','burn','shock'])[pick('hysilens-dot-type',(missing.length||4))];if(chanceOf('hysilens-dot',effectChance(actor,1,i,type))){const key={wind:'hysiWind',bleed:'hysiBleed',burn:'hysiBurn',shock:'hysiShock'}[type];const p=params(actor.id,'04');setDot(d,key,{owner:actor.id,expires:d.turn+p[4],coefficient:type==='bleed'?p[3]:p[1]});debuffApplied(actor,i);if(actor.s.eidolon>=1&&chanceOf('hysilens-e1',effectChance(actor,1,i,type))){setDot(d,key+'E1',{...d[key]});debuffApplied(actor,i);}}}}
    function hysiExtra(index){const h=find('1410'),d=dummies[index];if(!present(h)||!(h.hysiUntil>h.turn)||(d.hysiCount||0)>=(h.s.eidolon>=6?12:8))return;d.hysiCount=(d.hysiCount||0)+1;hit(h,params(h.id,'03')[3]+(h.s.eidolon>=6?.2:0),[index],'Зона Гисиленсы · DoT',{dot:true,noHysi:true});if(find('1307')){if(enemyPhase)arcanaAdd(index);else{const owner=activeActor||h;owner.arcanaProcs??={};if(find('1307')?.s.novaflare||(owner.arcanaProcs[index]||0)<3){owner.arcanaProcs[index]=(owner.arcanaProcs[index]||0)+1;arcanaAdd(index);}}}}
    function interpret(index,count=1){const h=find('1401');if(!h)return;const d=dummies[index],before=d.interpret||0;d.interpret=Math.min(42,before+count);h.answers=Math.min(99,(h.answers||0)+d.interpret-before);}
    const enemyHPFraction=index=>boss?dummies[index].hp/dummies[index].maxHP:1;
    const weaknessCount=index=>elements.filter(element=>hasWeakness(index,element)).length;
    function hasWeakness(index,element){
      const enemy=dummies[index];
      return !boss||enemy.sublimationUntil>enemy.turn||enemy.weaknesses.includes(element)||enemy.swWeaknessUntil>enemy.turn&&enemy.swWeakness===element||
        enemy.implantedWeaknesses?.[element]>enemy.turn;
    }
    function implantWeakness(index,element,duration){
      const enemy=dummies[index];
      enemy.implantedWeaknesses??={};
      enemy.implantedWeaknesses[element]=Math.max(enemy.implantedWeaknesses[element]||0,enemy.turn+duration);
    }
    function astaCharge(actor,targets){
      const [,cap]=params(actor.id,'04');
      for(const i of targets)actor.charges=Math.min(cap,actor.charges+(hasWeakness(i,'Fire')?2:1));
    }
    // Debt restricts the top of the HP bar. Only actual damage is credited to the party.
    function setElationDebt(d,amount,reason){
      const before=d.elationDebt||0;
      d.elationDebt=Math.min(d.maxHP,Math.max(amount,aeon.s.eidolon>=6?d.maxHP*.2:0));
      const lost=Math.max(0,d.hp-(d.maxHP-d.elationDebt));
      d.hp-=lost;
      d.debtLoss=(d.debtLoss||0)+lost;
      if(scenario.audit&&d.elationDebt!==before)record(aeon,'Долг Радости · '+d.name,0,'elation-debt',null,
        {target:dummies.indexOf(d),uid:d.uid,reason,previousDebt:before,debt:d.elationDebt,hpCap:d.maxHP-d.elationDebt,hpLoss:lost});
    }
    function rosterEnemyEntry(enemies,phaseDebt=0){
      const wolf=find('1506');
      for(const d of enemies){
        if(present(wolf)&&wolf.s.eidolon>=6){
          d.weaknesses=[...elements];
          for(const element of elements){
            const base=d.resistances[element]??0;
            d.resistances[element]=base===0?-.2:Math.min(0,base);
          }
        }
        if(boss&&present(aeon)){
          const inherited=d===enemies[0]?Math.min(d.maxHP*debtParams[2],phaseDebt*debtParams[1]):0;
          setElationDebt(d,inherited,inherited?'phase':'entry');
        }
      }
    }
    function enemyDamage(index,amount,attacker=null,kind,attribution={}){
      if(!Number.isFinite(amount)||amount<0)throw Error('Некорректное количество исходящего урона.');
      if(!boss)return amount;
      const target=dummies[index];
      if(target.hp<=0||target.withdraw)return 0;
      if(target.barrier&&attacker){
        target.barrierOwner=attacker;
        return 0;
      }
      if(boss.shield>0){
        boss.shield=Math.max(0,boss.shield-amount);
        if(!boss.shield)record(null,'Гарнизонный барьер разрушен',0,'shield-break');
        return 0;
      }
      const herta=attacker&&find('1013'),aboveHalf=herta&&enemyHPFraction(index)>.5;
      const effective=Math.min(amount,target.hp);
      target.hp-=effective;
      if(present(aeon)&&effective>0)setElationDebt(target,(target.elationDebt||0)+effective*debtParams[0],'hit');
      if(aboveHalf&&enemyHPFraction(index)<=.5&&!herta.defeated){
        herta.hertaSpins=(herta.hertaSpins||0)+1;
        if(herta.s.eidolon>=2)herta.hertaCritStacks=Math.min(5,(herta.hertaCritStacks||0)+1);
      }
      if(target.hp<=0){
        // A phase transition isn't a second kill of the same boss.
        if(waves||index!==0||boss.phase===3){
          if(waves){
            boss.defeated++;
            if(target.id===encounters.gepard){
              boss.lock=null;
              for(const minion of dummies)if(minion.summoner===target.uid&&minion.hp>0)minion.withdraw=true;
            }
          }
          const owner=attacker?._memo?.owner||attacker||find(attribution.damageOwner);
          if(owner)energy(owner,10,'defeat');
          const phainon=find('1408');
          if(present(phainon)&&phainon.s.eidolon>=1&&owner)
            phainon.phainonE1Kills=Math.min(12,(phainon.phainonE1Kills||0)+1);
          if(attacker?.id==='8001'&&attacker.s.eidolon>=1&&kind==='ultimate'&&attacker.trailKillAction!==attacker.actionKey){
            attacker.trailKillAction=attacker.actionKey;
            energy(attacker,10,'talent');
          }
          dotDefeat(index);
          if(owner?.id==='1002'&&owner.s.eidolon>=4&&kind==='ultimate'){
            owner.distance=0;
            record(owner,'Дань Хэн E4 · продвижение после победы',0,'advance');
          }
          const pela=find('1106'),ty=find('1202');
          if(present(pela)&&pela.s.eidolon>=1)energy(pela,5,'talent');
          if(owner&&!attacker?._memo&&present(ty)&&ty.s.eidolon>=2&&blessedAlly(ty)===owner&&owner.blessedKillTurn!==owner.turn){
            owner.blessedKillTurn=owner.turn;
            energy(owner,5,'talent',ty);
          }
          for(const id of new Set(dotInventory(index).map(dot=>dot.owner))){
            const caster=find(id);
            if(caster?.eq?.cone?.id==='24003')energy(caster,caster.eq.cone.params[3],'cone',caster);
          }
        }
        swanEpiphanyEnergy(target);
        const hanya=find('1215');
        if(hanya&&!hanya.defeated&&hanya.burden===index){
          if((hanya.burdenRefunds||0)<=1){gainSP(1,'refund',hanya);record(hanya,'Ноша · SP при гибели цели');}
          hanya.burden=undefined;
        }
        silverTransfer(index);
        if(attacker?.id==='1310'&&attacker.s.novaflare)fireflyExtraTurn(attacker);
        const seele=find('1102');
        if(seele?.s.novaflare&&!seele.defeated)
          seeleDefeat(seele,target,attacker===seele,kind);
        if(G)G.enemyDefeated(actors);
        const moze=find('1223');
        if(moze?.departed&&moze.prey===index)leavePrey(moze);
        const ratio=find('1305');
        if(ratio?.ratioTarget===index)ratio.ratioMarks=0;
        if(find('1308')&&!find('1308').defeated&&target.knots>0){
          const next=mostKnots();
          if(next!==undefined)dummies[next].knots=(dummies[next].knots||0)+target.knots;
          target.knots=0;
        }
        if(attacker?.id==='1008'&&attacker.currentHP<=stat(attacker).hp*.3)heal(attacker,stat(attacker).hp*.2,attacker);
        const kafka=find('1005');
        const shocked=target.breakStatuses?.Thunder?.remaining>0||
          [target.shock,target.kafkaShock,target.hysiShock,target.hysiShockE1].some(shock=>shock?.expires>target.turn);
        if(kafka&&!kafka.defeated&&shocked)energy(kafka,5);
        record(null,target.name+' побеждён',0,'enemy-defeated',null,{targets:[index],...(waves?{uid:target.uid}:{}),damageOwner:attribution.damageOwner??attacker?.id??null,triggerSource:attribution.triggerSource??attacker?.id??null,damageKind:kind||'unknown',attackKillCredit:attacker?.id??null,sourceAction:attribution.sourceAction??activeActor?.actionKey??null});
      }
      return effective;
    }
    function trueHit(actor,amount,targets,label,kind='true',creditKill=false,triggerSource=actor.id){
      if(!Number.isFinite(amount)||amount<0)throw Error('Некорректное количество истинного урона.');
      let total=0;
      for(const i of targets){
        const value=enemyDamage(i,amount/targets.length,creditKill?actor:null,kind,{damageOwner:actor.id,triggerSource});
        actor.total+=value;damageByTarget[i]+=value;total+=value;
        if(scenario.audit)record(actor,'Расчёт истинного урона',0,'true-damage-calculation',null,{targets:[i],damageKind:kind,triggerSource,requestedDamage:amount/targets.length,calculated:amount/targets.length,effectiveDamage:value,multiplier:1});
      }
      record(actor,label,total,kind,null,{targets});
      return total;
    }
    function cipherPatron(actor){
      const living=allTargets();
      if(!living.includes(actor.patron))actor.patron=living.reduce((best,i)=>dummies[i].maxHP>dummies[best].maxHP?i:best,living[0]);
      return actor.patron;
    }
    function anaxaImplant(actor,index){
      const missing=elements.filter(element=>!hasWeakness(index,element)),pool=missing.length?missing:elements;
      implantWeakness(index,pool[pick('anaxa-weakness',pool.length)],params(actor.id,'04')[1]);
    }
    function anaxaSkill(actor,primary=enemyFor(actor)){beginAction(actor);if(actor.odeAnaxaReady){actor.odeAnaxaReady=false;const c=find('1415');actor.odeAnaxaUntil=actor.turn+1;for(const ally of actors)if(data.characters[ally.id].path==='Mage')buff(ally,'1415','odeKnowledge',{atk:.6},2);}actor.actionKind='skill';if(actor.s.eidolon>=1&&!actor.anaxaE1Used){actor.anaxaE1Used=true;gainSP(1,'refund',actor);record(actor,'Анакса E1 · восстановлено 1 SP');}if(actor.s.eidolon>=4){actor.anaxaE4=Math.min(2,(actor.anaxaE4Until>=actor.turn?actor.anaxaE4:0)+1);actor.anaxaE4Until=actor.turn+2;buff(actor,actor.id,'anaxaE4',{atk:.3*actor.anaxaE4},2);}if(G)G.beforeSkill(actor);energy(actor,30);const visited=new Set(),p=params(actor.id,'02'),bonus=p[2]*allTargets().length;
      for(let n=0;n<1+p[1]+(actor.odeAnaxaHits||0);n++){
        const living=allTargets();if(!living.length)break;
        const fresh=living.filter(i=>!visited.has(i)),pool=fresh.length?fresh:living;
        const i=n===0&&living.includes(primary)?primary:pool[pick('anaxa-bounce',pool.length)];
        visited.add(i);
        if(actor.s.eidolon>=1)applyDefenseDebuff(actor,i,'anaxaDefUntil',2);
        hit(actor,p[0],[i],'Анакса · попадание',{bonus,toughness:n===0?10:5});
      }
      afterAttack(actor);if(G)finishSkill(actor);
      return weaknessCount(primary)>=5?primary:undefined;
    }
    function hertaSkill(actor){
      const targets=allTargets(),primary=targets[0];
      if(primary===undefined)return;
      const enhanced=(actor.inspiration||0)>0;
      if(enhanced&&!copying)actor.inspiration--;
      interpret(primary);
      const highest=enhanced&&actor.s.eidolon>=1?Math.max(...targets.slice(0,3).map(i=>dummies[i].interpret||1)):0;
      const stacks=(dummies[primary].interpret||1)+.5*highest;
      const double=actors.filter(a=>data.characters[a.id].path==='Mage').length>=2?2:1;
      const boost=enhanced&&stacks>=42?.5:0,skillParams=params(actor.id,enhanced?'09':'02');
      hit(actor,skillParams[0],[primary],'Герта · первый удар',{bonus:boost});
      for(const count of [3,5])hit(actor,skillParams[0],targets.slice(0,count),'Герта · повтор навыка',{bonus:boost});
      if(enhanced){
        for(const i of allTargets())hit(actor,skillParams[2]+stacks*params(actor.id,'04')[i===primary?0:1]*double,[i],'Герта · завершение усиленного навыка',{bonus:boost});
        if(!copying){
          dummies[primary].interpret=actor.s.eidolon>=1?15:1;
          if(actor.s.eidolon>=2)actor.distance=Math.max(0,actor.distance-3500);
        }
      }
      afterAttack(actor);
    }
    function fuyuanTurn(extra=false){const actor=find('1222');if(!present(actor)||form.active||fuyuan.acting||fuyuan.actions<=0)return;fuyuan.acting=true;beginAction(actor);if(!extra){fuyuan.actions--;fuyuan.distance=10000;}actor.followups++;if(G)G.followupStart(actor,actors);const p=params(actor.id,'04'),all=allTargets();hit(actor,p[1],all,'Фуюань · бонус-атака',{summon:'fuyuan',followup:true,group:true});const living=allTargets(),preferred=living.filter(i=>dummies[i].toughness>0&&hasWeakness(i,'Fire')),pool=preferred.length?preferred:living;if(pool.length)hit(actor,p[7],[pool[pick('fuyuan-extra',pool.length)]],'Фуюань · дополнительный удар',{summon:'fuyuan',followup:true,group:true,toughness:10});if(actor.s.eidolon>=6)for(let n=0;n<4;n++){const intact=all.filter(i=>dummies[i].toughness>0),pool=intact.length?intact:all;hit(actor,.5,[pool[pick('fuyuan-e6',pool.length)]],'Фуюань E6 · дополнительный удар',{summon:'fuyuan',followup:true,group:true,toughness:5});}if(G)G.followupEnd(actor);const allies=livingAllies();if(actor.s.eidolon>=4&&allies.length)heal([...allies].sort((a,b)=>a.currentHP-b.currentHP)[0],stat(actor).atk*.4,actor);for(const a of allies){cleanse(a,actor);heal(a,stat(actor).atk*p[2]+p[3],actor);}afterAttack(actor,false,'followup');fuyuan.acting=false;actor.fuyuanActive=fuyuan.actions>0;}
    function yunliCounter(actor,incoming=false,target=0){actor.parry=false;beginAction(actor);actor.followups++;actor.actionKind='ultimate';const c=incoming||actor.yunliCull;if(!incoming)actor.yunliCull=!c;energy(actor,10);buff(actor,actor.id,'yunliAtk',{atk:.3},1);if(G)G.followupStart(actor,actors);const p=params(actor.id,'03'),options={followup:true,ultimate:true,extraCritDamage:p[1],group:true,toughness:10,bonus:actor.s.eidolon>=1?.2:0,extraCrit:actor.s.eidolon>=6?.15:0,extraResPen:actor.s.eidolon>=6?.2:0};hit(actor,p[0],[target],'Интуит · '+(c?'Истребление':'Вырубка'),options);if(dummies.length>1)hit(actor,p[5],[target-1,target+1].filter(i=>i>=0&&i<dummies.length),'Интуит · соседние цели',options);if(c)for(let n=0;n<p[3]+(actor.s.eidolon>=1?3:0);n++)hit(actor,p[6],[randomTarget()],'Интуит · дополнительный удар',{...options,toughness:2.5});if(actor.s.eidolon>=4)buff(actor,actor.id,'yunliE4',{effectRes:.5},1);if(G)G.followupEnd(actor);afterAttack(actor,true,'followup');}
    function sparkleFigment(sparkle=find('1306')){
      return sparkle?.s.novaflare&&!sparkle.defeated&&sparkle.figmentUntil>sparkle.turn?sparkle.figment:0;
    }
    function sparkleVulnerability(actor){
      const sparkle=find('1306'),count=sparkleFigment(sparkle);
      const cipher=actor.buffs.some(b=>b.source==='1306'&&b.key==='cipher'&&b.expires>=actor.turn);
      return count*(params('1306','04')[1]+(cipher?params('1306','03')[2]:0));
    }
    function breakValue(actor){const hmc=find('8005'),dahlia=find('1321');const teamBonus=(present(hmc)&&hmc.s.eidolon>=4&&actor!==hmc?breakValue(hmc)*.15:0)+(dahlia?.s.eidolon>=6&&actor.id===dahlia.partner?1.5:0);const eq=G?G.modifiers(actor,actors,data):{};return subspaceBreakEffect+teamBonus+actor.s.breakEffect+(actor.id==='1310'&&actor.s.novaflare&&actor.combustionUntil>now?.25:0)+(actor.eq?.p.BreakDamageAddedRatioBase||0)+(eq.breakEffect||0)+actor.buffs.reduce((n,b)=>n+(b.values.breakEffect||0),0)+(present(find('1303'))?.2:0)+(actor.id==='1225'?.3:0)+(hasFoxPrayer(actor)?params('1225','02')[1]:0)+(actor.id==='1301'&&actor.s.eidolon>=6?.2:0)+(actor.id==='1206'&&actor.s.eidolon>=4?.4:0)+(hmc?.hmcUntil>hmc?.turn?params(hmc.id,'03')[2]:0)+(actor.id==='1317'&&actor.ink>0?.3:0)+(actor.id==='1310'?Math.max(0,stat(actor).atk-1800)*.0008:0)+(G?.has(actor,'307')&&thresholdStats(actor).speed>=145?.2:0);}
    function slowed(index){const d=dummies[index];return d.ratioTechniqueSlowUntil>d.turn||d.weightlessUntil>d.turn||d.slowUntil>d.turn||d.weltSlowUntil>d.turn||d.imprisonedUntil>d.turn||d.breakSlowUntil>d.turn||d.swSpeedUntil>d.turn;}
    // Toughness uses the current in-game scale: a normal basic removes 10.
    // Older models aggregate damage packets: their per-target toughness budget is
    // consumed once per action. New break models explicitly split every packet.
    function toughnessAmount(actor,target,label,options,kind){
      if(options.toughness!==undefined)return options.toughness;
      if(options.dot||kind==='additional'||kind==='dot')return 0;
      const adjacent=/соседние|взрыв/.test(label),id=actor.id;
      if(/отскок|попадание/.test(label)&&['1009','1004','1304','1405'].includes(id))return id==='1304'?10/7:id==='1004'?10:5;
      if(options.summon==='lord')return options.secondary?0:5;
      const budgets={basic:10,skill:20,ultimate:20,followup:10};
      const overrides={'1009':{skill:10},'1013':{skill:10},'1107':{skill:10},'1204':{skill:10},'1302':{skill:10,ultimate:20},'1222':{skill:10,ultimate:20,followup:10},'1403':{basic:10,followup:5,ultimate:20},'1225':{basic:actor.fugueUntil>actor.turn?10:10},'1314':{basic:10,ultimate:20,followup:10},'1213':{basic:actor.s.policy==='basic'?10:40,ultimate:20}};
      const amount=adjacent?((overrides[id]?.[kind]??budgets[kind]??0)/2):(overrides[id]?.[kind]??budgets[kind]??0);
      actor.toughnessUsed??={};const key=target+':'+kind;if(actor.toughnessUsed[key])return 0;actor.toughnessUsed[key]=true;return amount;
    }
    function hasFoxPrayer(actor,fugue=find('1225')){
      return Boolean(fugue&&fugue.fugueUntil>fugue.turn&&(fugue.prayer===actor.id||(fugue.s.eidolon>=6&&actor!==fugue)));
    }
    function efficiency(actor){const fugue=find('1225');return 1+(actor.id==='1222'&&actor.s.eidolon>=1?.5:0)+(fugue?.s.eidolon>=1&&hasFoxPrayer(actor,fugue)?.5:0)+(actor.id==='1225'&&actor.s.eidolon>=6?.5:0)+(actor.id==='1301'&&actor.s.eidolon>=6?.2:0)+(find('1303')?.meiSkillUntil>find('1303')?.turn?.5:0)+(find('1321')?.dahliaUntil>find('1321')?.turn?.5:0)+(actor.id==='1310'&&actor.combustionUntil>now?.5+(actor.fireflyEnhanced&&actor.s.eidolon>=6?.5:0):0)+(actor.id==='1317'&&actor.ink>0?params(actor.id,'03')[0]:0);}
    function defenseMultiplier(actor,index,kind,summon=false,elationDamage=false,extraIgnore=0){
      const enemyLevel=dummies[index].level??scenario.enemyLevel;
      if(!enemyLevel)return 1;
      const enemy=dummies[index];
      let reduction=extraIgnore+(G?.coneIgnore(actor,kind)||0)+improvDefenseIgnore+(actor===aeon&&facesActive()?ascent('1511')[1]:0);
      if(facesActive()&&present(find('1501')))reduction+=ascent('1501')[0];
      if(facesActive()&&actor.id==='1505')reduction+=ascent('1505')[1];
      if(actor.id==='1302'&&actor.s.eidolon>=6&&kind==='ultimate')reduction+=.3;
      if(actor.id==='1310'&&actor.s.eidolon>=1&&actor.fireflySkill&&['skill','break','superbreak'].includes(kind))reduction+=.15;
      const recipient=actor._memo?.owner||actor;
      const sundayDef=recipient.buffs.find(b=>b.key==='sundayDef'&&b.expires>=recipient.turn);
      if(sundayDef)reduction+=summon?.4:.16;
      if(find('1306')?.s.novaflare&&find('1306').s.eidolon>=2)reduction+=sparkleFigment()*.1;
      else if(find('1306')?.s.eidolon>=2)reduction+=(recipient.buffs.find(b=>b.key==='sparkleTalent'&&b.expires>=recipient.turn)?.values.stacks||0)*.08;
      const mei=find('1303');if(mei?.s.eidolon>=1&&mei.meiUltUntil>mei.turn)reduction+=.2;
      const cerydra=find('1412'),tribbie=find('1403'),dan=find('1414');
      if(find('1513')?.s.eidolon>=4&&actor.buffs.some(b=>b.key==='waveE4'&&b.expires>=actor.turn))reduction+=.18;
      const gil=find('1509');if(gil?.buffs.some(b=>b.key==='kingAcknowledgement'&&b.expires>=gil.turn)&&(actor===gil||gil.s.eidolon>=1))reduction+=params(gil.id,'02')[4];
      if(actor.id==='1505'&&actor.s.eidolon>=4)reduction+=.15;
      if(elationDamage&&find('1502')?.s.eidolon>=1)reduction+=.2;
      if(dan?.s.eidolon>=6&&dan.bondmate===actor.id)reduction+=.12;
      if(find('1415')?.demiE6Defense)reduction+=.2;
      if(actor.id==='1404'&&actor.s.eidolon>=2&&actor.vendetta)reduction+=.15;
      if(actor.id==='1402'&&actor.s.eidolon>=2)reduction+=.14*(actor.aglaeaChain||0);
      if(kind!=='memo'&&cerydra?.s.eidolon>=1&&cerydra.merit===actor.id)reduction+=.16+(kind==='skill'&&(cerydra.cCharge>=6||actor.peerageOriginal)?.2:0);
      if(tribbie?.s.eidolon>=4&&tribbie.sanctifyUntil>tribbie.turn)reduction+=.18;
      if(actor.id==='1314'&&actor.buffs.some(b=>b.key==='jadeE4'))reduction+=.12;
      if(actor.id==='1315'&&actor.s.eidolon>=1)reduction+=.16;
      if(actor.id==='1317'&&actor.s.eidolon>=1&&actor.ink>0)reduction+=.15;
      if(enemy.anaxaDefUntil>enemy.turn)reduction+=.16;
      if(enemy.pelaTechniqueUntil>enemy.turn)reduction+=.2;
      if(enemy.weightlessUntil>enemy.turn)reduction+=params('1004','04')[1];
      if(actor.id==='1014'&&actor.s.eidolon>=2)reduction+=Math.min(15,actor.resonanceEarned||0)*.01;
      if(actor.id==='1015'&&actor.s.eidolon>=6&&kind==='skill')reduction+=.2;
      if(actor.id==='1221'&&actor.s.eidolon>=2&&(kind==='followup'||kind==='ultimate'))reduction+=.2;
      if(find('1222')?.s.eidolon>=1&&enemy.maxToughness&&enemy.toughness===0)reduction+=.2;
      if(enemy.mishaDefUntil>enemy.turn)reduction+=.16;
      if(enemy.exposed>enemy.turn)reduction+=params('1106','03')[1];
      if(enemy.swUltUntil>enemy.turn)reduction+=params('1006','03')[2];
      if(enemy.swDefUntil>enemy.turn)reduction+=params('1006','04')[1];
      if(enemy.swanDefUntil>enemy.turn)reduction+=params('1307','02')[3];
      if(actor.id==='1405')reduction+=.04*weaknessCount(index);
      const ash=find('1504');
      if(ash&&!ash.defeated&&ashBaitTarget(ash)!==undefined)reduction+=params(ash.id,'02')[3];
      if(enemy.balefireUntil>enemy.turn)reduction+=params('1507','03')[6];
      if(enemy.wiltUntil>enemy.turn)reduction+=params('1321','03')[2];
      if(enemy.fugueDefUntil>enemy.turn)reduction+=params('1225','02')[3];
      if(elationDamage&&G?.has(actor,'129',4))reduction+=.1+Math.min(10,Math.floor((aha.gainedPunchline||0)/5))*.01;
      if(G?.has(actor,'108',4))reduction+=!hasWeakness(index,'Quantum')?.1:.2;
      if(G?.has(actor,'116',4)){
        const dots=dotInventory(index).length;
        // Break DoTs count even without Black Swan; stale entries do not.
        reduction+=.06*Math.min(3,dots);
      }
      if(G?.has(actor,'119',4)&&['break','break-dot','superbreak'].includes(kind)){
        const effect=breakValue(actor);
        if(effect>=1.5)reduction+=.1;
        if(kind==='superbreak'&&effect>=2.5)reduction+=.15;
      }
      return damageRules.defense(80,enemyLevel,reduction,(scenario.enemyDefenseBonus||0)+enemyBuffValue(index,'defenseBonus'));
    }
    function resistanceMultiplier(index,element,penetration=0){return damageRules.resistance(dummies[index].resistances[element]??0,penetration);}
    function eidolonVulnerability(index){const d=dummies[index],dan=find('1414');return (d.memoryExposed?.35:0)+(d.swE2?.2:0)+(d.dahliaVulnUntil>d.turn?.12:0)+(d.stitch&&find('1402')?.s.eidolon>=1?.15:0)+(dan?.s.eidolon>=6&&dan.bondmate?.length?.2:0);}
    function eidolonEnemyRes(index,element){
      const d=dummies[index],swan=find('1307'),hysi=find('1410'),types={Wind:'wind',Fire:'burn',Physical:'bleed',Thunder:'shock'};
      return (d.weightlessUntil>d.turn&&find('1004')?.s.eidolon>=4?.3:0)+(find('1405')?.s.eidolon>=2?.2:0)+(find('1321')?.s.eidolon>=2?.2:0)+(find('1504')?.s.eidolon>=6&&ashBaitTarget(find('1504'))!==undefined?.2:0)+(find('1507')?.s.eidolon>=1&&find('1507').rageUntil>now?.2:0)+(hysi?.s.eidolon>=4&&hysi.hysiUntil>hysi.turn?.2:0)
        +(swan?.s.eidolon>=1&&types[element]&&dotTypes(index).has(types[element])?.25:0);
    }
    function breakMultiplier(actor,index,dot=false,element=data.characters[actor.id].element,stateMultiplier){
      const d=dummies[index],s=stat(actor),ruan=find('1303'),trib=find('1403'),rappa=find('1317');
      const generic=(zoneActive()?params(astra.id,'03')[2]:0)+sparkleVulnerability(actor)+sixthVulnerability(index)+eidolonVulnerability(index)+(d.firekissUntil>d.turn?d.firekiss*params('1210','04')[3]:0)+(d.weltVulnUntil>d.turn?.12:0)+(d.ashenBurn?.expires>=d.turn?.15+Math.max(0,(d.ashStacks||0)-1)*.05:0)+(d.hysiVulnUntil>d.turn?params('1410','02')[2]:0)+(trib?.tribZoneUntil>trib?.turn?.3:0)+(find('1406')?.4:0)+(d.lukaVulnUntil>d.turn?params('1111','03')[2]:0);
      const special=(d.befogUntil>d.turn?params('1222','03')[3]:0)+(d.besottedUntil>d.turn?params('1301','04')[0]:0)+(d.rappaVulnUntil>d.turn?(d.rappaVuln||0):0)+(actor.id==='1310'&&actor.combustionUntil>now?.2:0)+(actor.id==='1315'&&actor.duelUntil>actor.turn&&index===0?(actor.s.eidolon>=4?.42:.3):0)+(dot&&d.sampoVulnUntil>d.turn?params('1108','03')[1]:0)+(dot&&d.kafkaDotVulnUntil>d.turn?.3:0);
      const fugue=find('1225');
      return (1+breakValue(actor))*(fugue?.s.eidolon>=4&&hasFoxPrayer(actor,fugue)?1.2:1)*resistanceMultiplier(index,element,s.resPen+eidolonEnemyRes(index,element)+(d.archerQuantumUntil>d.turn&&element==='Quantum'?.2:0)+(d.luochaResUntil>d.turn?.2:0)+(d.avenResUntil>d.turn?.12:0)+(d.pelaIceUntil>d.turn&&element==='Ice'?.12:0)+(d.swResUntil>d.turn?d.swResAmount||.1:0)+(d.swWeaknessUntil>d.turn&&d.swWeakness===element?d.swWeaknessRes:0))*(1+generic+special)*(stateMultiplier??(d.toughness>0?.9:1))*(1-(scenario.enemyMitigation||0))*enemyMitigation(index);
    }
    function breakDamage(actor,index,multiplier=1,element=data.characters[actor.id].element,label='Пробитие',cap=dummies[index].maxToughness,stateMultiplier){
      const maxToughness=dummies[index].maxToughness;
      if(!maxToughness||boss&&dummies[index].hp<=0)return 0;const type={Physical:2,Fire:2,Wind:1.5,Thunder:1,Ice:1,Quantum:.5,Imaginary:.5}[element];
      return creditBreak(actor,index,breakBase*type*(.5+Math.min(maxToughness,cap)/40)*multiplier*breakMultiplier(actor,index,false,element,stateMultiplier),label,'break');
    }
    function creditBreak(actor,index,damage,label,kind){const cipher=find('1406'),patron=cipher?cipherPatron(cipher):undefined;damage=enemyDamage(index,damage*defenseMultiplier(actor,index,kind),null,kind,{damageOwner:actor.id,triggerSource:enemyPhase?actor.id:activeActor?.id||actor.id});if(aeon&&aha.acting)aha.instantDamage+=damage;actor.total+=damage;actor.breakDamage=(actor.breakDamage||0)+(kind==='superbreak'?0:damage);actor.superDamage=(actor.superDamage||0)+(kind==='superbreak'?damage:0);damageByTarget[index]+=damage;summerRecord(actor,damage);if(cipher&&!cipher.cipherUlting){const speed=stat(cipher).speed;cipher.bank=(cipher.bank||0)+damage*(index===patron?params(cipher.id,'04')[1]:.08)*(speed>=170?2:speed>=140?1.5:1)*(cipher.s.eidolon>=1?1.5:1);}record(actor,label+' · цель '+(index+1),damage,kind);const cy=find('1415');if(cy&&(cy.ripple||cy.cyreneZoneUntil>cy.turn))trueHit(actor,damage*cyreneTrueRatio(cy),[index],'Кирена · истинный урон пробития','true',false,cy.id);return damage;}
    function fireflyExtraTurn(actor){
      if(!actor.fireflyEnhanced||actor.s.eidolon<2||actor.turn<(actor.fireflyExtraReady||0))return;
      actor.fireflyExtraReady=actor.turn+2;actor.distance=0;
      record(actor,'Светлячок E2 · дополнительный ход');
    }
    function onBreak(actor,index,exo=false,element=data.characters[actor.id].element){
      const maxToughness=dummies[index].maxToughness;
      if(memory15&&!exo){dummies[index].commandStep=0;delete dummies[index].support;}
      const d=dummies[index];d.breaks++;actor.breakCount=(actor.breakCount||0)+1;
      const hmc=find('8005'),fugue=find('1225'),rappa=find('1317'),mei=find('1303'),booth=find('1315'),himeko=find('1003');
      d.distance+=10000*(.25+(hmc?.3:0)+(fugue?.15:0));
      const statusApplied=chanceOf('break-status:'+element,effectChance(actor,1.5,index,({Physical:'bleed',Fire:'burn',Wind:'wind',Thunder:'shock',Ice:'freeze',Quantum:'entangle',Imaginary:'imprisonment'})[element]));
      if(statusApplied&&element==='Imaginary'){d.distance+=3000*(1+breakValue(actor));d.breakSlowUntil=d.turn+1;}
      if(statusApplied&&['Physical','Fire','Wind','Thunder','Ice','Quantum'].includes(element)){d.breakStatuses??={};const previous=d.breakStatuses[element];d.breakStatus={owner:actor.id,element,appliedOrder:previous?.remaining>0?(previous.appliedOrder??++dotSerial):++dotSerial,remaining:element==='Ice'||element==='Quantum'?1:2,stacks:element==='Wind'?breakRules.windStacks(previous?.remaining>0?previous.stacks:0,isMajor(index)):1,action:actor.actionKey};d.breakStatuses[element]=d.breakStatus;if(element==='Quantum')d.distance+=2000*(1+breakValue(actor));}
      if(statusApplied&&element==='Ice')d.breakFrozen=true;
      breakDamage(actor,index,1,element,exo?'Экзопробитие':'Пробитие',maxToughness,exo?1:.9);
      if(statusApplied)debuffApplied(actor,index);
      if(hmc)energy(hmc,10);
      if(rappa){rappa.rappaCharges=Math.min(rappa.s.eidolon>=6?15:10,(rappa.rappaCharges||0)+1);d.rappaVuln=.02+Math.min(.08,Math.max(0,stat(rappa).atk-2400)*.0001);d.rappaVulnUntil=d.turn+2;}
      if(fugue?.s.eidolon>=2)energy(fugue,3);
      if(fugue){const extra=.06+(breakValue(fugue)>=2.2?.12:0);for(const a of actors)if(a!==fugue){const before=a.buffs.find(b=>b.key==='fugueBreak')?.values.breakStacks||0;buff(a,fugue.id,'fugueBreak',{breakStacks:Math.min(2,before+1),breakEffect:Math.min(2,before+1)*extra},2);}}
      if(actor.id==='8001')actor.destroyStacks=Math.min(2,(actor.destroyStacks||0)+1);if(booth?.duelUntil>booth?.turn&&index===0){booth.pocket=Math.min(3,(booth.pocket||0)+1);if(booth.s.eidolon>=2&&booth.pocketE2Turn!==booth.turn){booth.pocketE2Turn=booth.turn;gainSP(1,'refund',booth);buff(booth,booth.id,'boothE2',{breakEffect:.3},2);}booth.duelUntil=0;energy(booth,10);record(booth,'Карманное преимущество · '+booth.pocket);}
      if(mei){if(mei.s.eidolon>=4)buff(mei,mei.id,'meiE4',{breakEffect:1},3);breakDamage(mei,index,params('1303','04')[1]+(mei.s.eidolon>=6?2:0),'Ice','Талант Жуань Мэй');if(mei.meiUltUntil>mei.turn&&!d.rebloom&&!d.rebloomLock)d.rebloom={owner:mei.id};}
      if(himeko)himeko.himekoCharges=isMajor(index)?3:Math.min(3,(himeko.himekoCharges||0)+1+(actor===himeko&&himeko.s.eidolon>=4&&actor.actionKind==='skill'?1:0));
      const wolf=find('1006');if(wolf&&!wolf.defeated)silverBug(wolf,index,wolf.s.novaflare?1:.65);
      if(G?.has(actor,'111',4))energy(actor,3);
      const su=find('1206');if(su)sushangSpeed(su);
      if(actor.id==='1310'&&actor.s.novaflare&&actor.fireflyEnhanced&&(actor.combustionExtensions||0)<3){
        actor.combustionExtensions=(actor.combustionExtensions||0)+1;
        actor.combustionUntil+=1000/params(actor.id,'03')[3];
        record(actor,'Полное сгорание · продление на 10%');
      }
      if(actor.id==='1310'&&!exo)fireflyExtraTurn(actor);
    }
    function reduceToughness(actor,index,base,options={}){
      const maxToughness=dummies[index].maxToughness;
      if(!maxToughness||base<=0)return;
      const d=dummies[index],element=options.element||data.characters[actor.id].element;
      if(boss&&(d.hp<=0||boss.shield>0||d.barrier))return;
      const master=actor.id==='1224'&&find(actor.master);
      const full=d.toughness===0&&d.exo>0||hasWeakness(index,element)||options.ignoreWeakness||actor.acheronUlting||
        actor.id==='1308'&&options.ultimate||master&&hasWeakness(index,data.characters[master.id].element);
      const weaknessScale=full?1:Math.max(options.weaknessRatio||0,hasFoxPrayer(actor)?params('1225','02')[5]:0);
      if(!weaknessScale)return;
      const amount=base*weaknessScale*breakRules.efficiency(efficiency(actor)+(options.memo&&find('1413')?.s.eidolon>=4?(actor.id==='1413'?.5:.25):0)),before=d.toughness;let actual=0,overflow=amount,exoSpent=0;
      if(before>0){actual=Math.min(before,amount);d.toughness=Math.max(0,before-amount);overflow=Math.max(0,amount-before);if(d.toughness<1e-8){d.toughness=0;d.exo=find('1225')?maxToughness*.4:0;onBreak(actor,index,false,element);}}
      if(d.toughness===0&&d.exo>0&&overflow>0){exoSpent=Math.min(d.exo,overflow);d.exo=Math.max(0,d.exo-overflow);actual+=exoSpent;if(d.exo<1e-8){d.exo=0;onBreak(actor,index,true,element);}}
      const superEligible=Math.max(0,overflow-exoSpent);
      actor.breakHits??={};const info=actor.breakHits[index]??={broken:0,all:0,rate:options.superRate,packets:[]};info.broken+=superEligible;info.all+=amount;if(options.superRate!==undefined)info.rate=options.superRate;
      info.packets.push({element,broken:superEligible,unbroken:before===0?0:Math.min(before,amount),exoSpent,rate:options.superRate});
      if(actual>0){const x=find('1214');if(x&&!(actor===x&&options.followup)){if(actor===x)x.karma=(x.karma||0)+actual/10;else if(!actor.karmaTargets?.size){x.karma=(x.karma||0)+1;actor.karmaTargets??=new Set();actor.karmaTargets.add(index);}}}
      record(actor,'Стойкость · цель '+(index+1)+' · −'+actual.toFixed(2)+' → '+d.toughness.toFixed(2)+(d.exo?' / экзо '+d.exo.toFixed(2):''),0,'toughness',null,{target:index,element,baseToughness:base,scaledToughness:amount,before,after:d.toughness,removed:actual,overflow,exoSpent,superEligible});
    }
    function superBreak(actor){
      const hits=actor.breakHits||{};actor.breakHits={};if(!Object.keys(hits).length)return;
      const h=find('8005'),f=find('1225'),dahlia=find('1321'),pre=dahlia?.dahliaUntil>dahlia?.turn,partner=dahlia&&(actor===dahlia||actor.id===dahlia.partner);
      for(const [key,hitsForTarget] of Object.entries(hits))for(const packet of hitsForTarget.packets||[{element:data.characters[actor.id].element,broken:hitsForTarget.broken,unbroken:hitsForTarget.all-hitsForTarget.broken,rate:hitsForTarget.rate}]){
        const i=Number(key),eligible=packet.broken+(pre?packet.unbroken*.9:0),rates=[];
        if(h?.hmcUntil>h?.turn)rates.push(['Первопроходец',1+[.6,.5,.4,.3,.2][clamp(allTargets().length,1,5)-1]]);
        if(f)rates.push(['Фуга',1]);
        if(partner||dahlia?.s.eidolon>=1)rates.push(['Георгина',(packet.rate||0)+.6+(partner&&dahlia.s.eidolon>=1?.4:0)]);
        if(actor.id==='1310'&&actor.combustionUntil>now){const be=breakValue(actor);if(actor.s.novaflare){if(be>=1.5)rates.push(['Светлячок',be>=3?1.5:1]);}else if(be>=2)rates.push(['Светлячок',be>=3.6?.5:.35]);}
        if(actor.id==='1317'&&actor.ink>0)rates.push(['Раппа',.6]);
        for(const [source,rate] of rates)if(eligible>0)creditBreak(actor,i,breakBase*eligible/10*rate*breakMultiplier(actor,i,false,packet.element,1),'Суперпробитие · '+source,'superbreak');
      }
    }
    function enemyTurn(index){
      const maxToughness=dummies[index].maxToughness;
      dummies[index].memoryExposed=false;
      const d=dummies[index],frozen=Boolean(d.breakFrozen||d.freeze),breakTurnStatuses=Object.values(d.breakStatuses||{});
      for(const enemy of dummies)enemy.hysiCount=0;
      d.distance=10000;
      // All start-of-turn damage uses the same pre-recovery toughness state.
      if(maxToughness)breakTick(index,1,true,'non-dot',true);
      if(boss&&d.hp<=0)return;
      const jiao=find('1218');
      if(jiao&&jiao.jiaoZoneUntil>jiao.turn&&(jiao.jiaoTriggers||0)<6){
        jiao.jiaoTriggers=(jiao.jiaoTriggers||0)+1;ash(jiao,[index],params('1218','03')[1]);
        record(jiao,'Зона Цзяоцю · активация '+jiao.jiaoTriggers);
      }
      swanEpiphanyEnergy(d);
      naturalDots(index);
      if(boss&&d.hp<=0)return;
      let stalled=false;
      if(maxToughness&&d.toughness===0){
        if(d.breakFrozen){d.breakFrozen=false;d.distance=5000;record(null,'Заморозка пробития · восстановление отложено');}
        else if(d.rebloom){
          const mei=find(d.rebloom.owner);d.rebloom=null;d.rebloomLock=true;stalled=true;
          d.distance=10000*(.1+.2*breakValue(mei));
          breakDamage(mei,index,.5,'Ice','Цветение Жуань Мэй');
          record(mei,'Цветение · восстановление стойкости отложено');
        }else{
          d.toughness=maxToughness;d.exo=0;d.rebloomLock=false;
          record(null,'Стойкость восстановлена · цель '+(index+1));
        }
      }
      if(d.freeze){
        const freezer=find(d.freeze.owner);
        if(freezer?.id==='1104'&&freezer.s.eidolon>=2)d.gepardSlowUntil=d.turn+2;
        hit(freezer,d.freeze.coefficient,[index],'Заморозка · урон',{kind:'additional',fixedCritical:1,baseDamage:d.freeze.hp?stat(freezer).hp*d.freeze.coefficient:undefined});
        d.freeze=null;d.distance=5000;record(null,'Разморозка · продвижение 50%');
      }
      d.turn++;d.sublimation=false;
      for(const key of dotKeys)if(d[key]?.expires<=d.turn)d[key]=null;
      for(const status of breakTurnStatuses)if(d.breakStatuses?.[status.element]===status)status.remaining--;
      for(const [element,status]of Object.entries(d.breakStatuses||{}))if(status.remaining<=0){delete d.breakStatuses[element];if(d.breakStatus===status)d.breakStatus=null;}
      record(null,boss?'Ход · '+d.name:'Ход болванки '+(index+1),0,'enemy-turn',null,{target:index,recovered:!maxToughness||d.toughness>0,frozen,stalled});
      if(!frozen&&!stalled&&(!maxToughness||d.toughness>0)&&!form.active){
        if(waves&&d.hp>0)waveTurn(index);
        else if(boss&&d.hp>0)bossTurn(index);
        else if(!boss&&scenario.enemyAttacks==='training'){
          if(scenario.incomingPower>0)enemyActionSequence(index,[{name:'Тренировочная атака '+(index+1),power:scenario.incomingPower,area:scenario.incomingArea}]);
          else trainingAttack(index);
        }
        if(boss||scenario.enemyAttacks==='training'&&scenario.incomingPower>0)settleHP();
      }
      d.buffs=(d.buffs||[]).filter(b=>b.expires>d.turn);
    }
    function breakTick(index,multiplier=1,consume=true,onlyElement=null,deferExpiry=false){const d=dummies[index];for(const b of Object.values(d.breakStatuses||{})){if(boss&&d.hp<=0)break;if(onlyElement==='non-dot'?['Physical','Fire','Wind','Thunder'].includes(b.element):onlyElement&&b.element!==onlyElement)continue;if(!consume&&!['Physical','Fire','Wind','Thunder'].includes(b.element))continue;const a=find(b.owner);let base=0;
      const maxToughness=d.maxToughness;
      if(b.element==='Physical')base=breakRules.bleedBase(d.maxHP??Infinity,maxToughness,isMajor(index));
      if(b.element==='Fire')base=breakBase;if(b.element==='Thunder')base=2*breakBase;if(b.element==='Wind')base=breakBase*b.stacks;
      if(b.element==='Ice')base=breakBase;if(b.element==='Quantum')base=.6*breakBase*(.5+maxToughness/40)*b.stacks;
      const dot=['Physical','Fire','Wind','Thunder'].includes(b.element);if(!a||b.remaining<=0)continue;creditBreak(a,index,base*breakMultiplier(a,index,dot,b.element)*multiplier,(consume?'Эффект пробития':'Подрыв пробития')+' · '+b.element,dot?'break-dot':'break');if(dot){if(b.element==='Fire')firekiss(index);hysiExtra(index);arcanaAdd(index);}if(consume&&!deferExpiry&&--b.remaining<=0){delete d.breakStatuses[b.element];if(d.breakStatus===b)d.breakStatus=null;}}
    }
    function dahliaBless(duration=3){const a=find('1321');if(!a)return;const be=.5+.24*breakValue(a);for(const ally of actors)if(ally!==a)buff(ally,a.id,'dahliaBE',{breakEffect:be},duration);record(a,'Георгина · командный эффект пробития');}
    function yukongAction(actor,key=actor.actionKey){const y=find('1207');if(y?.bow>0&&actor.yukongCredit!==key){actor.yukongCredit=key;energy(y,2);}}
    function gainSP(n=1,source='recovery',provider=activeActor){
      if(copying&&copying===provider||n===0)return 0;
      if(!Number.isInteger(n)||n<0)throw Error('Некорректное восстановление SP.');
      const result=resourceRules.credit(sp,n,maxSP,1);
      sp=result.after;
      if(scenario.audit)record(provider,'Восстановление SP',0,'sp-gain',null,{...result,source,provider:provider?.id??null});
      // Rin and Archer read UnclampedDelta. Actual SP and the reserve stay separate.
      rinSP(n,provider);
      const a=find('1015');
      if(present(a)&&sp>=4){a.archerCritUntil=a.turn+1;record(a,'Страж · крит. урон +120%');}
      return result.overflow;
    }
    function resonance(actor,n){actor.resonance=Math.min(99,(actor.resonance||0)+n);actor.resonanceEarned=(actor.resonanceEarned||0)+n;actor.resource=actor.resonance;}
    function drawTile(actor,n=1){actor.tiles??=[];for(let k=0;k<n;k++){actor.tiles.push(pick('qingque-tile',3));if(actor.tiles.length>4){const counts=[0,0,0];for(const t of actor.tiles)counts[t]++;const least=Math.min(...actor.tiles.map(t=>counts[t]));actor.tiles.splice(actor.tiles.findIndex(t=>counts[t]===least),1);}}actor.kong=actor.tiles.length===4&&actor.tiles.every(t=>t===actor.tiles[0]);}
    function coup(actor,cast,ownHooks=false,variant=actor.id==='1401'&&actor.inspiration>0?'09':'02'){
      const c=find('1412');
      if(!present(actor)||!present(c)||c.merit!==actor.id||!(c.cCharge>=6)||copying||!copyRules.effects.includes(skill(actor.id,variant)?.effect))return false;
      const keys=copyRules.borrowed[actor.id]||[];
      const snapshot=keys.map(k=>[k,Object.hasOwn(actor,k),actor[k]]);
      const interpret=actor.id==='1401'?dummies.map(d=>d.interpret):null;
      const old=actor.actionKind,spent=actor.actionSPSpent,turnCost=turnSPSpent;
      c.coupActive=true;copying=actor;actor.peerageOriginal=true;
      try{
        beginAction(actor);actor.actionKind='skill';
        record(c,'Внезапная атака → '+data.characters[actor.id].name,0,'skill-copy',null,{recipient:actor.id,skillId:kitId(actor.id)+variant});
        cast();
        if(G&&!ownHooks&&!['1205','1405'].includes(actor.id))finishSkill(actor);
      }finally{
        for(const [k,had,value] of snapshot){if(had)actor[k]=value;else delete actor[k];}
        if(interpret)dummies.forEach((d,i)=>{d.interpret=interpret[i];});
        copying=null;c.coupActive=false;actor.actionKind=old;
      }
      c.cCharge-=6;if(c.ode==='cerydra')c.cCharge++;c.resource=c.cCharge;
      beginAction(actor);actor.actionSPSpent=spent;turnSPSpent=turnCost;
      return true;
    }
    // These handlers paid for the original and opened its gear window already.
    function mirroredSkill(a,cast,variant){
      if(coup(a,cast,false,variant))G?.beforeSkill(a);
      cast();
    }
    function cCharge(actor,n){if(actor.coupActive)return;const before=actor.cCharge||0;actor.cCharge=Math.min(8,before+n);actor.resource=actor.cCharge;if(before<6&&actor.cCharge>=6){const ally=find(actor.merit);if(ally)cleanseControl(ally,actor);}}
    function cerydraAction(actor,kind=actor.actionKind){const c=find('1412');if(present(c)&&c.merit===actor.id&&['basic','skill'].includes(kind)&&actor.cerydraCredit!==actor.actionKey){actor.cerydraCredit=actor.actionKey;cCharge(c,1);energy(c,5);}}
    function memoSpeed(m){
      const id=m.owner.id;
      if(['1409','1415'].includes(id)||id==='1512'&&!m.owner.fever)return 0;
      const base=m.baseSpeed;
      let speed=base;
      if(id==='1512'&&m.owner.s.eidolon>=4)speed*=1.2+m.owner.mood*.005;
      if(id==='1402')speed+=servantParams('1140203')[0]*m.stacks;
      if(id!=='1512')for(const b of m.owner.buffs)if(['astaUlt','ruanSpeed','phainonEnd'].includes(b.key)&&b.expires>m.owner.turn)
        speed+=(b.values.speed||0)+base*(b.values.speedPct||0);
      for(const b of m.unit.buffs)if(b.expires>=m.unit.turn)speed+=(b.values.speed||0)+base*(b.values.speedPct||0);
      if(actors.some(owner=>!owner.defeated&&owner.memoryActive&&G?.has(owner,'323')))speed+=base*.08;
      return Math.max(1,speed);
    }
    function memoStat(m){const r=stat(m.owner,false,true),h=find('1409'),mem=find('8007');if(mem?.s.eidolon>=1&&m.owner.buffs.some(b=>b.key==='memSupport'&&b.expires>=m.owner.turn))r.crit+=.1;r.hp=m.baseHP+(m.owner.id!=='1407'&&h?.rainUntil>h?.turn?m.baseHP*(h.s.eidolon>=1?.8:.3)+600:0);r.speed=memoSpeed(m);if(m.owner.id==='1415')r.hp=m.baseHP*(1+servantParams('1141503')[0]);
      if(G?.has(m.owner,'319')&&stat(m.owner).hp>=5000)r.critDamage+=.28;
      if(G?.has(m.owner,'127',4)&&m.owner.eq.saver)r.hp+=m.baseHP*.24;for(const b of m.unit.buffs)if(b.expires>=m.unit.turn){r.hp+=m.baseHP*(b.values.hp||0)+(b.values.flatHP||0);
        r.atk+=m.owner.s.baseAtk*(b.values.atk||0)+(b.values.flatAtk||0);
        r.def+=m.owner.s.baseDef*(b.values.def||0);
        for(const k of ['crit','critDamage','damage','resPen'])r[k]+=b.values[k]||0;
      }
      if(m.owner.id==='1409'){r.damage+=(m.icaStacks||0)*.8;if(stat(m.owner).speed>200)r.hp+=m.baseHP*.2;}return r;}
    function activeMemory(m){return m.active&&present(m.owner)&&!form.active;}
    function livingAllies(){
      return [...actors.filter(a=>present(a)&&(!form.active||a.id==='1408')),
        ...memories.filter(m=>activeMemory(m)&&companionRules.memories[m.owner.id].body).map(m=>m.unit)];
    }
    function expireMemoryRelics(m){
      // Every ordinary recipient-clock buff expires here, not only the three
      // relic keys. Extra actions do not advance this clock; Ica's explicit
      // after-ability tick remains a separate call site.
      m.unit.buffs=m.unit.buffs.filter(buff=>buff.expires>m.unit.turn);
    }
    function memoHot(m){const hot=m.unit.lynxHot;if(!hot)return;const a=find(hot.owner);if(hot.expires>=m.unit.turn)heal(m.unit,stat(a).hp*.036+96,a);if(hot.expires<=m.unit.turn)m.unit.lynxHot=null;}
    function spawnMemory(id){const m=memo(id),a=m.owner;if(m.active)return m;m.active=true;a.memoryActive=true;m.unit.turn=0;m.unit.buffs=[];m.relicAttack=null;m.turn=0;m.distance=id==='1409'?Infinity:0;
      const base=a.s.hp+a.s.baseHP*(a.eq?.p.HPAddedRatio||0);
      const speed=id==='1512'?stat(a).speed:a.s.speed+a.s.baseSpeed*(a.eq?.p.SpeedAddedRatio||0);
      Object.assign(m,companionRules.base(id,params(id,companionRules.memories[id].source),base,speed));
      m.unit.currentHP=memoStat(m).hp;
      if(id==='1407'){m.breath=0;for(const ally of actors)buff(ally,id,'netherRoar',{damage:.1},3);}
      if(id==='1409'){m.tally??=0;energy(a,m.everSummoned?15:45);m.everSummoned=true;}
      if(id==='1512'){energy(a,20);a.birds=Math.min(3,(a.birds||0)+1);}
      if(id==='8007'){m.charge=.5+(m.everSummoned?0:.4);m.everSummoned=true;}
      record(a,'Призыв · '+m.name);return m;
    }
    function startMemoryAttack(spirit){
      const actor=spirit.owner;
      if(!spirit.active||!G?.has(actor,'123',4)||spirit.relicAttack===actor.actionKey)return;
      spirit.relicAttack=actor.actionKey;
      G.memoryAttack(actor);
      buff(spirit.unit,'123','memoryCrit',{critDamage:.3},2);
    }
    function beginJointAttack(spirit){
      spirit.owner.jointKey=spirit.owner.actionKey;
      startMemoryAttack(spirit);
    }
    function beginJointMemoryHalf(spirit){
      const jointKey=spirit.owner.jointKey;
      const started=spirit.relicAttack===spirit.owner.actionKey;
      beginAction(spirit.owner);
      spirit.owner.jointKey=jointKey;
      spirit.owner.cerydraCredit=spirit.owner.actionKey;
      if(started)spirit.relicAttack=spirit.owner.actionKey;
    }
    function memoHit(m,coefficient,targets,label,options={}){return hit(m.owner,coefficient,targets,m.name+' · '+label,{...options,kind:'memo',memo:m});}
    function castGain(amount){const a=find('1407'),m=memo('1407');if(!a||form.active)return;if(m.active)m.unit.currentHP=Math.min(34000,m.unit.currentHP+amount);else a.resource=Math.min(a.ode==='castorice'?102000:34000,a.resource+amount);}
    function recordHealing(target,healer,value){finalHealing(target,healer);
      const c=find('1407');if(c&&!form.active&&target!==memo('1407').unit){c.healCaps??=new Map();const key=target._memo?'m'+target.id:target.id,before=c.healCaps.get(key)||0,converted=Math.min(Math.max(0,4080-before),value);c.healCaps.set(key,before+converted);castGain(converted);}
      if(healer.id==='1409'){const m=memo('1409');if(m?.active){m.tally+=value*(find('1409')?.odeSky>0?1.72:1);m.icaStacks=Math.min(3,(m.icaStacks||0)+1);m.icaBuffUntil=m.unit.turn+2;}}
    }
    function phainonSpeed(a){
      const ratio=a.s.eidolon>=1?Math.min(.84,.66+.015*(a.phainonE1Kills||0)):.6;
      return a.s.baseSpeed*ratio;
    }
    function phainonGain(n){const a=find('1408');if(a&&!form.active)a.resource=Math.min(a.s.eidolon>=6?Infinity:15,a.resource+n);}
    function phainonTarget(target,source,healing=false){if(target.id!=='1408'||target._memo||form.active||target===source)return;target.targeted??=new Set();const key=actionSerial+':'+source.id;if(!target.targeted.has(key)){target.targeted.add(key);phainonGain(1);buff(target,'1408','phainonAlly',{critDamage:.3},3);}if(healing&&target.healBoostTurn!==target.turn){target.healBoostTurn=target.turn;buff(target,'1408','phainonHealing',{damage:.45},4);}}
    function settleMemories(){if(form.active)return;const m=memo('1409');if(m?.active&&!m.acting&&(m.hurt?.size||0)){m.acting=true;const hurt=[...m.hurt];m.hurt.clear();const a=m.owner,p=servantParams('1140903');for(const target of hurt){if(!m.active)break;if(target._memo&&!target._memo.active)continue;m.unit.currentHP=Math.max(0,m.unit.currentHP-memoStat(m).hp*.04);heal(target,stat(a).hp*p[1]+p[2],m.unit);if(a.rainUntil>a.turn)for(const ally of livingAllies())if(ally!==m.unit)heal(ally,stat(a).hp*p[3]+p[4],m.unit);if(m.unit.currentHP<=0){m.active=false;a.memoryActive=false;a.distance=Math.max(0,a.distance-3000);record(a,'Ика · исчезновение, продвижение 30%');}}m.acting=false;}}
    function icaTurn(){const m=memo('1409');if(!m?.active||m.acting||form.active)return;const a=m.owner;m.acting=true;beginAction(a);m.unit.turn++;m.turn++;memoHot(m);const amount=(m.tally||0)*servantParams('1140901')[0];memoHit(m,0,allTargets(),'Тучи прочь!',{baseDamage:amount,toughness:10});m.tally*=a.s.eidolon>=6?.88:.5;energy(a,5);afterAttack(a,false,'memo');if(m.icaBuffUntil<=m.unit.turn)m.icaStacks=0;expireMemoryRelics(m);m.acting=false;}
    function endNetherwing(){const m=memo('1407');if(!m?.active)return;const a=m.owner;const p=servantParams('1140706');for(let n=0;n<6+(a.s.eidolon>=6?3:0);n++)hit(a,0,[randomTarget()],'Крылья Смерти · завершение',{kind:'memo',memo:m,baseDamage:stat(a).hp*(p[0]+(m.odeEndBonus||0)),toughness:5,bonus:(m.turnBreaths||0)*.3});m.active=false;a.memoryActive=false;for(const ally of livingAllies())heal(ally,stat(a).hp*p[2]+p[3],a);record(a,'Крылья Смерти · исчезновение');}
    function memoryTurn(m){if(!activeMemory(m))return;const a=m.owner;beginAction(a);m.acting=true;m.turn++;m.unit.turn++;memoHot(m);huohuoHeal(m.unit);m.distance=10000;
      if(a.id==='1402'){const p=servantParams('1140201');memoHit(m,p[0],[0],'Колючая ловушка',{toughness:10});if(dummies.length>1)memoHit(m,p[1],allTargets().slice(1,3),'соседние цели',{toughness:5});energy(a,10);if(dummies[0].stitch)m.stacks=Math.min(a.s.eidolon>=4?7:6,m.stacks+1);afterAttack(a,false,'memo');}
      if(a.id==='1407'){m.turnBreaths=0;const p=servantParams('1140702');for(let n=0;n<4&&m.active;n++){m.turnBreaths++;const cost=m.burningWill>0?0:8500;if(m.burningWill>0)m.burningWill--;const finish=m.unit.currentHP<=cost+1e-8;m.unit.currentHP=Math.max(1,m.unit.currentHP-cost);const c=[p[1],p[2],p[3]][Math.min(2,m.breath++)];memoHit(m,0,allTargets(),'дыхание '+m.breath,{baseDamage:stat(a).hp*c,toughness:10,bonus:Math.min(6,m.turnBreaths)*.3});if(finish)endNetherwing();}if(m.active&&m.turn>=3)endNetherwing();afterAttack(a,false,'memo');}
      sixthMemoryTurn(m);finalMemoryTurn(m);expireMemoryRelics(m);m.acting=false;if(a.id==='1413'&&m.active&&a.resource>=16)m.distance=0;settleMemories();
    }
    // Final roster batch. Queued reactions prevent energy/SP feedback from
    // recursively interrupting a damage packet or consuming the wrong action.
    const heirs=new Set(['1402','1403','1404','1405','1406','1407','1408','1409','1410','1412','1413','1414','1415']);
    const companions=new Set(['1001','1002','1003','1004','1224','1213','1413','1414','1313','8001','8003','8005','8007','8009']);
    function finalStats(a,s,forMemo){
      const c=find('1415'),n=find('1510'),av=find('1513');
      if(c){s.damage+=.2+(c.s.speed>=180?.2:0);if(a.id==='1415'){if(c.ripple)s.crit+=.5;if(memo(c.id)?.active)s.hp+=a.s.baseHP*servantParams('1141503')[0];s.resPen+=Math.min(60,Math.max(0,c.s.speed-180))*.02;}}
      if(a.id==='1505'){s.crit+=.3;if(a.s.eidolon>=1)s.resPen+=.2;if(a.s.eidolon>=2)s.critDamage+=.36;}
      if(a.id==='1506'){
        const talent=params(a.id,'04'),points=a.resource||0;
        const toCrit=Math.min(points,Math.max(0,1-s.crit)/talent[3]);
        s.crit+=toCrit*talent[3];
        s.critDamage+=(points-toCrit)*talent[5]+(ascent(a.id)?.[2]||0);
      }
      if(a.id==='1513')s.critDamage+=.48;
      if(n){if(n.navUntil>n.turn)s.damage+=.2;if(n.protocol==='decimation')s.critDamage+=1;if(a===n){s.resPen+=.2;s.critDamage+=.8;if(n.protocol==='verdict')s.damage+=1;}}
      if(find('1512')?.s.eidolon>=2)s.resPen+=.18;
      if(a.id==='1513'&&a.s.eidolon>=1)s.resPen+=.24;
      if(a.id==='1512'){s.crit+=.5;if(a.fever){const [base,bonus]=servantParams('1151203');s.damage+=base+(a.mood||0)*bonus;}}
      if(a.ode==='cipher')s.damage+=.36;
      if(a.ode==='hysilens')s.damage+=1.2;
      if(a.ode==='aglaea'&&a.supremeUntil>now)s.damage+=.72;
      if(a.ode==='trailblazer'){const demi=memo('1415');if(demi?.active){s.atk+=demi.baseHP*(1+servantParams('1141503')[0])*.16;s.crit+=(find('1415').s.crit+(find('1415').ripple?.5:0))*.72;}}
      if(find('1412')?.ode==='cerydra'&&find('1412').merit===a.id)s.critDamage+=.3;
      const dh=find('1414');if(dh?.odeEarth>0&&dh.odeEarthUntil>dh.turn&&dh.bondmate===a.id)s.damage+=.24;
      if(a.id==='1408'&&a.ode==='phainon'&&form.active){s.crit+=.16;s.critDamage+=a.odeFlameCD||0;}
    }
    function finalVulnerability(){const r=find('1512'),e=find('1505');return (r?.birds>0&&activeMemory(memo('1512'))?servantParams('1151203')[1+r.birds]:0)+(e?.foxVulnUntil>e?.turn?.12:0);}
    function finalElation(a,s){let v=0;if(a.id==='1505')v+=s.critDamage*.2;if(a.id==='1506'&&s.speed>=160)v+=.5+Math.floor(Math.min(100,s.speed-160))*.02;if(a.id==='1513'&&s.speed>=140)v+=.3+Math.floor(Math.min(200,s.speed-140))*.01;const av=find('1513');if(present(av)&&elationActors.length>1)v+=.2+(a===av?.8:0);return v;}
    function queueFinal(kind,a,extra={}){
      const builtins=['seeleSkill','acheronEX','imbibitorEX','fox','wave','box','demi','nova','godslayer'];
      if(!a||typeof a.id!=='string')throw Error('У реакции нет исполнителя: '+kind);
      if(extra.execute!==undefined&&typeof extra.execute!=='function')throw Error('Некорректный обработчик реакции: '+kind);
      if(!builtins.includes(kind)&&typeof extra.execute!=='function')throw Error('Нет обработчика реакции: '+kind);
      const actionType=['demi','godslayer'].includes(kind)?'extra-turn':'followup-action';
      // User-authorized standard automatic-action priority for interactions
      // whose exact game ordering could not be established. This is not a
      // conversion of Skill/Elation/additional damage into FUA damage.
      const orderingBasis=['seeleSkill','wave','nova','box'].includes(kind)?'standard-model-policy':'modeled-action-type';
      finalQueue.push({kind,a,actionType,orderingBasis,order:++reactionOrder,triggerAction:activeActor?.actionKey??null,...extra});
    }
    // Counters are actions caused by the completed enemy attack. Keep their
    // executor and attacking enemy identity until the common reaction window.
    // Equal-priority counters retain enqueue order as an explicit model policy.
    function queueCounter(kind,actor,index,execute){
      const enemy=dummies[index];
      queueFinal(kind,actor,{execute,orderingBasis:'standard-model-policy',triggerEnemy:index,
        available:()=>dummies[index]===enemy&&(!boss||enemy.hp>0)});
    }
    function queuedFollowup(kind,execute,ready){
      return function(actor){
        if(!actor||!ready(actor)||finalQueue.some(e=>e.kind===kind&&e.a===actor))return;
        queueFinal(kind,actor,{execute:()=>execute(actor),available:()=>ready(actor),
          unavailableReason:'not-ready',orderingBasis:'standard-model-policy'});
      };
    }
    function queueTriggered(kind,actor,execute,options={}){
      if(!actor)return;
      if(options.unique&&finalQueue.some(e=>e.kind===kind&&e.a===actor))return;
      queueFinal(kind,actor,{execute,orderingBasis:'standard-model-policy',...options});
    }
    function triggeredAction(kind,execute,available=()=>true){
      return function(actor,...args){
        if(!actor||!available(actor,...args))return;
        queueTriggered(kind,actor,()=>execute(actor,...args),{available:()=>available(actor,...args),unavailableReason:'not-ready'});
      };
    }
    let settlingFinal=false,extraActionDepth=0;
    function settleFinal(){
      if(!entryReady||settlingFinal||form.active||enemyActionDepth)return;
      settlingFinal=true;let guard=0;
      try{
        while(finalQueue.length){
          const pending=find('1102')?.seeleExtraPending;
          const followup=finalQueue.findIndex(e=>e.actionType==='followup-action');
          const olderExtra=extraTurns.length&&extraTurns[0].order<finalQueue[0].order;
          const index=followup>=0?followup:pending||extraActionDepth||olderExtra?-1:0;
          if(index<0)break;
          if(guard++>=500)timeline.limit('reactions',500);
          const [e]=finalQueue.splice(index,1);
          const executor=e.executor||(e.kind==='demi'?memo(e.a.id)?.unit:e.a);
          const unavailable=e.a.defeated?'defeated':!executor?'missing-executor':
            !e.ignoreControl&&['followup-action','extra-turn'].includes(e.actionType)&&controlled(executor)?'controlled':
            e.available&&!e.available()?(e.unavailableReason||'trigger-target-unavailable'):null;
          if(unavailable){
            if(scenario.audit)record(e.a,'Реакция недоступна',0,'reaction-skipped',null,{reaction:e.kind,actionType:e.actionType,reason:unavailable,triggerEnemy:e.triggerEnemy});
            continue;
          }
          if(scenario.audit)record(e.a,'Начало отложенной реакции',0,'reaction-start',null,{reaction:e.kind,actionType:e.actionType,orderingBasis:e.orderingBasis,triggerAction:e.triggerAction,triggerEnemy:e.triggerEnemy});
          withActionContext(()=>{
            const extra=e.actionType==='extra-turn',previous=executor.extraTurnActive;
            if(extra){extraActionDepth++;executor.extraTurnActive=true;}
            try{
            if(e.execute){e.execute();return;}
            if(e.kind==='seeleSkill')seeleAutomaticSkill(e.a,e.index);
            if(e.kind==='acheronEX')acheronEX(e.a);
            if(e.kind==='imbibitorEX')imbibitorEX(e.a);
            if(e.kind==='fox')foxAttack(e.a);
            if(e.kind==='wave')waveAttack(e.a,params(e.a.id,'04')[4],false);
            if(e.kind==='box'){beginAction(e.a);e.a.actionKind='additional';wolfBox(e.a,e.forced);}
            if(e.kind==='demi')demiTurn(e.a,e.attack);
            if(e.kind==='nova')novaAssist(e.a,e.a,true);
            if(e.kind==='godslayer'){
              const a=e.a,before=a.mydeiCharge;a.mydeiActing=true;beginAction(a);
              buff(a,a.id,'odeGodslayer',{critDamage:2},1);batchSkill(a,true);
              a.mydeiCharge=before;a.mydeiActing=false;a.buffs=a.buffs.filter(b=>b.key!=='odeGodslayer');
            }
            }finally{if(extra){extraActionDepth--;executor.extraTurnActive=previous;}}
          });
        }
      }finally{settlingFinal=false;}
    }
    function evanEnergy(a,value,fromBanger=false){if(value<=0||copying===a)return;a.foxEnergy=(a.foxEnergy||0)+Math.min(240,value);if(!fromBanger)addBanger(a,Math.min(100,value),true);while(a.foxEnergy>=240){a.foxEnergy-=240;queueFinal('fox',a);}}
    function evanElation(a,points){const p=elationParams(a);elationHit(a,p[1],allTargets(),'Эванесса · Мрачный разрыв',points,{toughness:10,ahaSkill:true});addBanger(a,p[0]+(a.s.eidolon>=1?10:0));}
    function foxAttack(a){beginAction(a);a.actionKind='followup';a.followups++;a.foxVulnUntil=a.turn+3;debuffApplied(a);hit(a,params(a.id,'04')[0],allTargets(),'Учитель Лиса · бонус-атака',{followup:true,toughness:10});if(banger(a)>0)elationHit(a,params(a.id,'04')[1],allTargets(),'Учитель Лиса · Радость',banger(a),{kind:'additional'});energy(a,10);if(a.s.eidolon>=1)evanElation(a,banger(a));afterAttack(a,false,'followup');}
    function wolfGain(a,n){
      const limit=ascent(a.id)?.[0]??300;
      a.resource=Math.min(limit,(a.resource||0)+n);
      if(!a.godmode||a.s.eidolon<2)return;
      const count=Math.floor(a.resource/120);
      for(let i=a.wolfExtraCount||0;i<count;i++){
        a.godBasics--;
        queueExtraTurn(a,a.id);
        record(a,'Волк 999 E2 · дополнительный ход');
      }
      a.wolfExtraCount=Math.max(count,a.wolfExtraCount||0);
    }
    function wolfSpend(){const a=find('1506');if(a?.godmode&&banger(a)>0&&chanceOf('wolf-box',(a.boxChance??1))){a.boxChance=(a.boxChance??1)*.2;queueFinal('box',a);}}
    function wolfBox(a,forced=false){if(!a.godmode||(!forced&&banger(a)<=0))return;const amount=elationHit(a,params(a.id,'03')[2]/dummies.length,allTargets(),'Волк 999 · коробочка',banger(a),{kind:'additional'}),choice=scenario.wolfBoxGift||'cycle';a.boxCounter=(a.boxCounter||0)+1;const gift=choice==='cycle'?['sword','sp','punchline'][(a.boxCounter-1)%3]:choice;
      if(gift==='sword')trueHit(a,amount*.2,[0],'Коробочка · меч');if(gift==='sp')gainSP(2,'gift',a);if(gift==='punchline')punch(3);record(a,'Коробочка · '+({sword:'Меч',sp:'Возврат SP',punchline:'Юмор'}[gift]));}
    function waveFervor(a,n){const before=a.fervor||0;a.fervor=Math.min(a.s.eidolon>=2?50:30,before+n);a.resource=a.fervor;if(a.s.eidolon>=1){for(let i=Math.floor(before/10);i<Math.floor(a.fervor/10);i++)queueFinal('wave',a);if(a.fervor>=10)a.wavePrimed=true;}else if(a.fervor>=10&&!a.wavePrimed){a.wavePrimed=true;queueFinal('wave',a);}}
    function waveAttack(a,points,instant){
      if(!present(a)||!allTargets().length)return;
      a.waveSkills=(a.waveSkills||0)+1;
      const enhanced=Boolean(instant&&a.wavePrimed||a.s.eidolon>=6&&a.waveSkills>2);
      const count=enhanced?a.fervor||0:0,solo=waveSolo();
      const previous=a.waveActing;a.waveActing=true;
      useElationRelics(a);
      beginAction(a);
      if(scenario.audit)record(a,'Прибой · расчёт навыка Радости',0,'wave-skill',null,
        {punchlineUsed:points,instant,enhanced,fervorHits:count});
      if(solo){a.followups++;if(G)G.followupStart(a,actors);}
      const p=params(a.id,enhanced?'21':'20');
      const opt={kind:solo?'followup':'elation',followup:solo,group:solo,toughness:0,ahaSkill:true};
      const packets=enhanced?5:2,label=enhanced?'Прибой · Ставлю всё!':'Прибой · Поднимем бокалы!';
      energy(a,5);
      const targets=allTargets();
      for(let i=0;i<packets;i++)elationHit(a,p[0]/packets,targets,label,points,{...opt,toughness:(enhanced?20:10)/packets});
      for(let n=0;n<p[enhanced?2:1]&&allTargets().length;n++)
        elationHit(a,p[enhanced?3:2],[randomTarget()],'Прибой · отскок',points,{...opt,toughness:enhanced?5:10/3});
      if(enhanced&&instant){a.fervor=0;a.resource=0;a.wavePrimed=false;}
      for(let n=0;n<count&&allTargets().length;n++)
        elationHit(a,p[1],[randomTarget()],'Прибой · расход Пыла',points,opt);
      if(solo&&G)G.followupEnd(a);
      afterAttack(a,false,solo?'followup':'elation');
      a.waveActing=previous;
      if(a.s.eidolon>=2)waveFervor(a,4);
    }
    function finalElationSkill(a,points){
      if(a.id==='1505')evanElation(a,points);
      if(a.id==='1506'){if(a.godmode){const p=params(a.id,'21');for(let n=0;n<p[1]&&allTargets().length;n++)elationHit(a,p[0],[randomTarget()],'Волк 999 · Демонстрация урона',points+(a.s.eidolon>=4?aha.punchline*5:0),{toughness:10/6,ahaSkill:true});a.boxChance=1;}else{wolfGain(a,15);record(a,'Волк 999 · Ход от профи');}if(points>=20)wolfGain(a,20);if(points>=40)wolfGain(a,20);return a.godmode?'attack':'noAttack';}
      if(a.id==='1513'){waveAttack(a,points,true);return 'noAttack';}
    }
    function expireBangers(a){const e=find('1505');const gone=(a.bangers||[]).filter(b=>b.expires<=a.turn).reduce((n,b)=>n+b.value,0);if(present(e)&&e!==a&&gone>0)addBanger(e,gone*(e.s.eidolon>=2?1:.5));a.bangers=(a.bangers||[]).filter(b=>b.expires>a.turn);}
    function cyreneGain(n,source=null){const c=find('1415');if(!c)return;c.resource=Math.min((c.ripple?12:24)+27,c.resource+n);if(source&&source.id!=='1415'){c.demiSources??=new Set();c.demiSources.add(source.id);}}
    function futureReset(){const c=find('1415');if(!c)return;for(const a of actors)if(a!==c)a.future=true;for(const m of memories)if(m.active)m.future=true;}
    function futureAction(a,kind){const c=find('1415');if(!c||a===c)return;const unit=kind==='memo'?memo(a.id):a;if(unit?.future&&unit.futureActionKey!==a.actionKey){unit.futureActionKey=a.actionKey;if(kind!=='memo')unit.future=false;cyreneGain(1,kind==='memo'?{id:'memo:'+a.id}:a);}}
    function demiHistory(c){const m=memo(c.id);if(!m?.active)return;m.history=(m.history||0)+1;if(m.history>=3){m.history-=3;queueFinal('demi',c,{attack:true});}}
    function demiTurn(c,attack=false){const m=memo('1415');if(!m?.active)return;beginAction(c);m.turn++;m.extraTurns=(m.extraTurns||0)+1;let usedAttack=false;const target=focusFor(c),eligible=[target,...actors.filter(a=>a!==target&&a!==c)].find(a=>!a.ode&&(heirs.has(a.id)||a.id==='8007'));
      if(!attack&&eligible){applyOde(c,eligible);record(c,'Демиург · ода → '+data.characters[eligible.id].name);}else if(!attack&&!heirs.has(target.id)&&target.id!=='8007'){buff(target,c.id,'cyreneOde',{damage:.4},2);const tm=memo(target.id);if(tm?.active)buff(tm.unit,c.id,'cyreneOde',{damage:.4},2);record(c,'Демиург · поэзия → '+data.characters[target.id].name);}else{usedAttack=true;memoHit(m,0,allTargets(),'Танец цветов и стрел',{baseDamage:memoStat(m).hp*servantParams('1141501')[0],toughness:0});const n=(c.demiSources?.size||0)+(c.s.eidolon>=1?12:0),multiplier=servantParams('1141501')[0]+(c.s.eidolon>=4?.06*Math.min(24,c.demiDances||0):0);for(let i=0;i<n;i++)memoHit(m,0,[randomTarget()],'Стрела воспоминания',{baseDamage:memoStat(m).hp*multiplier,toughness:0});c.demiDances=(c.demiDances||0)+1;if(c.s.eidolon>=1)cyreneGain(6);if(c.s.eidolon>=6){if(c.demiDances===1)c.demiE6Defense=true;else for(const ally of actors)ally.distance=Math.max(0,ally.distance-2400);}afterAttack(c,false,'memo');}
      if(!usedAttack){const e=find('1413');if(e){everGain(1);energy(e,5);}}const hy=find('1409');if(hy)hy.odeSky=2;const dh=find('1414');if(dh){dh.odeEarth=3;dh.odeEarthUntil=dh.turn+2;}
    }
    function applyOde(c,a){const id=a.id;a.ode=({'8007':'trailblazer','1402':'aglaea','1403':'tribbie','1404':'mydei','1405':'anaxa','1406':'cipher','1407':'castorice','1408':'phainon','1409':'hyacine','1410':'hysilens','1412':'cerydra','1413':'evernight','1414':'dhpt'})[id]||'generic';
      if(id==='1402'){const m=memo(id);if(m)m.stacks=6;a.romantic=true;}
      if(id==='1404'){if(a.vendetta){a.odeGodslayer=true;queueFinal('godslayer',a);}else a.distance=0;}
      if(id==='1405'){gainSP();a.distance=0;a.odeAnaxaHits=3;a.odeAnaxaReady=true;}
      if(id==='1409'){energy(a,24);a.odeSky=2;}
      if(id==='1408'){phainonGain(6);a.odeFlameCD=Math.min(.72,Math.max(0,a.resource-12)*.12);}
      if(id==='1410'){a.odeHysiEnergy=true;}
      if(id==='1414'){dragon.distance=0;dragon.enhanced=Math.max(1,dragon.enhanced);a.odeEarth=3;}
    }
    function mood(a,n,source=null){if(!a)return;const action=turnOwner?turnOwner.id+':'+turnOwner.turn:'event:'+eventSerial;if(a.s.eidolon>=2&&source&&source!==a&&a.moodE2Action!==action){a.moodE2Action=action;n+=2;}a.mood=Math.min(a.s.eidolon>=2?70:50,(a.mood||0)+n);a.resource=a.mood;const m=memo(a.id);if(m?.active){const count=a.mood>=12?3:a.mood>=6?2:1;if(count>(a.birds||1)){energy(a,20*(count-a.birds));a.birds=count;}if(count===3&&!a.fever){a.fever=true;if(a.s.eidolon>=4){a.mood+=12;a.resource=a.mood;}summerEnergy(a);a.summerDistance=10000;m.distance=0;record(a,'Раж · Музыканты выходят на сцену');}}
      if(source&&source!==a){const s=stat(source),r=stat(a);if(s.atk>r.atk)buff(source,a.id,'summerGift',{flatAtk:r.hp*(.16+(a.mood||0)*.004)},2);else buff(source,a.id,'summerGift',{critDamage:.4+(a.mood||0)*.015},2);}
      const key=turnOwner?turnOwner.id+':'+turnOwner.turn:'event:'+eventSerial;if(a.rhythmKey!==key&&a.rhythm>0){a.rhythmKey=key;a.rhythm--;energy(a,3,'fixed');}}
    function summerRecord(actor,damage){
      const a=find('1512');
      // Both avatar and servant hits qualify, including the summoner's.
      // trueHit bypasses this path, so the E1 payout cannot record itself.
      if(actor&&a?.s.eidolon>=1&&activeMemory(memo('1512')))a.summerBank=(a.summerBank||0)+damage;
    }
    function summerEnergy(a){if(a.s.eidolon>=6&&!a.summerEnergyUsed){a.summerEnergyUsed=true;energy(a,140,'fixed');}}
    function summerTick(a){summerEnergy(a);a.summerDistance=10000;a.mood=Math.max(0,a.mood-Math.max(12,a.mood*.5));a.resource=a.mood;record(a,'Раж · отсчёт, Настроение '+a.mood);if(a.mood===0){const m=memo(a.id);m.active=false;m.unit.currentHP=0;a.memoryActive=false;a.fever=false;a.summerBank=0;a.birds=0;a.distance=Math.max(0,a.distance-5000);record(a,'Музыканты · исчезновение');}}
    function finalMemoryTurn(m){
      const a=m.owner;
      if(a.id!=='1512'||!a.fever)return;
      const ratio=servantParams('1151201')[1]+(a.s.eidolon>=6?1:0);
      memoHit(m,0,allTargets(),'Щебечущий квартет',{baseDamage:memoStat(m).hp*ratio,toughness:10});
      if(a.s.eidolon>=1&&a.summerBank>0){
        const target=highestHP(allTargets());
        if(target!==undefined){
          trueHit(a,a.summerBank*(.11+a.mood*.001),[target],'Зарянка: Яснопея E1 · записанный урон');
          a.summerBank*=.5;
        }
      }
      afterAttack(a,false,'memo');
    }
    function syncDemiHP(){const c=find('1415'),m=memo('1415');if(c&&m?.active)m.unit.currentHP=memoStat(m).hp*c.currentHP/stat(c).hp;}
    function finalHealing(target,healer){if(present(aeon)&&target===aeon&&healer!==aeon&&!aeon.wishFromSustain){aeon.wishFromSustain=true;wishpower(1);}const r=find('1512');if(!r||healer.id===r.id)return;if(target.id===r.id)r.rhythm=Math.min(12,(r.rhythm||0)+12);const key=turnOwner?turnOwner.id+':'+turnOwner.turn:'event:'+eventSerial;if(r.healMoodKey!==key){r.healMoodKey=key;mood(r,1,healer._memo?.owner||healer);}}
    function novaAssist(n,user,extra=false){if(n.novaActing||form.active)return;const old=n.actionKind;n.novaActing=true;beginAction(n);n.actionKind='skill';if(G)G.beforeSkill(n);energy(n,18);if(!extra){n.novaUsed=true;if(user!==n)energy(user,4,'ally-scaled',n);if(user!==n&&companions.has(user.id)){n.protocol=['1001','1003','1004','1224','1413'].includes(user.id)?'decimation':'verdict';record(n,'Совместный протокол · '+(n.protocol==='verdict'?'Вердикт':'Уничтожение'));}}
      const p=params(n.id,'22'),bonus=n.s.eidolon>=6&&user!==n?.75:0;if(n.s.eidolon>=6&&user!==n)n.novaSource=Math.min(6,(n.novaSource||0)+1);if(n.s.eidolon>=4)for(const ally of actors)buff(ally,n.id,'novaE4',{resPen:ally===n?.3:.2},2);hit(n,user===n?p[3]:p[0],allTargets(),'Звездопроходец · поддержка',{toughness:10,bonus});for(let i=0;i<(user===n?p[4]:p[1])+(n.s.eidolon>=1?1:0);i++)hit(n,user===n?p[5]:p[2],[randomTarget()],'Звездопроходец · отскок',{toughness:2,bonus});afterAttack(n,false,'skill');if(G)finishSkill(n);n.novaActing=false;n.actionKind=old;}
    function novaAllyAssist(a){
      const n=find('1510');
      if(!n||n.defeated||n===a||n.assistUses<=0||a.departed||scenario.novaAssistPolicy==='off')return false;
      const crew=companions.has(a.id);
      if(!crew&&scenario.novaAssistPolicy!=='all')return false;
      n.assistUses--;a.actionKind='assist';novaAssist(n,a);
      if(crew||n.s.eidolon>=2){
        // Assist spends the normal action; the trace grants a continuation
        // without a second start-of-turn clock or action-gauge reset.
        record(a,crew?'Поддержка · дополнительное действие компаньона':'Поддержка · дополнительное действие E2');
        queueExtraTurn(a,n.id,{continuation:'nova',allowsUltimate:true,policy:a.s.policy});
        return 'queued';
      }
      record(a,'Действие заменено навыком поддержки');return true;
    }
    function novaTrigger(n){if(n.novaActing||n.novaProcs>=2+(n.s.eidolon>=1?1:0))return;n.novaProcs++;queueFinal('nova',n);}
    function finalAfterAttack(a,targets,kind,isUltimate,wasFollow,hasAttackTargets){
      if(kind==='memo')futureAction(a,kind);
      const av=find('1513');if(present(av)&&a!==av&&!av.waveActing&&hasAttackTargets){
        const bonus=ascent(av.id);
        punch(1+(bonus?.[2]||0));waveFervor(av,1+(bonus?.[3]||0));
        if(waveSolo()){addBanger(av,2);punch(1);av.soloAhaBoost=(av.soloAhaBoost||0)+25;}}waveAction(a,kind);
      const r=find('1512');if(r&&!r.defeated&&hasAttackTargets){mood(r,1,a);if(a.buffs.some(b=>b.key==='summerGuest'&&b.expires>=a.turn))mood(r,2,a);}
      if(a.ode==='aglaea'&&a.romantic){a.romantic=false;energy(a,70);}if(a.ode==='hysilens'&&a.odeHysiEnergy){a.odeHysiEnergy=false;energy(a,60);}if(a.ode==='hysilens'&&['basic','skill'].includes(kind))detonate(targets,kind==='skill'?.8:.6);
      if(a.ode==='trailblazer'&&kind==='basic'&&a.epic!==undefined&&a.actionKey!==a.odeMemKey){a.odeMemKey=a.actionKey;queueFinal('demi',find('1415'),{attack:true});}
      const n=find('1510');if(n&&!n.defeated&&n!==a&&n.protocol==='decimation'&&!n.novaActing&&hasAttackTargets){n.novaCount=(n.novaCount||0)+targets.length;const limit=n.s.eidolon>=1?6:9;if(n.novaCount>=limit){n.novaCount-=limit;novaTrigger(n);}}
    }
    function waveAction(a,kind){const av=find('1513'),key=a.jointKey??a.actionKey;if(!present(av)||a===av||!['basic','skill','ultimate','followup'].includes(kind)||av.waveCredits>=6||a.waveCredit===key)return;a.waveCredit=key;av.waveCredits=(av.waveCredits||0)+1;for(const b of actors)buff(b,av.id,'waveCD',{critDamage:.48},3);waveFervor(av,2);}
    function finalAction(a,kind){futureAction(a,kind);waveAction(a,kind);if(a.id==='1415')futureReset();}
    function finalStartTurn(a){if(a.odeAnaxaUntil<=a.turn)a.odeAnaxaHits=0;if(a.id==='1510'){if(a.assistUses===1)energy(a,5);if(a.navUntil>a.turn)a.assistUses=a.s.eidolon>=2?Math.min(2,a.assistUses+1):1;}if(a.id==='1506'&&a.godmode)a.actionKind='basic';}
    function finalAfterUlt(a){const n=find('1510');if(n&&n!==a&&n.protocol==='verdict'){n.novaUltCount=(n.novaUltCount||0)+1;if(n.novaUltCount>=(n.s.eidolon>=1?1:2)){n.novaUltCount=0;novaTrigger(n);}}if(a.id==='1415')demiHistory(a);if(a.id==='1409'&&a.odeSky>0)a.odeSky--;}
    function finalRegular(a){const id=a.id;if(!['1415','1505','1506','1510','1512','1513'].includes(id))return false;const all=allTargets(),adj=all.slice(1,3);let use=a.s.policy!=='basic'&&sp>0;
      if(id==='1415'&&a.ripple)use=false;
      if(id==='1512')use=use&&(a.s.policy==='skill'||!memo(id).active||a.mood<12);
      if(id==='1510'){if(a.s.policy!=='basic'&&!(a.navUntil>a.turn)&&sp>0){a.actionKind='skill';spendSP();energy(a,30);navigationSkill(a);return true;}if(a.s.policy!=='basic'){novaAssist(a,a);return true;}use=false;}
      if(id==='1506'&&a.godmode){wolfEnhanced(a);return true;}
      a.actionKind=use?'skill':'basic';if(use){spendSP();if(G)G.beforeSkill(a);
        if(id==='1415'){cyreneGain(3);a.cyreneZoneUntil=a.turn+2;record(a,'Цвети, рай будущего · зона');}
        if(id==='1505')mirroredSkill(a,()=>{
          const all=allTargets(),primary=enemyFor(a),adj=all.filter(t=>t!==primary).slice(0,2);
          energy(a,30);
          punch(10);
          hit(a,params(id,'02')[1],[primary],'Эванесса · Дисциплина',{toughness:20});
          if(adj.length)hit(a,params(id,'02')[2],adj,'Эванесса · соседние цели',{toughness:10});
          if(banger(a)>0)elationHit(a,params(id,'04')[6],[primary,...adj],'Эванесса · хит навыка');
          afterAttack(a,false,'skill');
        });
        if(id==='1506')mirroredSkill(a,()=>{
          const all=allTargets();
          punch(5);
          hit(a,params(id,'02')[0],all,'Волк 999 · Буст стрельбы',{toughness:10});
          if(banger(a)>0)elationHit(a,params(id,'04')[2],all,'Волк 999 · хит навыка');
          afterAttack(a,false,'skill');
        });
        if(id==='1512'){const had=memo(id).active,m=spawnMemory(id);if(had){heal(m.unit,memoStat(m).hp,a);mood(a,6,a);}record(a,'Музыканты · призыв / восстановление');}
        if(id==='1513')mirroredSkill(a,()=>{
          const all=allTargets();
          const p=params(id,'02');a.waveCredits=0;
          if(a.s.eidolon>=4)for(const ally of actors)buff(ally,id,'waveE4',{},3);
          energy(a,30);
          punch(p[1]);waveFervor(a,p[2]);
          hit(a,p[0],all,'Прибой · Смертельный удар',{toughness:10});
          if(banger(a)>0)elationHit(a,params(id,'04')[1],all,'Прибой · хит навыка');
          afterAttack(a,false,'skill');
        });
        if(G)finishSkill(a);
      }else{const enhanced=id==='1415'&&a.ripple;if(!enhanced)gainSP(1,'basic',a);if(!['1415','1506'].includes(id))energy(a,20);
        if(id==='1415'){cyreneGain(enhanced?3:1);hit(a,0,[0],enhanced?'Навстречу любви и завтрашнему дню':'Кирена · базовая',{baseDamage:stat(a).hp*(enhanced?.3:.5),toughness:enhanced?5:10});if(enhanced)hit(a,0,all,'Кирена · волна будущего',{baseDamage:stat(a).hp*.3,toughness:5});}
        else if(id==='1512')hit(a,0,[0],'Яснопея · базовая',{baseDamage:stat(a).hp*.5,toughness:10});
        else{hit(a,['1505','1506'].includes(id)?params(id,'01')[0]:1,[0],'Базовая атака',{toughness:10});if(id==='1506'&&banger(a)>0)elationHit(a,params(id,'04')[2],[0],'Волк 999 · хит базовой');}afterAttack(a,false,'basic');if(G)G.afterBasic(a);
      }return true;
    }
    function wolfEnhanced(a){a.actionKind='basic';const scale=params(a.id,'08',5),base=data.character_skills['150608'].params[5],mult=1+scale[7]*Math.min(scale[6],Math.floor(a.resource/scale[5]));for(let n=0;n<scale[2]&&allTargets().length;n++){const i=randomTarget();if(banger(a)>0)elationHit(a,2.4/100*(scale[0]/base[0]),[i],'Волк 999 · отскок '+(n+1),banger(a),{kind:'basic',toughness:.1,originalMultiplier:mult});else hit(a,2.4/100*mult*(scale[0]/base[0]),[i],'Волк 999 · отскок '+(n+1),{toughness:.1});if([32,65,98].includes(n))wolfBox(a,true);}if(banger(a)>0)elationHit(a,scale[3]/Math.max(1,allTargets().length),allTargets(),'Волк 999 · последний удар',banger(a),{kind:'basic',originalMultiplier:mult});else hit(a,mult*scale[3]/Math.max(1,allTargets().length),allTargets(),'Волк 999 · последний удар',{toughness:0});afterAttack(a,false,'basic');a.godBasics++;if(a.godBasics>=3){a.godmode=false;a.resource=a.s.eidolon>=1?a.resource*.2:0;record(a,'Непобедимый игрок · окончание');}if(G)G.afterBasic(a);}
    function novaUltimate(a){a.novaProcs=0;const p=params(a.id,'03');let source=3+(a.novaSource||0);a.novaSource=0;function pulse(){if(a.s.eidolon>=6&&source>=6)hit(a,1.6,allTargets(),'Химеко Нова E6 · импульс',{kind:'additional',ultimate:true,toughness:0});hit(a,p[2],allTargets(),'Звездопроходец · орбитальный импульс',{toughness:1});for(let n=0;n<source;n++)hit(a,source>=3?.6:.3,[randomTarget()],'Орбитальный импульс · отскок',{toughness:0});source=0;}
      pulse();for(let i=0;i<6;i++){hit(a,p[0],allTargets(),'Звездопроходец · луч '+(i+1),{toughness:2});source+=a.s.eidolon>=6?2:1;if(source>=(a.s.eidolon>=6?6:3))pulse();}for(let n=0;n<3;n++)hit(a,p[6],[randomTarget()],'Звездопроходец · Последний удар',{toughness:1});afterAttack(a,true);}
    function finalUlt(a){const id=a.id,all=allTargets();
      if(id==='1415'){if(!a.ripple){a.resource=Math.max(0,a.resource-24);a.ripple=true;a.cyreneZoneUntil=Infinity;const old=stat(a).hp,m=spawnMemory(id);addHP(a,Math.max(0,stat(a).hp-old));m.unit.currentHP=memoStat(m).hp;m.history=1;for(const ally of actors)if(ally!==a){if(a.s.eidolon>=6)ally.distance=0;if(ally.id==='1220')ally.resource=Math.max(6,ally.resource);else if(ally.id==='1308')ally.resource=Math.max(9,ally.resource);else if(ally.id==='1407')ally.resource=Math.max(34000,ally.resource);else if(ally.id==='1408')ally.resource=Math.max(12,ally.resource);else if(ally.id==='1506')wolfGain(ally,Math.max(0,60-ally.resource));else if(ally===aeon)wishpower(Math.max(0,8-ally.resource));else energyFloor(ally,data.characters[ally.id].max_sp);}record(a,'Рябь прошлого · ульты команды активированы');}else a.resource=Math.max(0,a.resource-12);queueFinal('demi',a);return true;}
      if(id==='1506'){a.resource=Math.max(0,a.resource-60);a.godmode=true;a.godBasics=0;a.wolfExtraCount=0;if(a.s.eidolon>=2)for(const b of a.buffs)b.expires++;a.boxChance=1;wolfGain(a,20);a.distance=0;record(a,'Непобедимый игрок · 3 усиленные базовые');return true;}
      if(id==='1505'){
        const p=params(id,'03'),talent=params(id,'04'),count=p[1]+(all.length===1?4:all.length===2?2:1);
        if(a.s.eidolon>=6&&(a.ults-1)%4===0)energy(a,120,'fixed');
        const points=banger(a)>0?Math.max(data.characters[id].max_sp,banger(a)):0;
        const originalMultiplier=1+(a.evanBoost||0);
        a.evanBoost=0;
        hit(a,p[0],all,'Эванесса · Песнь меча',{toughness:20,originalMultiplier});
        if(points)elationHit(a,talent[5],allTargets(),'Эванесса · Радость ульты',points,{originalMultiplier});
        for(let n=0;n<count;n++){
          const living=allTargets();if(!living.length)break;
          const target=living[pick('evanessa-bounce',living.length)];
          hit(a,p[2],[target],'Эванесса · отскок ульты',{toughness:5/count,originalMultiplier});
          if(points&&allTargets().includes(target))elationHit(a,talent[7],[target],'Эванесса · отскок Радости ульты',points,{originalMultiplier});
        }
        afterAttack(a,true);return true;
      }
      if(id==='1510'){novaUltimate(a);return true;}
      if(id==='1512'){const target=focusFor(a);if(target===a)return true;target.distance=0;const p=params(id,'03');energy(target,data.characters[target.id].max_sp*p[2],'ally-percent',a);buff(target,id,'summerGuest',{},p[1]);targetedRelics(a,target);assist(target,a);record(a,'Особый гость → '+data.characters[target.id].name);return true;}
      if(id==='1513'){const p=params(id,'03');punch(p[2]);waveFervor(a,p[1]);buff(a,id,'waveSpeed',{speedPct:p[3]},p[4]);hit(a,p[0],all,'Прибой · Победа над волнами',{toughness:20});if(banger(a)>0)elationHit(a,params(id,'04')[2],all,'Прибой · хит ульты');afterAttack(a,true);return true;}return false;
    }
    function finalInit(){const c=find('1415');if(c){const count=actors.filter(a=>a!==c&&(heirs.has(a.id)||data.characters[a.id].path==='Memory')).length;c.resource=[0,2,3,6][Math.min(3,count)]+(c.s.eidolon>=2?12:0);futureReset();}const n=find('1510');if(n){n.assistUses=1;n.novaProcs=0;}const av=find('1513');if(av){av.fervor=0;av.waveCredits=0;}const r=find('1512');if(r){r.mood=0;r.rhythm=0;r.birds=0;}}
    // Sixth batch: all state remains local to this simulation, including Aha.
    function sheetCD(a){return a.s.critDamage+a.buffs.reduce((n,b)=>n+(b.values.critDamage||0),0)+(G?.modifiers(a,actors,data).critDamage||0);}
    function sixthStats(a,r,forMemo){
      const ash=find('1504'),gil=find('1509'),rin=find('1508'),ever=find('1413'),mem=memo('8007'),mb=find('1507');
      if(ash)r.critDamage+=.4;
      if(gil){const extra=Math.min(1,Math.max(0,(data.characters[a.id].max_sp||0)-140)*.01);r.atk+=a.s.baseAtk*(.2+extra);r.critDamage+=.2+extra;}
      if(rin&&['1508','1015'].includes(a.id)&&!forMemo){r.atk+=a.s.baseAtk*1.5;r.resPen+=.15;}
      if(a.id==='1509'){r.speed+=a.s.baseSpeed*(a.enthusiasm||0)*.1;r.critDamage+=Math.min(6,a.enthusiasmEarned||0)*.25;}
      const yao=find('1502'),pearl=find('1503'),sparxie=find('1501');
      if(a.id==='1502')r.critDamage+=.6;
      if(a.id==='8009')r.crit+=.15;
      if(facesActive()&&present(find('1513')))r.speed+=a.s.baseSpeed*ascent('1513')[1];
      if(yao?.s.eidolon>=2&&yao.yaoZoneUntil>yao.turn)r.speed+=a.s.baseSpeed*.12;
      if(present(pearl)){
        if(banger(pearl)>0)r.effectRes+=.5;
        if(pearl.s.eidolon>=6&&pearl.pearlLearn>0)r.resPen+=.2;
      }
      if(present(sparxie)&&sparxie.s.eidolon>=1)r.resPen+=Math.min(.15,aha.punchline*.015);
      if(a===sparxie&&a.s.eidolon>=6)r.resPen+=.2;
      if(a.id==='1508'&&a.s.eidolon>=6)r.resPen+=.2;
      if(gil?.s.eidolon>=6)r.resPen+=.2;
      if(a===gil){if(a.s.eidolon>=4)r.energyRegen+=.2;if(a.s.eidolon>=1&&a.buffs.some(b=>b.key==='kingAcknowledgement'&&b.expires>=a.turn))r.atk+=a.s.baseAtk*.6;}
      if(a.id==='1504'&&a.s.eidolon>=6)r.damage+=.04*Math.min(30,a.gluttonyEarned||0);
      if(a.id==='1510'&&a.s.eidolon>=6)r.resPen+=.2;
      if(present(sparxie))r.critDamage+=Math.min(.8,aha.punchline*.08);
      if(ever){if(a.id==='1413'){r.crit+=.35;if(memo('1413')?.active)r.damage+=servantParams('1141303')[0];if(ever.darkActive)r.damage+=.6;}
        if(forMemo&&ever.everSkillUntil>ever.turn){const count=actors.filter(b=>data.characters[b.id].path==='Memory').length;r.critDamage+=sheetCD(ever)*(.24+(ever.ode==='evernight'?.12:0))+[0,.05,.15,.5,.65][Math.min(4,count)];}}
      if(mem?.active){const [ratio,flat]=servantParams('1800703');r.critDamage+=sheetCD(mem.owner)*ratio+flat;}
      if(mb?.rageUntil>now){r.damage+=.5+(mb.s.eidolon>=4?.5:0);if(actors.some(b=>b!==mb&&data.characters[b.id].path==='Warlock')){if(a.actionKind==='ultimate')r.damage+=.75;}else if(a===mb)r.damage+=.75;}
      if(a.id==='1507'&&a.rageUntil>now){r.crit+=.2;r.critDamage+=.6;}
    }
    function sixthVulnerability(index=0){
      const e=find('1413'),ash=find('1504'),d=dummies[index];
      const ashE1=present(ash)&&ash.s.eidolon>=1?(enemyHPFraction(index)<=.5?.36:.24):0;
      return (e?.darkActive?.3:0)+ashE1+(find('1506')?.s.eidolon>=1&&find('1506').godmode?.2:0)+(d.balefireUntil>d.turn?.5:0)+(d.yaoVulnUntil>d.turn?.16:0)+(d.rinVulnUntil>d.turn?.2:0)+(d.tbE4Until>d.turn?.1:0)+finalVulnerability();}
    function elation(a,withoutZone=false){const s=stat(a),eq=a.eq?.p||{};let v=(a.s.elation||0)+(eq.ElationDamageAddedRatioBase||0)+a.buffs.reduce((n,b)=>n+(b.expires>=a.turn?b.values.elation||0:0),0);
      if(a.id==='1501')v+=Math.min(.8,Math.floor(Math.max(0,s.atk-2000)/100)*.05);
      if(a.id==='1502'&&s.speed>=120)v+=.3+Math.floor(Math.min(200,s.speed-120))*.01;
      if(a.id==='8009')v+=.1*clamp(Math.floor((s.atk-1000)/200),0,6);
      if(a.id==='1503'&&s.def>=2400)v+=.32+Math.floor(Math.min(3600,s.def-2400)/100)*.03;
      if(a===aeon)v+=s.speed>=150?1.5:s.speed>=125?1.2:0;
      if(present(aeon)&&aeon.emanator===a.id)v+=params(aeon.id,'02')[0];
      v+=finalElation(a,s)+(aha.divinerActive?.1:0);const y=find('1502');if(!withoutZone&&y?.yaoZoneUntil>y?.turn)v+=elation(y,true)*.2+(y.s.eidolon>=2?.16:0);if(present(find('1503'))&&find('1503').s.eidolon>=1)v+=[0,0,.1,.2,.6][Math.min(4,elationActors.length)];return v;
    }
    function refreshPunklorde(actor){
      if(!G?.has(actor,'325'))return;
      const current=actor.eq.punklordeCrit||0;
      if(current>=.32)return;
      const value=elation(actor);
      const bonus=value+1e-9>=.8?.32:value+1e-9>=.4?.2:0;
      if(bonus<=current)return;
      actor.eq.punklordeCrit=bonus;
      if(scenario.audit)record(actor,'Панклорд · крит. урон +'+Math.round(bonus*100)+'%',0,'buff',null,
        {values:{critDamage:bonus}});
      if(bonus===.2)refreshPunklorde(actor);
    }
    function banger(a){return (a.bangers||[]).filter(b=>b.expires>=a.turn).reduce((n,b)=>n+b.value,0);}
    function expireFaces(){
      const pearl=find('1503'),wolf=find('1506'),evan=find('1505');
      if(wolf)wolf.resource=Math.min(300,wolf.resource);
      if(evan){
        evan.energy=Math.min(data.characters[evan.id].max_sp,evan.energy);
        evan.evanBoost=0;evan.evanCount=0;
      }
      if(pearl)trimPearl(pearl);
    }
    function trimPearl(a){
      let excess=banger(a)-(ascent('1503')?.[0]??50);
      for(const b of a.bangers||[]){
        if(excess<=0)break;
        const d=Math.min(excess,b.value);
        b.value-=d;excess-=d;
      }
      if(a.bangers)a.bangers=a.bangers.filter(b=>b.value>0);
    }
    function addBanger(a,n,fromEnergy=false){
      const evan=find('1505');
      if(present(evan)&&a!==evan&&a!==aeon&&elationActors.includes(a)&&elationActors.indexOf(a)<elationActors.indexOf(evan)){
        addBanger(evan,n*(evan.s.eidolon>=2?.75:.5));
      }
      if(a.id==='1505'){
        const bonus=ascent(a.id);
        if(bonus&&!a.evanBoost){
          a.evanCount=(a.evanCount||0)+n;
          if(a.evanCount>=bonus[3]){a.evanCount=0;a.evanBoost=bonus[0];}
        }
        if(!fromEnergy)energy(a,n,'banger');
      }
      if(a.id==='1506'&&facesActive())wolfGain(a,n*ascent(a.id)[1]);
      a.bangers??=[];a.bangers.push({value:n,expires:a.id==='1503'?Infinity:a.turn+(['1502','1513'].includes(a.id)||a.id==='1505'&&a.s.eidolon>=6?3:2)});if(a.id==='1503')trimPearl(a);
    }
    function punch(n){aha.punchline+=n;aha.gainedPunchline=(aha.gainedPunchline||0)+Math.max(0,n);if(present(aeon)&&aha.punchline>=40&&!aeon.humorTriggered){aeon.humorTriggered=true;wishpower(1);for(const ally of actors)buff(ally,aeon.id,'aeonHumor',{critDamage:aeon.s.eidolon>=5?.44:.4},3);}const wolf=find('1506');if(wolf)wolfGain(wolf,n);record(null,'Юмор +'+n);}
    function ahaSpeed(){return (aeon?.s.baseSpeed??80)+(find('1513')?.soloAhaBoost||0)+elationActors.map(a=>stat(a).speed).sort((a,b)=>b-a).reduce((n,s,i)=>n+s/(5*2**i),0);}
    function wishpower(amount){
      aeon.resource=Math.min(10,aeon.resource+amount);
    }
    function aeonRegular(a){
      if(a.s.policy!=='basic'&&sp>0&&actors.length>1&&(a.s.policy==='skill'||!a.emanator)){
        const target=core!==a?core:actors.find(ally=>ally!==a&&data.characters[ally.id].path==='Elation')||actors.find(ally=>ally!==a);
        a.actionKind='skill';
        if(G)G.beforeSkill(a);
        spendSP();
        a.emanator=target.id;
        targetedRelics(a,target);
        assist(target,a);
        record(a,'Эманатор Радости → '+data.characters[target.id].name);
        a.followups++;
        elationHit(a,params(a.id,'02')[1],allTargets(),'Эон Аха · бонус-атака',banger(a),{followup:true,kind:'followup',toughness:10});
        elationHit(a,.2,allTargets(),'Эон Аха · дополнительный урон Эманатора',banger(a),{kind:'additional',element:data.characters[target.id].element});
        gainSP();
        afterAttack(a,false,'skill');
        if(G)finishSkill(a);
      }else{
        a.actionKind='basic';
        gainSP();
        elationHit(a,params(a.id,'01')[0],[0],'Эон Аха · базовая атака',banger(a),{kind:'basic',toughness:10});
        afterAttack(a,false,'basic');
        if(G)G.afterBasic(a);
      }
      wishpower(1);
    }
    function aeonUlt(a){
      const p=params(a.id,'03');
      a.resource-=p[0];
      a.wishFromSustain=false;
      a.facesUntil=a.turn+p[5];
      aha.distance=Math.max(0,aha.distance-10000*p[4]);
      if(a.s.eidolon>=6&&a.ults===1){aha.distance=0;punch(100);}
      elationHit(a,p[1],allTargets(),'Эон Аха · сверхспособность',banger(a),{kind:'ultimate',toughness:20});
      for(let n=0;n<p[2]&&allTargets().length;n++)elationHit(a,p[3],[randomTarget()],'Эон Аха · отскок',banger(a),{kind:'ultimate',toughness:5});
      afterAttack(a,true);
    }
    function elationEidolonMultiplier(a,points,options){const yao=find('1502'),pearl=find('1503');return (1+(yao?.s.eidolon>=6?.25:0)+(pearl?.s.eidolon>=2?.15:0)+(a.id==='1505'&&a.s.eidolon>=6?.15+.02*Math.min(10,Math.floor(banger(a)/100)):0)+(a.id==='1506'&&a.s.eidolon>=6&&options.kind==='basic'?.5:0)+(a.id==='1513'&&a.s.eidolon>=6?.25:0))*(options.ahaSkill&&aha.yaoExtra&&yao?.s.eidolon>=4?1.5:1)*(options.ahaSkill&&pearl?.s.eidolon>=4?2:1);}
    function elationHit(a,coef,targets,label,points=banger(a),options={}){const s=stat(options.statsActor||a);if(a===aeon&&aeon.s.eidolon>=4)points+=actors.reduce((sum,ally)=>sum+(ally===aeon?0:banger(ally)),0);return hit(a,0,targets,label,{...options,elation:true,kind:options.kind||'elation',baseDamage:damageRules.elationBase(coef,options.elationValue??elation(a),points)*elationEidolonMultiplier(a,points,options)*(present(aeon)&&aeon.s.eidolon>=1?1.15:1)*(options.originalMultiplier||1),toughness:options.toughness||0,statSnapshot:s});}
    function elationParams(a){return params(a.id,'20');}
    function useElationRelics(actor){
      if(!aha.divinerActive&&G?.has(actor,'130',4)){
        aha.divinerActive=true;
        if(scenario.audit)record(actor,'Прорицатель · Радость команды +10%',0,'buff');
      }
    }
    function aeonElation(points,echo=0){
      useElationRelics(aeon);beginAction(aeon);aeon.actionKind='elation';
      const p=elationParams(aeon),tb=find('8009');
      if(present(tb))tb.tbNextBanger=true;
      elationHit(aeon,p[0],allTargets(),'Эон Аха · навык Радости',points,{toughness:10,ahaSkill:true});
      const extra=aha.acting?aha.instantDamage*p[1]*(aeon.s.eidolon>=4?1.25:1):echo;
      if(extra>0&&allTargets().length)trueHit(aeon,extra,allTargets(),'Эон Аха · истинный урон Мига');
      wishpower(1);afterAttack(aeon,false,'elation');
    }
    function elationSkill(a,points,originalMultiplier=1){
      let direct=0;
      useElationRelics(a);beginAction(a);a.actionKind='elation';
      const trailblazer=find('8009');
      if(present(trailblazer))trailblazer.tbNextBanger=true;
      if(a.id==='1501'){
        const originalMultiplier=1+(ascent(a.id)?.[4]||0);
        const options={toughness:0,originalMultiplier,ahaSkill:true},p=elationParams(a);
        elationHit(a,p[1],allTargets(),'Искра · На бис!',points,options);
        for(let n=0;n<p[2]+(a.s.eidolon>=6?Math.min(40,Math.floor(points)):0);n++)elationHit(a,p[0],[randomTarget()],'Искра · отскок Радости',points,options);
        a.thrill=(a.thrill||0)+2;
      }
      if(a.id==='1502'){const p=elationParams(a),scale=a.s.eidolon>=6?2:1;for(const d of dummies)d.yaoVulnUntil=d.turn+p[3];debuffApplied(a);elationHit(a,p[1]*scale,allTargets(),'Яо Гуан · огни счастья',points,{toughness:10,ahaSkill:true});for(let n=0;n<p[4];n++)elationHit(a,p[5]*scale,[randomTarget()],'Яо Гуан · отскок Радости',points,{toughness:2,ahaSkill:true});gainSP();}
      if(a.id==='1503'){const c=elationParams(a)[Math.max(0,Math.min(4,elationActors.length)-1)]*(aha.yaoExtra&&find('1502')?.s.eidolon>=4?1.5:1)*(a.s.eidolon>=4?2:1);for(const ally of actors)ally.pearlNext={coefficient:c};record(a,'Жемчуг · следующий удар команды');}
      if(a.id==='8009'){
        const p=elationParams(a);
        if(a.s.eidolon>=4){for(const d of dummies)d.tbE4Until=d.turn+2;debuffApplied(a);}
        if(a.s.eidolon>=6)buff(a,a.id,'elationTBE6',{critDamage:1},3);
        for(let n=0;n<p[0]&&allTargets().length;n++)direct+=elationHit(a,p[1],[randomTarget()],'Первопроходец · отскок Радости',points,{toughness:2,ahaSkill:true,originalMultiplier});
        const living=allTargets();
        if(living.length)direct+=elationHit(a,p[2]/living.length,living,'Первопроходец · завершение Радости',points,{toughness:5,ahaSkill:true,originalMultiplier});
      }
      const finalHandled=finalElationSkill(a,points);if(!['1506','1513'].includes(a.id))energy(a,5);if(a.id!=='1503'&&finalHandled!=='noAttack')afterAttack(a,false,'elation');
      return direct;
    }
    function ahaTurn(fixed){if(aha.acting||form.active)return;aha.acting=true;aha.count++;aha.instantDamage=0;const points=fixed??aha.punchline;aha.instantPoints=points;record(null,'Аха · '+(fixed===undefined?'ход':'дополнительный ход')+' · Юмор '+points);
      for(const a of elationActors){
        if(a===aeon||!present(a)||!allTargets().length)continue;
        // Waveflair uses the current Instant's Punchline. Stored Banger powers his Skill and Ultimate hits.
        elationSkill(a,a.id==='1513'?points:points+banger(a));addBanger(a,points);
      }
      if(present(aeon)&&allTargets().length){
        aeonElation(points+banger(aeon));
        addBanger(aeon,points);
      }
      if(fixed===undefined){aha.punchline=Math.max(0,aha.punchline-points)+points*(ascent('1511')?.[0]||0);for(const pool of aha.temporaryPools||[])pool.remaining*=facesActive()?.1:0;}
      aha.acting=false;aha.instantPoints=0;const sparxie=find('1501');if(present(sparxie)&&sparxie.s.eidolon>=1)punch(5);
      if(present(sparxie)&&sparxie.s.eidolon>=2){
        sparxie.thrill=(sparxie.thrill||0)+2;
        queueExtraTurn(sparxie,sparxie.id);
      }
      if(aeon&&fixed===undefined)aeon.humorTriggered=false;
      const av=find('1513');if(av)av.soloAhaBoost=0;settleFinal();
    }
    function memCharge(amount){const m=memo('8007');if(!m?.active)return;const old=m.charge||0;m.charge=Math.min(1,old+amount);if(old<1&&m.charge>=1)m.distance=0;}
    function everGain(n){const a=find('1413');if(!a)return;a.resource=Math.min(10000,a.resource+n+(a.s.eidolon>=2?2:0));const m=memo('1413');if(a.resource>=16&&m?.active&&!m.acting)m.distance=0;}
    function everAbility(a,own=true){if(a.id!=='1413')return;const unit=own?a:memo(a.id).unit;loseHP(unit,unit.currentHP*.05);buff(a,a.id,'everAbility',{critDamage:.15},2);if(own){everGain(1);energy(a,5);}}
    function sixthMemoryTurn(m){const a=m.owner;
      if(a.id==='1413'){
        everAbility(a,false);if(a.resource>=16){const charge=a.resource,p=servantParams('1141307');a.resource=0;memoHit(m,0,[0],'Сон. Растворяется. Словно роса',{baseDamage:memoStat(m).hp*p[0]*charge,toughness:20});if(dummies.length>1)memoHit(m,0,allTargets().slice(1),'Роса · остальные цели',{baseDamage:memoStat(m).hp*p[1]*charge,toughness:10});loseHP(m.unit,m.unit.currentHP,true);m.active=false;a.memoryActive=false;m.unit.currentHP=0;buff(a,a.id,'everReturn',{speedPct:.1+.01*Math.min(40,charge)},1);gainSP();if(a.darkCharges>0)a.darkCharges--;if(a.s.eidolon>=6)everGain(charge*.3);}
        else{const [base,bonus,step,charge]=servantParams('1141301');memoHit(m,0,[0],'Воспоминания. Кружатся. Дождём',{baseDamage:memoStat(m).hp*(base+bonus*Math.floor(a.resource/step)),toughness:10});everGain(charge);}afterAttack(a,false,'memo');}
      if(a.id==='8007'){if(m.charge>=1){m.charge=0;const target=focusFor(a);buff(target,a.id,'memSupport',{crit:a.s.eidolon>=1?.1:0},3);target.memRatio=servantParams('1800707')[0]+Math.min(.2,Math.max(0,(data.characters[target.id].max_sp||0)-100)*.002);if(target!==a)target.distance=0;assist(target,a);record(a,'Мемо · Я! Помогу! → '+data.characters[target.id].name);energy(a,10);}else{const p=servantParams('1800701');for(let n=0;n<p[1];n++)memoHit(m,p[0],[randomTarget()],'Злодеи! Проблемы! · отскок',{toughness:1.25});memoHit(m,p[2],allTargets(),'Злодеи! Проблемы! · завершение',{toughness:10});memCharge(.05);energy(a,10);afterAttack(a,false,'memo');}}
      if(a.id==='8007'&&m.charge===0){futureAction(a,'memo');const e=find('1413');if(e){everGain(1);energy(e,5);}}
    }
    function rinSP(n,provider){const a=find('1508');if(!present(a)||n<=0)return;a.gems=Math.min(999,(a.gems||0)+n);if(provider&&!provider._memo){const stacks=provider===a&&a.s.eidolon>=4&&a.buffs.some(b=>b.key==='rinCD')?2:1;buff(provider,a.id,'rinCD',{critDamage:params(a.id,'04')[2]*stacks},2);}}
    function enthusiasm(n){const a=find('1509');if(!a)return;a.enthusiasm=(a.enthusiasm||0)+n;a.enthusiasmEarned=(a.enthusiasmEarned||0)+n;if(a.enthusiasm>=10)a.kingBurst=true;}
    function cyreneTrueRatio(c){return params(c.id,'02')[0]+(c.s.eidolon>=2?.06*Math.min(4,actors.filter(a=>a.ode||a.buffs.some(b=>b.key==='cyreneOde')).length):0);}
    function sixthTrue(a,damage,target,options){const c=find('1415');if(c&&(c.ripple||c.cyreneZoneUntil>c.turn))trueHit(a,damage*cyreneTrueRatio(c),[target],'Кирена · истинный урон','true',false,c.id);const mem=find('8007');if(options.memo&&!(mem?.s.eidolon>=1))return;if(a.buffs.some(b=>b.key==='memSupport'&&b.expires>=a.turn))trueHit(a,damage*((a.memRatio||.28)+(mem?.s.eidolon>=4&&data.characters[a.id].max_sp===0?.06:0)),[target],'Поддержка Мемо · истинный урон');}
    function ashGluttony(a,n){a.gluttony=Math.min(a.s.eidolon>=2?18:12,(a.gluttony||0)+n);a.gluttonyEarned=(a.gluttonyEarned||0)+n;}
    function ashBaitTarget(a){
      const living=allTargets();
      if(!living.includes(a.ashBait))a.ashBait=living.reduce((best,i)=>dummies[i].hp<dummies[best].hp?i:best,living[0]);
      return a.ashBait;
    }
    function ashFollow(a,enhanced=false){
      let target=ashBaitTarget(a);
      if(a.ashActing||a.defeated||target===undefined)return;
      a.ashActing=true;beginAction(a);a.followups++;
      if(!enhanced)a.ashCharge--;
      if(G)G.followupStart(a,actors);
      const p=params(a.id,'04');
      hit(a,p[0],[target],enhanced?'Эшвейл · усиленная бонус-атака':'Эшвейл · бонус-атака',
        {followup:true,group:true,bonus:.8+a.gluttony*.1,toughness:10});
      if(boss&&dummies[target].hp<=0)ashGluttony(a,1);
      if(enhanced){
        target=ashBaitTarget(a);
        while(target!==undefined&&a.gluttony>=4){
          a.gluttony-=4;
          if(a.s.eidolon>=2)ashGluttony(a,4*.35);
          hit(a,p[0],[target],'Эшвейл · Прожорливость',{followup:true,group:true,bonus:.8+a.gluttony*.1,toughness:0});
          if(!boss||dummies[target].hp>0)break;
          ashGluttony(a,1);target=ashBaitTarget(a);
        }
      }else ashGluttony(a,2);
      a.resource=a.ashCharge;
      if(G)G.followupEnd(a);
      afterAttack(a,false,'followup');a.ashActing=false;
    }
    function mortBind(a,index){
      const enemy=dummies[index];
      if(!boss||enemy.hp>0){enemy.balefireUntil=enemy.turn+params(a.id,'03')[7];debuffApplied(a,index);}
    }
    function mortSkill(a,followup=false){const p=params(a.id,'02');if(followup)beginAction(a);a.actionKind=followup?'followup':'skill';loseHP(a,stat(a).hp*p[3]);if(followup){a.followups++;if(G)G.followupStart(a,actors);}else energy(a,30);hit(a,0,allTargets(),'Мортенакс · Под клинком',{baseDamage:stat(a).hp*p[0],followup,group:followup,toughness:10});for(let n=0;n<4;n++)hit(a,0,[randomTarget()],'Мортенакс · отскок',{baseDamage:stat(a).hp*p[2],followup,group:followup,toughness:2.5});if(followup&&G)G.followupEnd(a);afterAttack(a,false,followup?'followup':'skill');}
    function sixthAfterAttack(a,targets,kind,isUltimate,wasFollow,hasAttackTargets){finalAfterAttack(a,targets,kind,isUltimate,wasFollow,hasAttackTargets);
      if(a.id==='8009'&&hasAttackTargets&&kind!=='memo'){
        const talent=params(a.id,'04');energy(a,talent[0],'fixed');punch(talent[1]);
      }
      if(kind==='memo'){const mem=find('8007');if(mem?.s.eidolon>=2&&mem!==a&&mem.memE2Turn!==mem.turn){mem.memE2Turn=mem.turn;energy(mem,8);}const e=find('1413');if(e){everGain(1);energy(e,5);}}
      const yao=find('1502');if(yao&&!yao.defeated&&hasAttackTargets&&banger(yao)>0){const n=(a.actionSPSpent||0)>0?2:1;for(let k=0;k<n;k++)elationHit(a,params(yao.id,'04')[0]*(1+(ascent(yao.id)?.[0]||0)),[targets[pick('yao-luck',targets.length)]],'Великая удача',banger(yao),{kind:'additional',elationValue:Math.max(elation(a),elation(yao))});}
      if(hasAttackTargets&&a.pearlNext){
        // The buff transfers a coefficient. The attacker owns the damage and the Banger stacks.
        const {coefficient}=a.pearlNext;
        a.pearlNext=null;
        const live=targets.filter(i=>!boss||dummies[i].hp>0);
        const points=aha.acting?aha.instantPoints:banger(a);
        if(live.length){
          if(scenario.audit)record(a,'Жемчуг · следующая атака',0,'pearl-proc',null,{punchlineUsed:points,coefficient,instant:aha.acting,targets:live});
          elationHit(a,coefficient,live,'Жемчуг · дополнительный урон',points,{kind:'additional'});
        }
      }
      const ash=find('1504');
      if(ash&&!ash.defeated&&a!==ash&&hasAttackTargets&&targets.includes(ashBaitTarget(ash))){
        energy(ash,8,'fixed');
        if(ash.ashCharge>0)ashFollow(ash);
      }
      const mb=find('1507');if(mb&&!mb.defeated&&mb.rageUntil>now&&!mb.mortActing&&hasAttackTargets){for(const i of targets)mortBind(mb,i);mb.mortCharge=(mb.mortCharge||0)+1;mb.resource=mb.mortCharge;const cap=mb.s.eidolon>=2?7:9;if(mb.mortCharge>=cap&&mb.currentHP>1){queueTriggered('mortFollow',mb,()=>{if(mb.mortCharge<cap||mb.currentHP<=1)return;mb.mortCharge-=cap;if(mb.s.eidolon>=1)mb.rageUntil+=10000/70*.15;mb.mortActing=true;energy(mb,25);mortSkill(mb,true);mb.mortActing=false;},{unique:true});}}
      const rin=find('1508');if(rin&&a.id==='1015'&&kind==='skill'&&!rin.rinJoint&&(sp<=3||(a.archerActiveUses||0)>=5)){rin.rinJoint=true;beginAction(rin);rin.followups++;hit(rin,3,allTargets(),'Свободный стиль Тосаки · Рин',{followup:true,toughness:10});afterAttack(rin,false,'followup');beginAction(a);a.followups++;hit(a,3,allTargets(),'Свободный стиль Тосаки · Арчер',{followup:true,toughness:10});gainSP(4);afterAttack(a,false,'followup');}
      const gil=find('1509'),saber=find('1014');if(gil&&saber&&['1509','1014'].includes(a.id)&&!gil.gilJoint){gil.jointCount=(gil.jointCount||0)+1;if(gil.jointCount>=8){gil.jointCount=0;gil.gilJoint=true;beginAction(gil);gil.followups++;hit(gil,4,allTargets(),'Королевский дуэт · Гильгамеш',{followup:true,toughness:10});afterAttack(gil,false,'followup');beginAction(saber);saber.followups++;hit(saber,6,allTargets(),'Королевский дуэт · Сэйбер',{followup:true,toughness:10});afterAttack(saber,false,'followup');enthusiasm(3);energy(saber,120,'fixed');saber.kingUlt=true;gil.gilJoint=false;}}
    }
    function sixthAction(a,kind=a.actionKind){finalAction(a,kind);if(find('8007')?.s.eidolon>=4&&data.characters[a.id].max_sp===0)memCharge(.03);const gil=find('1509');if(gil&&a!==gil)enthusiasm(1);}
    function sixthAfterUlt(a){finalAfterUlt(a);
      const pearl=find('1503');
      if(pearl&&!pearl.defeated&&pearl.pearlRefundTarget===a.id){
        pearl.pearlRefundTarget=undefined;
        energy(pearl,90,'fixed');
        record(pearl,'Жемчуг · 90 энергии от сверхспособности Архетипа');
      }
      a.kingUltActive=false;const gil=find('1509');if(gil){if(a!==gil){if(gil.s.eidolon>=6)gil.goldenRule=Math.min(3,(gil.goldenRule||0)+1);enthusiasm(2);energy(gil,(a.id==='1014'?360:data.characters[a.id].max_sp)*.3,'percent');buff(gil,gil.id,'kingBurden',{},3);}else enthusiasm(gil.s.eidolon>=2?7:2);}}
    function sixthStartTurn(a){finalStartTurn(a);if(a.id==='1413'){a.buffs=a.buffs.filter(b=>b.key!=='everReturn');if(a.darkCharges===0)a.darkActive=false;}if(a.id==='1508')a.rinJoint=false;const p=find('1503');
      if(present(p)){
        if(a===p)p.pearlTurnGain=0;
        if((p.pearlTurnGain||0)<50){
          addBanger(p,5);
          p.pearlTurnGain=(p.pearlTurnGain||0)+5;
        }
      }
      a.bangers=(a.bangers||[]).filter(b=>b.expires>=a.turn);}
    function sixthRegular(a){const id=a.id;if(!['1413','8007','1501','1502','1503','8009','1504','1507','1508','1509'].includes(id))return false;const all=allTargets(),adj=all.slice(1,3),target=focusFor(a);let use=a.s.policy!=='basic'&&sp>0;
      if(id==='8007')use=use&&(a.s.policy==='skill'||!memo(id).active);
      if(id==='1502')use=use&&(a.s.policy==='skill'||!(a.yaoZoneUntil>a.turn));
      if(id==='1503')use=use&&(a.s.policy==='skill'||(!a.pearlLearn&&actors.some(b=>b.currentHP<stat(b).hp*.8)));
      if(id==='1507')use=a.s.policy!=='basic'&&a.rageUntil>now&&a.currentHP>1;
      if(id==='1509'){
        use=Boolean(a.kingBurst);
        if(use&&sp<=0){record(a,'Гильгамеш · нет SP для навыка');return true;}
      }
      if(id==='1501')use=a.s.policy!=='basic'&&(sp>0||a.thrill>0);
      if(id==='1508'&&(a.rinShadow>0||a.gems>=15)&&a.s.policy!=='basic')use=true;
      a.actionKind=use?'skill':'basic';
      if(id==='1413')everAbility(a);
      if(id==='1507'&&use){if(G)G.beforeSkill(a);mirroredSkill(a,()=>mortSkill(a));if(G)finishSkill(a);return true;}
      if(id==='1501'&&use){
        a.actionKind='basic';
        const gift=params(id,'09'),base=params(id,'08',5),talent=params(id,'04'),bonus=ascent(id);
        let n=0;
        while(n<params(id,'02')[0]&&(sp>0||a.thrill>0)){
          if(a.thrill>0){
            if(a.s.eidolon>=2){
              const stacks=Math.min(4,(a.buffs.find(b=>b.key==='sparxieE2')?.values.critDamage||0)*10+1);
              buff(a,id,'sparxieE2',{critDamage:stacks*.1},2);
            }
            spendSP('thrill');
          }else spendSP();
          n++;
          if(chanceOf('sparxie-refund',(scenario.sparxieRefundPercent??20)/100)){
            const extra=bonus?Math.min(bonus[3],Math.floor(banger(a)/bonus[1])*bonus[2]):0;
            punch(gift[2]+extra);gainSP(gift[0],'refund',a);
          }else punch(gift[1]);
        }
        gainSP(1,'basic',a);energy(a,40);
        hit(a,base[0]+gift[3]*n,[0],'Искра · стрим '+n+' интеракций',{toughness:10});
        if(adj.length)hit(a,base[1]+gift[4]*n,adj,'Искра · стрим, соседние цели',{toughness:5});
        if(banger(a)>0){
          elationHit(a,talent[2],[0],'Искра · хит стрима');
          if(adj.length)elationHit(a,talent[3],adj,'Искра · хит соседних');
          for(let k=0;k<n;k++){
            const candidates=allTargets().filter(i=>i<3);
            if(!candidates.length)break;
            elationHit(a,talent[0],[candidates[pick('sparxie-elation-bounce',candidates.length)]],'Искра · хит интеракции');
          }
        }
        afterAttack(a,false,'basic');if(G)G.afterBasic(a);return true;
      }
      if(use){if(G)G.beforeSkill(a);
        const rinShadow=id==='1508'?(a.rinShadow||0):0,rinEnhanced=id==='1508'&&(rinShadow>0||(a.gems||0)>=15||sp>=7);if(id!=='1508'||!rinEnhanced)spendSP();else if(!rinShadow)while(sp>2){spendSP();a.gems=Math.min(999,a.gems+2);}energy(a,30);
        if(id==='1413'){loseHP(a,a.currentHP*.1);const m=spawnMemory(id);heal(m.unit,memoStat(m).hp*.5,a);a.everSkillUntil=a.turn+2;everGain(2+(a.darkActive?12:0));record(a,'Так гаснет день · Мемория '+a.resource);}
        if(id==='8007'){const had=memo(id).active,m=spawnMemory(id);if(had){const p=params(id,'02');heal(m.unit,memoStat(m).hp*p[0],a);memCharge(p[1]);}record(a,'Я выбираю тебя!');}
        if(id==='1502')yaoSkill(a);
        if(id==='1503'){const p=params(id,'02');addBanger(a,p[0]);pearlHeal(a,p[1],p[2]);record(a,'Жемчуг · лечение');}
        if(id==='8009')mirroredSkill(a,()=>{
          const all=allTargets();
          const p=params(id,'02');
          if(a.s.eidolon>=1)a.tbE1=Math.min(3,(a.tbE1||0)+1);
          addBanger(a,p[1]+(a.tbNextBanger?2:0));
          if(!copying)a.tbNextBanger=false;
          hit(a,p[0],all,'Первопроходец · Пусть бушует буря',{toughness:10});
          if(banger(a)>0)elationHit(a,params(id,'04')[2],allTargets(),'Первопроходец · хит навыка',Math.max(...livingAllies().map(banger)));
          afterAttack(a,false,'skill');
        });
        if(id==='1504')mirroredSkill(a,()=>{
          const primary=enemyFor(a),alreadyBait=ashBaitTarget(a)===primary,p=params(id,'02');
          ashGluttony(a,1);a.ashBait=primary;
          hit(a,p[0]+(alreadyBait?p[1]:0),[primary],'Эшвейл · Приманка',{toughness:20});
          if(alreadyBait)gainSP(1,'refund',a);
          afterAttack(a,false,'skill');
        });
        if(id==='1508'){
          // Windfury mirrors the chosen skill and available gems. The original
          // owns the SP conversion, gem debit, and E1 shadow grant.
          const gems=rinShadow||a.gems;
          function rinSkill(){
            const bonus=a.s.eidolon>=2?.3:0;
            if(rinEnhanced){
              const [main,cost,bounce,,,limit]=params(id,'09');
              let spent=0;
              hit(a,main,allTargets(),'Рин · Эксперимент со Второй магией',{toughness:20,bonus});
              for(let n=0;n<limit&&gems-spent>=cost;n++){
                const living=allTargets();if(!living.length)break;
                spent+=cost;
                hit(a,bounce,[living[pick('rin-gem-bounce',living.length)]],'Рин · отскок камня',{toughness:2,bonus});
              }
              if(!copying){
                if(rinShadow)a.rinShadow=0;
                else{
                  a.gems=gems-spent;
                  if(a.s.eidolon>=1&&spent>=30){a.rinShadow=spent;record(a,'Рин E1 · теневые камни');}
                }
              }
              buff(a,id,'rinSpeed',{speedPct:.2},3);
            }else hit(a,params(id,'02')[0],[enemyFor(a)],'Рин · Самоцветный меч',{toughness:20,bonus});
            afterAttack(a);
          }
          mirroredSkill(a,rinSkill,rinEnhanced?'09':'02');
        }
        if(id==='1509')mirroredSkill(a,()=>{
          const all=allTargets(),primary=enemyFor(a),adj=all.filter(t=>t!==primary).slice(0,2);
          const p=params(id,'02');buff(a,id,'kingAcknowledgement',{},p[5]);
          if(a.s.eidolon>=1)energy(a,40,'fixed');
          hit(a,p[0]+(a.s.eidolon>=2?1:0),[primary],'Гильгамеш · Сокровища короля',{toughness:20});
          if(adj.length)hit(a,p[1]+(a.s.eidolon>=2?.5:0),adj,'Гильгамеш · соседние сокровища',{toughness:10});
          if(!copying)a.enthusiasm=0;
          afterAttack(a,false,'skill');
        });
        if(G)finishSkill(a);
      }else{const enhancedMem=id==='8007'&&a.epic>0&&memo(id).active,pearl=id==='1503'&&a.pearlLearn>0;if(!enhancedMem)gainSP(1,'basic',a);energy(a,id==='1502'||pearl?30:20);
        if(enhancedMem){a.epic--;const m=memo(id);beginJointAttack(m);hit(a,1.2,all,'Первопроходец · совместная базовая',{toughness:5});afterAttack(a,false,'basic');beginJointMemoryHalf(m);memoHit(m,1.2,all,'совместная базовая',{toughness:5});memCharge(.1);afterAttack(a,false,'memo');}
        else if(pearl){
          const elationModel=a.pearlModel&&data.characters[a.pearlModel].path==='Elation';
          const [scale,ratio,,flat,extra]=params(id,elationModel?'10':'08',5);
          hit(a,0,all,'Жемчуг · усиленная базовая',{baseDamage:stat(a).def*scale,toughness:30});
          pearlHeal(a,ratio,flat);
          if(extra&&banger(a)>0)elationHit(a,extra,all,'Жемчуг · хит базовой');
          const model=find(a.pearlModel);
          if(model&&(elationModel||a.s.eidolon>=6)){
            const options={elationValue:elation(model),statsActor:model};
            if(elationModel)elationHit(a,params(id,'03')[1],all,'Глубокое обучение',banger(model),options);
            if(a.s.eidolon>=6)elationHit(a,2.4,all,'Жемчуг E6 · Радость образца',banger(model),options);
          }
          a.pearlLearn--;
          afterAttack(a,false,'basic');
        }
        else {const hp=id==='1413'||id==='1507',def=id==='1503',co=params(id,'01')[0]||1;hit(a,hp||def?0:co,[0],'Базовая атака',{baseDamage:hp?stat(a).hp*(id==='1507'&&a.rageUntil>now?1:id==='1413'?co:.5):def?stat(a).def*co:undefined,toughness:10});if(id==='1502'){if(adj.length)hit(a,params(id,'01')[1],adj,'Яо Гуан · соседние цели',{toughness:5});punch(3);}afterAttack(a,false,'basic');}
        if(G)G.afterBasic(a);
      }return true;
    }
    function pearlHeal(a,ratio,flat){const amount=stat(a).def*ratio+flat;for(const ally of livingAllies()){cleanse(ally,a);heal(ally,amount,a);}const low=[...livingAllies()].sort((x,y)=>x.currentHP/stat(x).hp-y.currentHP/stat(y).hp)[0];heal(low,amount,a);}
    function sixthUlt(a){const id=a.id,all=allTargets(),target=focusFor(a);
      if(id==='1413'){everAbility(a);const m=spawnMemory(id);memoHit(m,0,all,'Спи крепко, о бессонный мир',{baseDamage:memoStat(m).hp*params(id,'03')[0],toughness:20});afterAttack(a,true,'memo');a.darkCharges=a.s.eidolon>=2?4:2;a.darkActive=true;record(a,'Загадка тьмы · '+a.darkCharges+' заряда');}
      else if(id==='8007'){const m=spawnMemory(id);memCharge(.4);a.epic=Math.min(2,(a.epic||0)+1);memoHit(m,params(id,'03')[0],all,'Вместе, Мемо!',{toughness:20,guaranteedCrit:a.s.eidolon>=6});afterAttack(a,true,'memo');}
      else if(id==='1501'){const n=elationActors.length;punch(2+(n>=3?8:n===2?4:2)+(a.s.eidolon>=4?5:0));if(a.s.eidolon>=4)buff(a,id,'sparxieE4',{elation:.36},3);a.thrill=(a.thrill||0)+(n>=3?4:1);hit(a,params(id,'03')[1]+params(id,'03')[2]*elation(a),all,'Искра · Пока камера снимает',{toughness:20});if(banger(a)>0)elationHit(a,params(id,'04')[1],all,'Искра · хит ульты');afterAttack(a,true);}
      else if(id==='1502'){
        const p=params(id,'03'),bonus=ascent(id);
        punch(p[0]);
        for(const ally of actors)buff(ally,id,'yaoPen',{resPen:p[1]},p[2]);
        aha.yaoExtra=true;ahaTurn(a.s.eidolon>=1?40:p[3]);aha.yaoExtra=false;
        if(bonus){energy(a,bonus[1],'fixed');punch(bonus[3]);}
      }
      else if(id==='1503'){
        targetedRelics(a,target);const p=params(id,'03');addBanger(a,p[2]);a.pearlLearn=p[0];a.pearlModel=target.id;
        const count=Math.min(4,elationActors.length),advance=[0,p[3],p[4],p[5]][Math.min(3,count)];
        const recipients=[target,...(a.s.eidolon>=2?elationActors.filter(ally=>ally!==a&&ally!==target):[])];
        for(const recipient of recipients){
          if(count>=4)queueExtraTurn(recipient,a.id,{punchline:p[6],banger:p[7],amplification:a.s.eidolon>=2?2:1});
          else recipient.distance=timeline.advance(recipient.distance,advance);
        }
        assist(target,a);record(a,'Глубокое обучение → '+data.characters[target.id].name);a.pearlRefundTarget=data.characters[target.id].path==='Elation'?target.id:undefined;
      }
      else if(id==='8009'){
        const p=params(id,'03'),bonus=ascent(id);
        punch(p[5]);gainSP();
        if(a.tbE1){for(const ally of livingAllies())addBanger(ally,a.tbE1*2);a.tbE1=0;}
        for(const ally of bonus?livingAllies():[target])buff(ally,id,'elationTB',{critDamage:p[0]+(bonus?.[0]||0)},p[1]);
        cleanseControl(target,a);
        if(a.s.eidolon>=2)buff(target,id,'elationTBE2',{elation:.12},2);
        targetedRelics(a,target);assist(target,a);
        if(data.characters[target.id].path==='Elation'){
          addBanger(target,p[3]);
          if(target===aeon){
            // Outside an Instant only the Trailblazer insert contributes to the special true hit.
            let echo=0;
            if(bonus)echo=elationSkill(a,Math.max(...livingAllies().map(banger)),1+bonus[1])*bonus[2];
            if(allTargets().length)aeonElation(p[4],echo);
          }else elationSkill(target,p[4]);
        }else target.distance=Math.max(0,target.distance-10000*p[2]);
      }
      else if(id==='1504'){ashGluttony(a,2);a.ashBait=enemyFor(a);if(a.s.eidolon>=4)buff(a,id,'ashE4',{atk:.4},3);hit(a,params(id,'03')[0],[a.ashBait],'Эшвейл · Пиршество',{toughness:30});afterAttack(a,true);ashFollow(a,true);a.ashCharge=3;a.resource=3;}
      else if(id==='1507'){if(a.rageUntil>now){hit(a,0,all,'Мортенакс · Закалка одного',{baseDamage:stat(a).hp*params(id,'14')[0]*(a.s.eidolon>=6?1.5:1),toughness:20});afterAttack(a,true);}else{a.rageUntil=now+10000/70;loseHP(a,stat(a).hp*.2);for(const i of all)mortBind(a,i);record(a,'Безмерная ярость · отсчёт SPD 70');}}
      else if(id==='1508'){const p=params(id,'03');a.gems=Math.min(999,(a.gems||0)+p[2]+(a.s.eidolon>=6?24:0));if(a.s.eidolon>=6)a.distance=0;for(const d of dummies)d.rinVulnUntil=d.turn+3;gainSP();hit(a,p[0],[0],'Рин · An Gal Ta Ki Gal Šè',{toughness:30});if(all.length>1)hit(a,p[1],all.slice(1),'Рин · остальные цели ульты',{toughness:20});debuffApplied(a);afterAttack(a,true);}
      else if(id==='1509'){const bonus=a.buffs.some(b=>b.key==='kingBurden'&&b.expires>=a.turn)?.4:0,p=params(id,'03'),extraCritDamage=a.goldenRule||0;a.goldenRule=0;hit(a,p[0],all,'Гильгамеш · Энума Элиш',{bonus,toughness:20,extraCritDamage});for(let n=0;n<p[2];n++)hit(a,p[1]+(a.s.eidolon>=6?.8:0),[pick('gilgamesh-bounce',all.length)],'Гильгамеш · отскок Энума',{bonus,toughness:2,extraCritDamage});afterAttack(a,true);}
      else return false;return true;
    }
    function sixthInit(){if(find('1509')?.s.eidolon>=2)enthusiasm(5);const e=find('1413');if(e){e.resource=1;energy(e,70);spawnMemory(e.id);}const ash=find('1504');if(ash){ash.ashCharge=2;ash.resource=2;ash.gluttony=0;}const mb=find('1507');if(mb)energyFloor(mb,data.characters[mb.id].max_sp*.75);}
    function fifthSkill(a){const id=a.id,p=params(id,'02'),target=focusFor(a),all=allTargets(),adj=all.slice(1,3);a.actionKind='skill';if(G)G.beforeSkill(a);energy(a,id==='1402'?20:30);
      if(id==='1402'){const had=memo(id).active,m=spawnMemory(id);heal(m.unit,memoStat(m).hp*.5,a);if(!had)a.distance=0;record(a,'Аглая · призыв/лечение Швеи');}
      else if(id==='1407'){const enhanced=memo(id).active;if(copying!==a)for(const ally of livingAllies())if(ally!==memo(id).unit)loseHP(ally,ally.currentHP*(enhanced?.4:.3));if(enhanced){beginJointAttack(memo(id));if(a.castE2Ready&&!copying){a.castE2Ready=false;a.resource=Math.min(34000,a.resource+10200);record(a,'Кастория E2 · Новое цветение');}hit(a,0,all,'Костяной коготь · Кастория',{castoriceJoint:true,baseDamage:stat(a).hp*params(id,'09')[1],toughness:10});afterAttack(a);const m=memo(id);if(m.active){beginJointMemoryHalf(m);memoHit(m,0,all,'совместная атака',{baseDamage:stat(a).hp*params(id,'09')[2],toughness:10});afterAttack(a,false,'memo');}}else{hit(a,0,[0],'Кастория · навык',{baseDamage:stat(a).hp*p[1],toughness:20});if(adj.length)hit(a,0,adj,'Кастория · соседние цели',{baseDamage:stat(a).hp*p[2],toughness:10});afterAttack(a);}}
      else if(id==='1409'){const m=spawnMemory(id);for(const ally of livingAllies()){cleanse(ally,a);heal(ally,stat(a).hp*p[ally===m.unit?2:0]+p[ally===m.unit?3:1],a);}record(a,'Гиацина · лечение навыком');settleMemories();if(a.rainUntil>a.turn)icaTurn();}
      else if(id==='1408'){if(!copying)phainonGain(2);hit(a,p[0],[0],'Фаенон · навык',{toughness:20});if(adj.length)hit(a,p[1],adj,'Фаенон · соседние цели',{toughness:10});afterAttack(a);}
      else if(id==='8001'){hit(a,p[0],[0],'Первопроходец · Похоронный хоум-ран',{toughness:20,bonus:.25});if(adj.length)hit(a,p[0],adj,'Первопроходец · соседние цели навыка',{toughness:10});afterAttack(a);}
      else if(id==='8003'){a.magma=Math.min(8,(a.magma||0)+1);a.amberUntil=a.turn+1;for(const ally of livingAllies())ally.amberTeamUntil=ally.turn+1;for(const i of all)if(chanceOf('trailblazer-taunt',effectChance(a,1,i))){dummies[i].tauntUntil=dummies[i].turn+1;debuffApplied(a,i);}trailShield(a);record(a,'Вечно горящий янтарь');}
      else if(id==='1001'){cleanse(target,a);const [ratio,duration,,flat]=params(id,'02');giveShield(target,'marchShield',{amount:(stat(a).def*ratio+flat)*shieldScale(a),expires:target.turn+duration+1,skill:true,source:a.id});finalHealing(target,a);targetedRelics(a,target);assist(target,a);phainonTarget(target,a,true);record(a,'Март 7 · щит → '+data.characters[target.id].name);}
      else if(id==='1008'){const [cost,damage]=params(id,'02');loseHP(a,stat(a).hp*cost);hit(a,damage,[0],'Арлан · навык без SP',{toughness:20,bonus:a.s.eidolon>=1&&a.currentHP<=stat(a).hp*.5?.1:0});afterAttack(a);}
      else if(id==='1110'){const old=stat(target).hp;const p=params(id,'02'),hp=stat(a).hp;buff(target,id,'survival',{flatHP:hp*(p[0]+(a.s.eidolon>=6?.06:0))+p[1],effectRes:a.s.eidolon>=6?.3:0},p[2]);if(a.s.eidolon>=4)buff(target,id,'lynxE4',{flatAtk:hp*.03},1);addHP(target,Math.max(0,stat(target).hp-old));heal(target,hp*p[3]+p[4],a);target.lynxHot={owner:id,expires:target.turn+3};targetedRelics(a,target);assist(target,a);record(a,'Реакция выживания → '+data.characters[target.id].name);}
      else if(id==='1312'){a.mishaHits=Math.min(10,(a.mishaHits||3)+1);a.resource=a.mishaHits;const p=params(id,'02');if(a.mishaRefund&&!copying){a.mishaRefund=false;gainSP(1,'refund',a);}hit(a,p[0],[0],'Миша · навык',{toughness:20});if(adj.length)hit(a,p[1],adj,'Миша · соседние цели',{toughness:10});afterAttack(a);}
    }
    function shieldScale(owner){return 1+(G?.has(owner,'103',4)?.2:0)+(G?.has(owner,'128')?.1:0)+(G?.has(owner,'128',4)?.12:0);}
    function trailShield(a){const p=params(a.id,'04'),amount=(stat(a).def*(p[0]+(a.s.eidolon>=2?.02:0))+p[3]+(a.s.eidolon>=2?27:0))*shieldScale(a);for(const ally of actors){giveShield(ally,'trailShield',{amount,expires:ally.turn+2,source:a.id});finalHealing(ally,a);phainonTarget(ally,a,true);}record(a,'Первопроходец · щит команды');}
    function aglaeaJointBonus(a,speed){return a.s.eidolon<6?0:speed>320?.6:speed>240?.3:speed>160?.1:0;}
    function fifthRegular(a){const id=a.id;if(!['1402','1407','1409','1408','8001','8003','1001','1008','1110','1312'].includes(id))return false;const target=focusFor(a);let use=a.s.policy!=='basic'&&(sp>0||['1407','1008'].includes(id));
      if(id==='1402')use=use&&!(a.supremeUntil>now)&&(a.s.policy==='skill'||!memo(id).active);
      if(id==='1409')use=use&&(a.s.policy==='skill'||!memo(id).active||a.rainUntil>a.turn||actors.some(b=>b.currentHP<stat(b).hp*.8));
      if(id==='1001')use=use&&(a.s.policy==='skill'||!(target.marchShield?.expires>target.turn));
      if(id==='1110')use=use&&(a.s.policy==='skill'||actors.some(b=>b.currentHP<stat(b).hp*.7));
      if(id==='8003')use=use&&a.s.policy==='skill';
      if(id==='8003'&&activeShields(a).length){energy(a,5);buff(a,id,'trailATK',{atk:.15},1);}
      if(use){spendSP(['1407','1008'].includes(id)?'free':'sp');coup(a,()=>fifthSkill(a),false,id==='1407'&&memo(id).active?'09':'02');fifthSkill(a);if(G)finishSkill(a);return true;}
      a.actionKind='basic';const ag=id==='1402'&&a.supremeUntil>now&&memo(id).active,fire=id==='8003'&&((a.magma||0)>=4||a.freeMagma);if(!ag)gainSP(1,'basic',a);energy(a,20);
      if(ag){const m=memo(id);beginJointAttack(m);const p=data.character_skills['140208'].params[a.s.eidolon>=3?6:5],bonus=aglaeaJointBonus(a,stat(a).speed);dummies[0].stitch=true;hit(a,p[0],[0],'Тысячекратный поцелуй · Аглая',{toughness:10,bonus});if(dummies.length>1)hit(a,p[1],allTargets().slice(1,3),'Аглая · соседние цели',{toughness:5,bonus});hit(a,.3,[0],'Связующая нить',{kind:'additional'});energy(a,10);afterAttack(a,false,'basic');beginJointMemoryHalf(m);memoHit(m,p[2],[0],'совместная базовая',{toughness:10,bonus:aglaeaJointBonus(a,memoSpeed(memo(id)))});if(dummies.length>1)memoHit(memo(id),p[3],allTargets().slice(1,3),'соседние цели',{toughness:5,bonus:aglaeaJointBonus(a,memoSpeed(memo(id)))});memo(id).stacks=Math.min(a.s.eidolon>=4?7:6,memo(id).stacks+1);afterAttack(a,false,'memo');}
      else{const hp=['1407','1409','1110'].includes(id),co=hp?.5:fire?data.character_skills['800308'].params[a.s.eidolon>=5?6:5][0]:['1001','1008','1312','8001','8003'].includes(id)?params(id,'01')[0]:1;hit(a,hp?0:co,[0],'Базовая атака',{baseDamage:hp?stat(a).hp*(id==='1110'?params(id,'01')[0]:.5):undefined,toughness:fire?20:10});if(id==='8003'&&a.s.eidolon>=1)hit(a,0,[0],'Первопроходец E1 · огненный урон',{kind:'additional',baseDamage:stat(a).def*(fire?.5:.25),toughness:0});if(fire){if(a.s.eidolon>=6)a.trailDefense=Math.min(3,(a.trailDefense||0)+1);if(!a.freeMagma)a.magma-=4;a.freeMagma=false;if(dummies.length>1)hit(a,data.character_skills['800308'].params[a.s.eidolon>=5?6:5][1],allTargets().slice(1,3),'Первопроходец · усиленная соседняя атака',{toughness:10});heal(a,stat(a).hp*.05);}else if(id==='8003')a.magma=Math.min(8,(a.magma||0)+1);if(id==='1402'&&memo(id).active){dummies[0].stitch=true;hit(a,.3,[0],'Связующая нить',{kind:'additional'});energy(a,10);}afterAttack(a,false,'basic');}
      if(id==='8003')trailShield(a);if(id==='1409'&&a.rainUntil>a.turn)icaTurn();if(G)G.afterBasic(a);return true;
    }
    function fifthUlt(a){const id=a.id,all=allTargets();
      if(id==='1402'){spawnMemory(id);memo(id).unit.currentHP=memoStat(memo(id)).hp;a.supremeUntil=now+100;a.distance=0;record(a,'Высшая форма · отсчёт SPD 100');}
      else if(id==='1407'){const overflow=Math.max(0,a.resource-34000)/34000*100;a.resource=0;const m=spawnMemory(id);if(a.s.eidolon>=2){m.burningWill=2;a.distance=0;a.castE2Ready=true;}if(a.ode==='castorice')m.odeEndBonus=.0024*overflow+(dummies.length<=2?.0048:0);record(a,'Новое цветение · Крылья Смерти');}
      else if(id==='1409'){const m=spawnMemory(id),old=livingAllies().map(b=>[b,stat(b).hp]);a.rainUntil=a.turn+3;for(const [b,hp] of old)addHP(b,Math.max(0,stat(b).hp-hp));for(const ally of livingAllies()){cleanse(ally,a);heal(ally,stat(a).hp*params(id,'03')[ally===m.unit?5:0]+params(id,'03')[ally===m.unit?6:1],a);}record(a,'После дождя · командный HP');settleMemories();icaTurn();}
      else if(id==='1408'){if(turnOwner&&turnOwner!==a)for(const b of turnOwner.buffs)b.expires++;const hp=stat(a).hp;a.resource-=12;a.phainonFormHP=0;if(a.ode==='phainon')a.odeFlameCD=Math.min(.72,Math.max(0,a.resource+12-12)*.12);form.active=true;form.turns=0;form.actions=0;form.extra=false;form.scourge=4;form.distance=0;a.phainonFormHP=hp*2.7;addHP(a,a.phainonFormHP);record(a,'Каослана · союзники покидают поле');}
      else if(id==='8001'){hit(a,params(id,'03')[all.length===1?0:1],[0],'Прорыв · основной удар',{toughness:30,bonus:all.length>1?.25:0});if(all.length>1)hit(a,params(id,'03')[2],all.slice(1,3),'Прорыв · соседние цели',{toughness:20});afterAttack(a,true);}
      else if(id==='8003'){const s=stat(a);hit(a,0,all,'Пылающее копьё',{baseDamage:s.atk*params(id,'03')[0]+s.def*params(id,'03')[1],toughness:20});if(a.s.eidolon>=6)a.trailDefense=Math.min(3,(a.trailDefense||0)+1);a.freeMagma=true;trailShield(a);afterAttack(a,true);}
      else if(id==='1001'){const [damage,chance,,freeze]=params(id,'03');hit(a,damage,all,'Ледниковый каскад',{toughness:20});for(const i of all)if(chanceOf('march-freeze',effectChance(a,chance+.15,i,'freeze'))){dummies[i].freeze={owner:id,coefficient:freeze};if(a.s.eidolon>=1)energy(a,6);debuffApplied(a,i);}afterAttack(a,true);}
      else if(id==='1008'){const [damage,adjacent]=params(id,'03'),boost=a.s.eidolon>=6&&a.currentHP<=stat(a).hp*.5;hit(a,damage,[0],'Арлан · ульта',{toughness:20,bonus:boost?.2:0});if(all.length>1)hit(a,boost?damage:adjacent,all.slice(1,3),'Арлан · соседние цели ульты',{toughness:20,bonus:boost?.2:0});afterAttack(a,true);}
      else if(id==='1110'){for(const ally of livingAllies()){cleanse(ally,a);heal(ally,stat(a).hp*params(id,'03')[1]+params(id,'03')[2],a);ally.lynxHot={owner:id,expires:ally.turn+3};phainonTarget(ally,a,true);}record(a,'Рысь · ульта и периодическое лечение');}
      else if(id==='1312'){const p=params(id,'03'),count=(a.mishaHits||3)+(a.s.eidolon>=1?Math.min(5,all.length):0);if(a.s.eidolon>=6){a.mishaRefund=true;buff(a,id,'mishaE6',{damage:.3},1);}buff(a,id,'mishaEHR',{effectHit:.6},1);for(let n=0;n<count;n++){const i=n?pick('misha-bounce',all.length):0;if(a.s.eidolon>=2&&chanceOf('misha-e2',effectChance(a,.24,i))){applyDefenseDebuff(a,i,'mishaDefUntil',3);}if(chanceOf('misha-freeze',effectChance(a,n?p[2]:1,i,'freeze'))){dummies[i].freeze={owner:id,coefficient:p[3]};debuffApplied(a,i);}hit(a,p[1]+(a.s.eidolon>=4?.06:0),[i],'Миша · удар ульты '+(n+1),{toughness:n?5:10,extraCritDamage:dummies[i].freeze?.3:0});}a.buffs=a.buffs.filter(b=>b.key!=='mishaEHR');a.mishaHits=3;a.resource=3;afterAttack(a,true);}
      else return false;return true;
    }
    function phainonPowered(a,basic=false){a.actionKind=basic?'basic':'skill';if(basic){form.scourge=Math.min(7,form.scourge+2+(a.s.eidolon>=4?4:0));const p=data.character_skills['140808'].params[a.s.eidolon>=3?6:5];hit(a,p[0],[0],'Каослана · усиленная базовая',{toughness:30});if(dummies.length>1)hit(a,p[1],allTargets().slice(1,3),'Каослана · соседние цели',{toughness:20});}else{const n=Math.min(4,form.scourge);if(!copying)form.scourge-=n;if(G)G.beforeSkill(a);const p=params(a.id,'11');let meteorDamage=0;for(let k=0;k<n*4;k++)meteorDamage+=hit(a,p[1],[randomTarget()],'Каослана · метеор',{toughness:2.5});if(n===4){const finish=hit(a,p[0]/dummies.length,allTargets(),'Каослана · завершение навыка',{toughness:20});if(!copying&&a.s.eidolon>=2){form.extra=true;form.distance=0;record(a,'Фаенон E2 · дополнительный ход');}if(a.s.eidolon>=6)trueHit(a,(finish+meteorDamage)*.36,[0],'Фаенон E6 · истинный урон');}}afterAttack(a,false,a.actionKind);if(G){if(basic)G.afterBasic(a);else finishSkill(a);}}
    function phainonTurn(){const a=find('1408');beginAction(a);form.actions++;if(form.extra)form.extra=false;else form.turns++;form.distance=10000/7;record(a,'Каослана · действие '+form.turns+'/8');if(a.ode==='phainon')loseHP(a,a.currentHP*.15);if(form.turns===8){a.actionKind='ultimate';hit(a,9.6/dummies.length,allTargets(),'Каослана · последний удар',{toughness:20});afterAttack(a,true);if(a.ode==='phainon'){form.turns=0;form.scourge=4;record(a,'Вечное горение · новые 8 действий');runUlts();return;}form.active=false;a.phainonAtkStacks=Math.min(2,(a.phainonAtkStacks||0)+1);a.resource=Math.min(a.s.eidolon>=6?Infinity:15,a.resource+3);a.currentHP=Math.min(a.currentHP,stat(a).hp);for(const b of actors)buff(b,'1408','phainonEnd',{speedPct:.15},1);record(a,'Каослана · союзники возвращаются');}else{const basic=form.scourge<4;if(!basic)coup(a,()=>phainonPowered(a),true,'11');phainonPowered(a,basic);heal(a,stat(a).hp*.2);}runUlts();}
    function dragonShield(owner,ratio,flat,only=null){const atk=stat(owner).atk,scale=shieldScale(owner),value=(atk*ratio+flat)*scale,cap=(atk*.2+400)*3*scale;for(const a of only?[only]:actors){const before=a.dragonShield?.expires>=a.turn?a.dragonShield.amount:0;giveShield(a,'dragonShield',{amount:Math.min(cap,before+value),expires:a.turn+3,source:owner.id});finalHealing(a,owner);assist(a,owner);}record(owner,'Щит Души дракона · '+value.toFixed(2));}
    function dragonTurn(){const a=find('1414');if(!present(a)||form.active||!dragon.active)return;dragon.acting=true;dragon.distance=10000;beginAction(a);record(a,'Душа дракона · ход, усилений '+dragon.enhanced);const p=params(a.id,'04'),shieldScale=dragon.enhanced>0&&a.s.eidolon>=2?2:1;dragonShield(a,p[0]*shieldScale,p[1]*shieldScale);const lowest=[...actors].sort((a,b)=>(a.dragonShield?.amount||0)+(a.avenShield?.amount||0)-(b.dragonShield?.amount||0)-(b.avenShield?.amount||0))[0];dragonShield(a,.05*shieldScale,100*shieldScale,lowest);if(dragon.enhanced>0){dragon.enhanced--;a.followups++;const bond=find(a.bondmate)||a;hit(a,.8,allTargets(),'Душа дракона · бонус-атака',{summon:'dragon',followup:true,toughness:20});hit(a,0,allTargets(),'Душа дракона · урон Соратника',{summon:'dragon',kind:'additional',element:data.characters[bond.id].element,baseDamage:stat(bond).atk*.8*shieldScale,toughness:0});hit(a,0,[0],'Душа дракона · Пик совершенства',{summon:'dragon',kind:'additional',element:data.characters[bond.id].element,baseDamage:stat(bond).atk*.4,toughness:0});if(a.odeEarth>0){a.odeEarth--;const shield=(bond.dragonShield?.amount||0)+(bond.avenShield?.amount||0)+(bond.shield?.amount||0);hit(a,0,allTargets(),'Ода земле · урон щита',{summon:'dragon',kind:'additional',element:data.characters[bond.id].element,baseDamage:shield*.8,toughness:0});}afterAttack(a,false,'followup');}dragon.acting=false;}
    function marchFollow(actor,master,target){
      const support=['Shaman','Warlock','Knight','Priest'].includes(data.characters[master.id].path);
      actor.followups++;beginAction(actor);hit(actor,.6,[target],'Март 7 E2 · бонус-атака',{followup:true,toughness:support?10:5});
      if(!support)hit(actor,params(actor.id,'02')[1],[target],'Март 7 · урон Учителя',{kind:'additional',element:data.characters[master.id].element,toughness:0});
      marchGain(actor);afterAttack(actor,false,'followup');
    }
    function marchGain(actor,n=1){const before=actor.marchCharge||0;actor.marchCharge=Math.min(10,before+n);actor.resource=actor.marchCharge;if(before<7&&actor.marchCharge>=7){energy(actor,5);actor.distance=0;record(actor,'Март 7 · продвижение 100%');}}
    function mydeiState(){const a=find('1404');if(!a||a.defeated||copying===a||a.mydeiActing)return;if(!a.vendetta&&(a.mydeiCharge||0)>=100){queueTriggered('mydeiTransform',a,()=>{if(a.vendetta||(a.mydeiCharge||0)<100)return;beginAction(a);a.mydeiCharge-=100;a.vendettaHP=stat(a).hp*.5;a.vendetta=true;addHP(a,a.vendettaHP);heal(a,stat(a).hp*.25);a.distance=0;record(a,'Кровная месть · продвижение 100%');mydeiState();},{unique:true});}a.resource=a.mydeiCharge||0;if(a.vendetta&&a.mydeiCharge>=(a.s.eidolon>=6?100:150)){queueTriggered('mydeiGodslayer',a,()=>{if(!a.vendetta||a.mydeiCharge<(a.s.eidolon>=6?100:150))return;a.mydeiActing=true;beginAction(a);a.actionKind='skill';record(a,'Мидей · дополнительное действие');coup(a,()=>batchSkill(a,true),false,'11');batchSkill(a,true);if(G)finishSkill(a);a.mydeiActing=false;},{unique:true});}}
    function batchSkill(actor,god=false,opening=false){const id=actor.id,target=focusFor(actor),adj=allTargets().slice(1,3);actor.actionKind='skill';if(G)G.beforeSkill(actor);if(!opening)energy(actor,god?10:30);
      if(id==='1014'){buff(actor,id,'saberSkill',{critDamage:.5},2);const n=actor.resonance||0,full=n>0&&actor.energy+(copying===actor?30*stat(actor).energyRegen:0)+n*8>=360,p=params(id,'02'),extra=full?n*p[3]:0,bonus=full&&actor.s.eidolon>=2?n*.07:0;hit(actor,p[0]+extra,[0],'Сэйбер · навык',{toughness:20,bonus});if(adj.length)hit(actor,p[1]+extra,adj,'Сэйбер · соседние цели',{toughness:10,bonus});if(full){energy(actor,n*8,'fixed');actor.resonance=0;actor.resource=0;if(actor.manaBurst&&!copying){actor.manaBurst=false;gainSP(1,'refund',actor);actor.distance=0;record(actor,'Вспышка маны · продвижение 100%');}}else resonance(actor,3);if(actor.s.eidolon>=1&&!copying)resonance(actor,1);afterAttack(actor);}
      else if(id==='1015'){hit(actor,params(id,'02')[0],[0],'Арчер · навык '+((actor.circuit||0)+1),{toughness:20,bonus:Math.min(actor.s.eidolon>=6?3:2,actor.circuit||0)});if(!copying)actor.circuit=(actor.circuit||0)+1;afterAttack(actor);}
      else if(id==='1404'){if(god){if(!copying)actor.mydeiCharge-=actor.s.eidolon>=6?100:150;}else loseHP(actor,actor.currentHP*(actor.vendetta?.35:.5));const hp=stat(actor).hp,p=god?params(id,'11'):actor.vendetta?params(id,'09'):params(id,'02');hit(actor,0,god&&actor.s.eidolon>=1?allTargets():[0],god?'Убить бога, чтобы стать богом':actor.vendetta?'Убить царя, чтобы стать царём':'Мидей · навык',{baseDamage:hp*(p[0]+(god&&actor.s.eidolon>=1?.3:0)),toughness:god?30:20});if(adj.length&&!(god&&actor.s.eidolon>=1))hit(actor,0,adj,'Мидей · соседние цели',{baseDamage:hp*p[1],toughness:god?20:10});actor.resource=actor.mydeiCharge||0;afterAttack(actor);}
      else if(id==='1412'){if(actor.merit!==target.id){actor.cCharge=0;actor.merit=target.id;}actor.meritOwnAtk=stat(actor,true).atk;cCharge(actor,1);for(const a of new Set([actor,target]))buff(a,id,'cerydraSpeed',{speed:20},3);if(actor.s.eidolon>=1)energy(target,2,'ally-fixed',actor);targetedRelics(actor,target);assist(target,actor);record(actor,'Боевые заслуги → '+data.characters[target.id].name);}
      else if(id==='1414'){actor.bondOwnAtk=stat(actor,true).atk;actor.bondmate=target.id;dragon.active=true;actor.dragonActive=true;targetedRelics(actor,target);dragonShield(actor,params(id,'02')[0],params(id,'02')[1]);record(actor,'Соратник → '+data.characters[target.id].name);}
      else if(id==='1207'){actor.bow=2;actor.bowCrit=false;actor.bowAcquiredTurn=actor.turn;for(const a of actors)assist(a,actor);record(actor,'Ревущая тетива · 2 уровня');}
      else if(id==='1215'){actor.burden=0;actor.burdenHits=0;actor.burdenRefunds=0;if(actor.s.eidolon>=2)buff(actor,id,'hanyaE2',{speedPct:.2},1);hit(actor,params(id,'02')[0],[0],'Ханья · Ноша',{toughness:20});afterAttack(actor);}
      else if(id==='1223'){const target=enemyFor(actor);actor.prey=target;actor.mozeCharge=9;actor.mozeSpent=0;actor.departed=true;actor.resource=9;debuffApplied(actor,target);record(actor,'Отсутствие · 9 зарядов');hit(actor,params(id,'02')[0],[target],'Моцзэ · навык',{toughness:20});if(actor.departed)hit(actor,params(id,'04')[0],[target],'Моцзэ · дополнительный урон',{kind:'additional',toughness:0});afterAttack(actor);}
      else if(id==='1224'){if(actor.master!==target.id){for(const a of actors)a.buffs=a.buffs.filter(b=>b.source!==id||b.key!=='marchMasterSpeed');actor.master=target.id;}buff(target,id,'marchMasterSpeed',{speedPct:params(id,'02')[0]},100000);targetedRelics(actor,target);assist(target,actor);record(actor,'Учитель → '+data.characters[target.id].name);}
    }
    function batchRegular(actor,extra=false){const id=actor.id;if(!['1014','1015','1404','1412','1414','1201','1207','1215','1223','1224'].includes(id))return false;
      const target=focusFor(actor);let use=actor.s.policy!=='basic'&&sp>=(id==='1015'?2:1);
      if(id==='1014'&&actor.saberEnhanced)use=false;
      if(id==='1404'&&actor.vendetta)use=true;
      if(id==='1412'&&actor.s.policy!=='skill')use=use&&(!actor.merit||!target.buffs.some(b=>b.source===id&&b.key==='cerydraSpeed'&&b.expires>target.turn));
      if(id==='1414'&&actor.s.policy!=='skill')use=use&&(!actor.bondmate||actors.some(a=>!(a.dragonShield?.expires>a.turn)));
      if(id==='1207'&&actor.s.policy!=='skill')use=use&&!(actor.bow>0);
      if(id==='1215'&&actor.s.policy!=='skill')use=use&&actor.burden===undefined;
      if(id==='1223')use=use&&actors.some(ally=>ally!==actor&&!ally.defeated&&!ally.departed);
      if(id==='1224')use=use&&actors.length>1&&!(actor.marchCharge>=7)&&(actor.s.policy==='skill'||!actor.master);
      if(id==='1201'){
        let draws=0,autarky=false;while(use&&!actor.kong&&sp>0&&draws<20){beginAction(actor);actor.actionKind='skill';spendSP();if(G)G.beforeSkill(actor);if(!actor.qFirst){actor.qFirst=true;gainSP(1,'refund',actor);}drawTile(actor,2);if(actor.s.eidolon>=4&&!autarky&&chanceOf('qingque-autarky',.24))autarky=true;draws++;cerydraAction(actor);yukongAction(actor);if(G)finishSkill(actor);record(actor,'Цинцюэ · добор '+actor.tiles.join(''));}actor.qDraws=Math.min(4,draws);
        if(draws)beginAction(actor);actor.actionKind='basic';const enhanced=actor.kong,[main,side]=enhanced?data.character_skills['120108'].params[actor.s.eidolon>=5?6:5]:params(id,'01'),bonus=actor.qDraws*(.38+params(id,'02')[1]-data.character_skills['120102'].params[9][1]);if(enhanced){if(actor.s.eidolon>=6)gainSP();energy(actor,20);hit(actor,main,[0],'Вишенка на торте!',{toughness:20,bonus});if(dummies.length>1)hit(actor,side,allTargets().slice(1,3),'Цинцюэ · соседние цели',{toughness:10,bonus});actor.tiles=[];actor.kong=false;buff(actor,id,'qingqueSpeed',{speedPct:.1},1);}else{gainSP();energy(actor,20);hit(actor,main,[0],'Базовая Цинцюэ',{toughness:10,bonus});const counts=[0,0,0];for(const t of actor.tiles||[])counts[t]++;if(actor.tiles?.length){const least=Math.min(...actor.tiles.map(t=>counts[t]));actor.tiles.splice(actor.tiles.findIndex(t=>counts[t]===least),1);}}afterAttack(actor,false,'basic');if(G)G.afterBasic(actor);if(autarky){actor.followups++;beginAction(actor);if(G)G.followupStart(actor,actors);hit(actor,main,[0],'Цинцюэ E4 · Независимость',{followup:true,group:true,toughness:enhanced?20:10,bonus});if(enhanced&&dummies.length>1)hit(actor,side,allTargets().slice(1,3),'Независимость · соседние цели',{followup:true,group:true,toughness:10,bonus});if(G)G.followupEnd(actor);afterAttack(actor,false,'followup');}return true;
      }
      if(id==='1015'&&use){actor.circuit=0;for(let n=0;n<5&&sp>=2&&!form.active;n++){actor.archerActiveUses=n+1;if(n)beginAction(actor);spendSP();spendSP();coup(actor,()=>batchSkill(actor));batchSkill(actor);if(actor.s.eidolon>=1&&n===2){gainSP(2,'refund',actor);record(actor,'Арчер E1 · восстановлено 2 SP');}if(G)finishSkill(actor);runUlts();}actor.circuit=0;return true;}
      if(use){spendSP(id==='1404'&&actor.vendetta?'free':'sp');coup(actor,()=>batchSkill(actor),false,id==='1404'&&actor.vendetta?'09':'02');batchSkill(actor);if(G)finishSkill(actor);return true;}
      actor.actionKind='basic';const saber=id==='1014'&&actor.saberEnhanced,march=id==='1224'&&actor.marchCharge>=7;
      if(!march)gainSP(1,'basic',actor);energy(actor,saber||march?30:20);
      if(id==='1014'&&actor.s.eidolon>=1)resonance(actor,1);
      if(saber){const [damage,,two,one]=data.character_skills['101408'].params[actor.s.eidolon>=3?6:5];const living=allTargets();resonance(actor,2);actor.saberEnhanced=false;actor.manaBurst=true;hit(actor,damage,living,'Отпущенный золотой скипетр',{toughness:20});if(living.length<=2)hit(actor,living.length===1?one:two,allTargets(),'Золотой скипетр · дополнительный урон',{kind:'additional'});}
      else if(march){actor.marchCharge-=7;actor.resource=actor.marchCharge;let count=3+(actor.marchUlt?2:0),chance=actor.marchUlt?.8:.6;for(let n=0;n<3&&chanceOf('march-enhanced-hits',chance);n++)count++;const [damage]=data.character_skills['122408'].params[actor.s.eidolon>=3?6:5],extraCritDamage=actor.marchUlt&&actor.s.eidolon>=6?.5:0,master=find(actor.master),support=master&&['Shaman','Warlock','Knight','Priest'].includes(data.characters[master.id].path);for(let n=0;n<count;n++){hit(actor,damage,[0],'Март 7 · усиленный удар',{toughness:5*(support?2:1),bonus:.8,extraCritDamage});if(master&&!support)hit(actor,.2,[0],'Март 7 · урон Учителя',{kind:'additional',element:data.characters[master.id].element,bonus:.8});}actor.marchUlt=false;if(master)buff(master,id,'marchGift',{critDamage:.6,breakEffect:.36},2);record(actor,'Март 7 · '+count+' усиленных ударов');}
      else{const yuk=id==='1207'&&actor.turn>=(actor.yukongReady||0),master=id==='1224'?find(actor.master):null,support=master&&['Shaman','Warlock','Knight','Priest'].includes(data.characters[master.id].path);hit(actor,id==='1404'?0:['1014','1015','1207','1215','1223','1224'].includes(id)?params(id,'01')[0]:1,[0],'Базовая атака',{toughness:yuk||support?20:10,baseDamage:id==='1404'?stat(actor).hp*.5:undefined});if(yuk){hit(actor,params(id,'04')[0],[0],'Семь слоёв Юйкун',{kind:'additional'});actor.yukongReady=actor.turn+2;}if(id==='1224'){marchGain(actor);if(master&&!support)hit(actor,.2,[0],'Март 7 · урон Учителя',{kind:'additional',element:data.characters[master.id].element});}}
      afterAttack(actor,false,'basic');if(G)G.afterBasic(actor);return true;
    }
    function batchUlt(actor){const id=actor.id,all=allTargets();
      if(id==='1014'){const [damage,bounce,count]=params(id,'03'),s=stat(actor),bonus=actor.s.eidolon>=1?.6:0;if(actor.s.eidolon>=6){s.resPen+=.2;if((actor.ults-1)%3===0)energy(actor,300,'fixed');}hit(actor,damage,all,'Экскалибур',{toughness:20,statSnapshot:s,bonus});for(let n=0;n<count;n++)hit(actor,bounce,[randomTarget()],'Экскалибур · отскок',{toughness:4,statSnapshot:s,bonus});actor.saberEnhanced=true;afterAttack(actor,true);}
      else if(id==='1015'){actor.archerCharge=Math.min(4,(actor.archerCharge||0)+2);actor.resource=actor.archerCharge;if(actor.s.eidolon>=2){dummies[0].archerQuantumUntil=dummies[0].turn+2;debuffApplied(actor,0);}hit(actor,params(id,'03')[0],[0],'Ульта Арчера',{toughness:30,bonus:actor.s.eidolon>=4?1.5:0});afterAttack(actor,true);}
      else if(id==='1404'){heal(actor,stat(actor).hp*.2);actor.mydeiCharge=Math.min(200,(actor.mydeiCharge||0)+20);hit(actor,0,[0],'Ульта Мидея',{baseDamage:stat(actor).hp*params(id,'03')[0],toughness:20});if(all.length>1)hit(actor,0,all.slice(1,3),'Ульта Мидея · соседние цели',{baseDamage:stat(actor).hp*params(id,'03')[1],toughness:20});for(const i of all.slice(0,3))dummies[i].tauntUntil=dummies[i].turn+2;debuffApplied(actor);afterAttack(actor,true);}
      else if(id==='1412'){if(!actor.merit){actor.merit=actors[0].id;actor.meritOwnAtk=stat(actor,true).atk;}cCharge(actor,2);actor.cExtra=0;hit(actor,params(id,'03')[0]+(actor.s.eidolon>=4?2.4:0),all,'Ульта Керидры',{toughness:20});afterAttack(actor,true);}
      else if(id==='1414'){const p=params(id,'03'),bond=find(actor.bondmate);dragon.enhanced=p[2]+(actor.s.eidolon>=2?2:0);if(actor.s.eidolon>=2&&dragon.active)dragon.distance=0;if(actor.s.eidolon>=1){gainSP();if(bond)buff(bond,id,'dan1414E1',{resPen:.18},3);}hit(actor,p[0],all,'Ульта Освободителя Пустошей',{toughness:20});dragonShield(actor,p[3],p[4]);if(actor.s.eidolon>=6&&bond)hit(bond,3.3,all,'Освободитель Пустошей E6 · урон Соратника',{kind:'additional',toughness:0});afterAttack(actor,true);}
      else if(id==='1201'){hit(actor,params(id,'03')[0],all,'Ульта Цинцюэ',{toughness:20,bonus:actor.s.eidolon>=1?.1:0});actor.tiles=[0,0,0,0];actor.kong=true;afterAttack(actor,true);}
      else if(id==='1207'){actor.yukongCredits?.clear();if(actor.s.eidolon>=6){actor.bow=Math.min(2,(actor.bow||0)+1);actor.bowAcquiredTurn=actor.turn;}if(actor.bow>0)actor.bowCrit=true;hit(actor,params(id,'03')[0],[0],'Ульта Юйкун',{toughness:30});afterAttack(actor,true);}
      else if(id==='1215'){const target=focusFor(actor),[atk,duration,speed]=params(id,'03');buff(target,id,'hanyaUlt',{atk,speed:stat(actor).speed*speed},duration+(target===activeActor?1:0)+(actor.s.eidolon>=4?1:0));targetedRelics(actor,target);assist(target,actor);record(actor,'Ульта Ханьи → '+data.characters[target.id].name);}
      else if(id==='1223'){
        const target=actor.prey??enemyFor(actor);
        if(actor.s.eidolon>=4)buff(actor,id,'mozeE4',{damage:.3},2);
        hit(actor,params(id,'03')[0],[target],'Ульта Моцзэ',{followup:true,ultimate:true,toughness:30});
        afterAttack(actor,true,'followup');
        const living=allTargets();
        if(living.length)mozeFollow(actor,living.includes(target)?target:living[pick('moze-ultimate-target',living.length)]);
      }
      else if(id==='1224'){actor.marchUlt=true;hit(actor,params(id,'03')[0],[0],'Ульта Март 7',{toughness:30});afterAttack(actor,true);}
      else return false;return true;
    }
    function leavePrey(actor){
      actor.departed=false;actor.prey=undefined;actor.mozeCharge=0;actor.resource=0;actor.distance=8000;
      record(actor,'Отсутствие · окончание, продвижение 20%');
    }
    function mozeFollow(actor,target=actor.prey??enemyFor(actor)){
      if(!allTargets().includes(target))return;
      beginAction(actor);actor.followups++;energy(actor,10);
      if(actor.turn>=(actor.mozeSPReady||0)){gainSP();actor.mozeSPReady=actor.turn+1;}
      hit(actor,params(actor.id,'04')[2]+(actor.s.eidolon>=6?.25:0),[target],'Моцзэ · бонус-атака',{followup:true,toughness:10});
      afterAttack(actor,false,'followup');
    }
    function implanted(actor,targets){const a=find('1321');if(!a)return;buff(actor,a.id,'implantSpeed',{speedPct:.3},2);if(data.characters[actor.id].element==='Fire'){for(const i of targets)reduceToughness(actor,i,20/efficiency(actor));energy(actor,Math.min(.5,targets.length*.1)*data.characters[actor.id].max_sp,'percent');}}
    function sampoWind(actor,targets,baseChance){
      const [chance,damage,duration,maxStacks]=params(actor.id,'04');
      for(const i of targets)if(chanceOf('sampo-wind',effectChance(actor,baseChance??chance,i,'wind'))){
        const d=dummies[i];d.sampoStacks=Math.min(maxStacks,(d.sampoWind?d.sampoStacks||0:0)+1);
        setDot(d,'sampoWind',{owner:actor.id,expires:d.turn+duration+1,coefficient:(damage+(actor.s.eidolon>=6?.15:0))*d.sampoStacks});debuffApplied(actor,i);
      }
    }
    function lukaGain(actor,n){
      const before=actor.will||0;
      actor.will=Math.min(4,before+n);
      if(actor.s.eidolon>=4)actor.lukaE4=Math.min(4,(actor.lukaE4||0)+n);
      energy(actor,3*(actor.will-before));
    }
    function sushangSpeed(actor){
      const [speedPct,duration]=params(actor.id,'04');
      const previous=actor.buffs.find(b=>b.key==='sushangSpeed'&&b.expires>=actor.turn)?.values.speedPct||0;
      buff(actor,actor.id,'sushangSpeed',{speedPct:Math.min(previous+speedPct,speedPct*(actor.s.eidolon>=6?2:1))},duration);
    }
    function breakRegular(actor){
      if(!['1310','1315','1317','1321','8005','1301','1214','1111','1206','1108'].includes(actor.id))return false;
      const id=actor.id,all=allTargets(),adj=all.slice(1,3),target=focusFor(actor);let useSkill=actor.s.policy!=='basic'&&sp>0;
      if(id==='1321'&&actor.s.policy!=='skill')useSkill=useSkill&&!(actor.dahliaUntil>actor.turn);
      if(id==='1301'&&actor.s.policy!=='skill')useSkill=useSkill&&actors.some(a=>a.currentHP<stat(a).hp*.6);
      if(id==='1111'&&actor.s.eidolon>=1&&dotTypes(0).has('bleed'))buff(actor,id,'lukaE1',{damage:.15},2);
      if(id==='1111'&&actor.s.policy!=='skill')useSkill=useSkill&&!(actor.will>=2)&&!dummies[0].lukaBleed;
      if(id==='8005'&&actor.s.policy!=='skill')useSkill=useSkill&&sp>=2;
      if(id==='1317'&&actor.ink>0)useSkill=false;
      if(id==='1315'){
        if(actor.s.policy!=='basic'&&!(actor.duelUntil>actor.turn)&&sp>0){spendSP();if(actor.boothillTechnique){actor.boothillTechnique=false;implantWeakness(0,'Physical',2);}actor.duelUntil=actor.turn+2;dummies[0].tauntUntil=dummies[0].turn+2;debuffApplied(actor);record(actor,'Дуэль · без завершения хода');}
        useSkill=false;
      }
      const freeFireflySkill=id==='1310'&&actor.combustionUntil>now&&actor.s.eidolon>=1;
      if(freeFireflySkill&&actor.s.policy!=='basic')useSkill=true;
      actor.actionKind=useSkill?'skill':'basic';if(useSkill){coup(actor,()=>breakRegular(actor),true,id==='1310'&&actor.combustionUntil>now?'09':'02');spendSP(freeFireflySkill?'free':'sp');if(G)G.beforeSkill(actor);}else if(!(id==='1315'&&actor.duelUntil>actor.turn)&&!(id==='1317'&&actor.ink>0))gainSP(1,'basic',actor);
      if(id==='1310'&&actor.combustionUntil>now){
        const be=Math.min(3.6,breakValue(actor));actor.fireflyEnhanced=true;actor.fireflySkill=useSkill;
        if(useSkill){
          const p=data.character_skills['131009'].params[actor.s.eidolon>=3?11:9];
          heal(actor,stat(actor).hp*p[2]);
          implantWeakness(0,'Fire',p[3]);
          if(actor.s.novaflare)for(const i of adj)implantWeakness(i,'Fire',p[3]);
          hit(actor,p[0]+p[4]*be,[0],'Светлячок · усиленный навык',{toughness:30});
          if(adj.length)hit(actor,p[1]+p[5]*be,adj,'Светлячок · соседние цели',{toughness:15,weaknessRatio:actor.s.novaflare?0:.55});
          implanted(actor,[0]);
        }else{
          const [damage,restore]=data.character_skills['131008'].params[actor.s.eidolon>=3?6:5];
          heal(actor,stat(actor).hp*restore);
          hit(actor,damage,[0],'Светлячок · усиленная базовая',{toughness:15,weaknessRatio:actor.s.novaflare?0:.55});
        }
        actor.fireflyEnhanced=false;
      }else if(id==='1317'&&actor.ink>0){
        const level=actor.s.eidolon>=5?6:5,[direct,splash]=data.character_skills['131708'].params[level];
        for(let n=0;n<2;n++){
          hit(actor,direct,[0],'Раппа · лепестки '+(n+1),{toughness:actor.s.eidolon>=2?15:10,weaknessRatio:.5});
          if(adj.length)hit(actor,splash,adj,'Раппа · соседние лепестки',{toughness:5,weaknessRatio:.5});
        }
        hit(actor,data.character_skills['131712'].params[level][0],all,'Раппа · третий удар',{toughness:5,weaknessRatio:.5});
        const charges=actor.rappaCharges||0;actor.rappaCharges=actor.s.eidolon>=6?5:0;
        for(const i of allTargets()){
          reduceToughness(actor,i,2+charges,{ignoreWeakness:true});
          breakDamage(actor,i,params(id,'04')[2]+params(id,'04')[4]*charges,'Imaginary','Раппа · брейк таланта');
        }
        afterAttack(actor);actor.ink--;
        if(!actor.ink&&actor.s.eidolon>=1)energy(actor,20);
        record(actor,'Цветные чернила · '+actor.ink);if(G)G.afterBasic(actor);return true;
      }else if(id==='1315'&&actor.duelUntil>actor.turn){
        const stacks=actor.pocket||0;energy(actor,30);hit(actor,data.character_skills['131508'].params[actor.s.eidolon>=3?6:5][0],[0],'Бутхилл · усиленная базовая',{toughness:20*(1+.5*stacks)});if(dummies[0].maxToughness&&dummies[0].toughness===0&&actor.pocket>0){const damage=params(id,'04')[actor.pocket-1];breakDamage(actor,0,damage,'Physical','Бутхилл · повторное пробитие',160);if(actor.s.eidolon>=6){breakDamage(actor,0,damage*.4,'Physical','Бутхилл E6 · дополнительное пробитие',160);if(adj.length)breakDamage(actor,adj[0],damage*.7,'Physical','Бутхилл E6 · соседнее пробитие',160);}}
      }else if(id==='1111'&&!useSkill&&actor.will>=2){
        actor.will-=2;energy(actor,20);
        const [direct,uppercut]=data.character_skills['111108'].params[actor.s.eidolon>=5?6:5];
        let directHits=0;
        for(let n=0;n<3;n++){
          hit(actor,direct,[0],'Лука · прямой удар',{toughness:2});directHits++;
          if(chanceOf('luka-extra-hit',.5)){hit(actor,direct,[0],'Лука · дополнительный удар',{toughness:0});directHits++;}
        }
        hit(actor,uppercut,[0],'Лука · апперкот',{toughness:4});
        const ratio=params(id,'04')[1]+(actor.s.eidolon>=6?.08*directHits:0);
        for(const entry of orderedDots(0)){
          if(boss&&dummies[0].hp<=0)break;
          if(!entry.types.includes('bleed'))continue;
          if(entry.break)breakTick(0,ratio,false,entry.element);
          else dotHit(0,entry.key,ratio,'Лука · подрыв Кровотечения',false,actor.id);
        }
      }else if(id==='1301'&&!useSkill&&actor.gallagherEnhanced){energy(actor,20);hit(actor,data.character_skills['130108'].params[actor.s.eidolon>=3?6:5][0],[0],'Галлахер · Нектарный блиц',{toughness:30});debuffApplied(actor);
      }else if(useSkill){
        if(id!=='1310')energy(actor,30);
        if(id==='1310'){const [damage,cost,restore]=params(id,'02');loseHP(actor,stat(actor).hp*cost);energy(actor,240*restore,'percent');hit(actor,damage,[0],'Светлячок · навык',{toughness:20});actor.distance=Math.max(0,actor.distance-2500);}
        if(id==='1317')hit(actor,params(id,'02')[0],all,'Раппа · навык',{toughness:10});
        if(id==='1321'){actor.dahliaUntil=actor.turn+3;hit(actor,params(id,'02')[0],all.slice(0,3),'Георгина · зона',{toughness:10});}
        if(id==='8005'){if(actor.s.eidolon>=1&&!actor.hmcRefund){actor.hmcRefund=true;gainSP(1,'refund',actor);record(actor,'Первопроходец E1 · восстановлено 1 SP');}const p=params(id,'02');for(let n=0;n<5+(actor.s.eidolon>=6?2:0);n++)hit(actor,p[0],[n?randomTarget():0],'Первопроходец · попадание '+(n+1),{toughness:n?5:10});}
        if(id==='1301'){const patient=[...actors].sort((a,b)=>a.currentHP/stat(a).hp-b.currentHP/stat(b).hp)[0];targetedRelics(actor,patient);heal(patient,params(id,'02')[0],actor);if(actor.s.eidolon>=2)buff(patient,id,'gallagherE2',{effectRes:.3},2);assist(patient,actor);}
        if(id==='1214'){const p=params(id,'02');hit(actor,p[0],[0],'Сюэи · навык',{toughness:20});if(adj.length)hit(actor,p[1],adj,'Сюэи · соседние цели',{toughness:10});}
        if(id==='1111'){const [damage,chance,,bleed,duration]=params(id,'02');dispelEnemy(actor,0);hit(actor,damage,[0],'Лука · навык',{toughness:20});if(chanceOf('luka-bleed',effectChance(actor,chance,0,'bleed'))){setDot(dummies[0],'lukaBleed',{owner:id,coefficient:bleed,expires:dummies[0].turn+duration});debuffApplied(actor);}lukaGain(actor,actor.s.eidolon>=2?2:1);}
        if(id==='1206'){const [damage,sword,chance]=params(id,'02'),alreadyBroken=dummies[0].maxToughness&&dummies[0].toughness===0;hit(actor,damage,[0],'Сушан · навык',{toughness:20});if(alreadyBroken&&actor.s.eidolon>=1)gainSP(1,'refund',actor);const broken=dummies[0].maxToughness&&dummies[0].toughness===0;if(broken||chanceOf('march-sword',chance)){hit(actor,sword,[0],'Стойка меча',{kind:'additional',bonus:Math.min(10,actor.swordStacks||0)*.025});actor.swordStacks=Math.min(10,(actor.swordStacks||0)+1);}if(actor.sushangUntil>=actor.turn)for(let n=0;n<2;n++)if(broken||chanceOf('march-sword-enhanced',chance)){hit(actor,sword*params(id,'03')[2],[0],'Стойка меча · дополнительная',{kind:'additional',bonus:Math.min(10,actor.swordStacks||0)*.025});actor.swordStacks=Math.min(10,(actor.swordStacks||0)+1);}}
        if(id==='1108'){
          const [bounces,damage]=params(id,'02');
          for(let n=0;n<=bounces+(actor.s.eidolon>=1?1:0);n++){
            const i=n?randomTarget():0,d=dummies[i];
            hit(actor,damage,[i],'Сампо · отскок',{toughness:n?5:10});
            if(actor.s.eidolon>=4&&d.sampoWind?.expires>=d.turn&&d.sampoStacks>=5)dotHit(i,'sampoWind',.08,'Сампо E4 · подрыв Выветривания');
            sampoWind(actor,[i]);
          }
        }
      }else{energy(actor,20);hit(actor,['1301','1108','1111','1206','1310','1214','1315','1317','1321','8005'].includes(id)?params(id,'01')[0]:1,[0],'Базовая атака',{toughness:10});if(id==='1111')lukaGain(actor,1);if(id==='1108')sampoWind(actor,[0]);}
      if(!(id==='1301'&&useSkill))afterAttack(actor,false,actor.actionKind);actor.fireflySkill=false;actor.gallagherEnhanced=false;if(G){if(useSkill)finishSkill(actor);else G.afterBasic(actor);}return true;
    }
    function breakUlt(actor){const id=actor.id,all=allTargets();
      if(id==='1310'){actor.combustionExtensions=0;actor.combustionUntil=now+10000/70;actor.distance=0;record(actor,'Полное сгорание · отсчёт SPD 70');}
      else if(id==='1315'){
        const p=params(id,'03'),target=enemyFor(actor);
        implantWeakness(target,'Physical',p[2]);
        hit(actor,p[0],[target],'Ульта Бутхилла',{toughness:30});
        dummies[target].distance+=10000*p[1];implanted(actor,[target]);afterAttack(actor,true);
      }
      else if(id==='1317'){actor.ink=params(id,'03')[2];actor.distance=0;record(actor,'Форма печати · 3 усиленные базовые');}
      else if(id==='1321'){
        const p=params(id,'03'),living=allTargets();
        const elements=new Set([data.characters[id].element,data.characters[actor.partner]?.element].filter(Boolean));
        for(const i of living){
          dummies[i].wiltUntil=dummies[i].turn+p[1];
          for(const element of elements)implantWeakness(i,element,p[1]);
        }
        if(living.length){debuffApplied(actor,living[0]);hit(actor,p[0]/living.length,living,'Ульта Георгины',{toughness:20});implanted(actor,living);}
        afterAttack(actor,true);
      }
      else if(id==='8005'){actor.hmcUntil=actor.turn+3;record(actor,'Запасной танцор · суперпробитие и BE');}
      else if(id==='1301'){const p=params(id,'03');for(const d of dummies)d.besottedUntil=d.turn+p[1]+(actor.s.eidolon>=4?1:0);debuffApplied(actor);hit(actor,p[0],all,'Ульта Галлахера',{toughness:20});actor.gallagherEnhanced=true;actor.distance=0;afterAttack(actor,true);}
      else if(id==='1214'){if(actor.s.eidolon>=4)buff(actor,id,'xueyiE4',{breakEffect:.4},2);const p=params(id,'03'),maxToughness=dummies[0].maxToughness,available=dummies[0].toughness,removed=Math.min(40*efficiency(actor),available),bonus=Math.min(p[2],removed/10*p[1])+(available>=maxToughness*.5&&maxToughness?.1:0);hit(actor,p[0],[0],'Ульта Сюэи',{toughness:40,bonus,ignoreWeakness:true});afterAttack(actor,true);}
      else if(id==='1111'){const [damage,chance,,duration,gain]=params(id,'03');lukaGain(actor,gain);if(chanceOf('luka-vulnerability',effectChance(actor,chance,0))){dummies[0].lukaVulnUntil=dummies[0].turn+duration;debuffApplied(actor);}hit(actor,damage,[0],'Ульта Луки',{toughness:30});afterAttack(actor,true);}
      else if(id==='1206'){const [damage,duration,,atk]=params(id,'03');hit(actor,damage,[0],'Ульта Сушан',{toughness:30});buff(actor,id,'sushangAtk',{atk},duration);actor.sushangUntil=actor.turn+duration;actor.distance=0;afterAttack(actor,true);}
      else if(id==='1108'){const [damage,,duration,chance]=params(id,'03');hit(actor,damage,all,'Ульта Сампо',{toughness:20});sampoWind(actor,all);for(const i of all)if(chanceOf('sampo-vulnerability',effectChance(actor,chance,i))){dummies[i].sampoVulnUntil=dummies[i].turn+duration;debuffApplied(actor,i);}energy(actor,10);afterAttack(actor,true);}
      else return false;return true;
    }
    function targetSpeed(index){const d=dummies[index];return Math.max(1,(d.speed??100)*(1+enemyBuffValue(index,'speedPct'))*(1-(d.breakSlowUntil>d.turn?.1:0)-(d.slowUntil>d.turn?(d.danSlow||.12):0)-(d.weltSlowUntil>d.turn?.1:0)-(d.ratioTechniqueSlowUntil>d.turn?.15:0)-(d.weightlessUntil>d.turn?params('1004','04')[2]:0)-(d.imprisonedUntil>d.turn?.1:0)-(d.swSpeedUntil>d.turn?.06:0)-(d.gepardSlowUntil>d.turn?.2:0)));}
    function spendSP(payment='sp'){
      const payer=activeActor;
      if(copying)return;
      if(!payer||payer.defeated)throw Error('Нет действующего плательщика SP.');
      const real=payment==='sp',free=payment==='free';
      const before=sp;
      if(real){
        if(sp<1)throw Error('Недостаточно SP для оплаты.');
        sp--;turnSPSpent++;
      }else if(!free){
        if(!['squama','thrill'].includes(payment)||!(payer[payment]>0))
          throw Error('Нет ресурса для замены SP.');
        payer[payment]--;
        if(payment==='squama')payer.resource=payer.squama;
      }
      if(scenario.audit)record(payer,free?'Бесплатное действие':real?'Расход SP':
        payment==='squama'?'Оплата Чешуёй дракона':'Оплата Взрывом',0,'sp-cost',null,
        {payer:payer.id,payment,before,after:sp,cost:before-sp,equivalent:free?0:1,turnSPSpent,
          ...(!real&&!free?{remaining:payer[payment]}:{})});
      if(free)return;
      payer.actionSPSpent=(payer.actionSPSpent||0)+1;
      if(payer.spTurn!==eventSerial){payer.spTurn=eventSerial;payer.paidSP=0;payer.equivalentSP=0;}
      payer.equivalentSP++;
      if(real){
        // The payer alone can trigger Tengoku. Keep its actual-debit control
        // separate from effects listening to equivalent skill point use.
        payer.paidSP++;
        if(G)G.skillPointSpent([payer],payer.paidSP);
        const il=find('1213');
        if(present(il)&&il.s.exEidolon&&payer!==il){
          il.exSpent=(il.exSpent||0)+1;
          if(il.exSpent>=5){il.exSpent-=5;queueFinal('imbibitorEX',il);}
        }
      }
      rinSP(1,payer);
      const mi=find('1312');
      if(present(mi)){
        mi.mishaHits=Math.min(10,(mi.mishaHits||3)+1);mi.resource=mi.mishaHits;
        energy(mi,params(mi.id,'04')[0],'talent');
      }
      wolfSpend();
      const sparkle=find('1306');
      if(!present(sparkle))return;
      if(sparkle.s.novaflare){
        sparkle.figment=Math.min(3,sparkleFigment(sparkle)+1);sparkle.figmentUntil=sparkle.turn+2;
        if(payer.buffs.some(b=>b.key==='sparkleSkill'&&b.expires>=payer.turn))energy(sparkle,1,'talent');
        if(payer.equivalentSP>=3)sparkle.freeSkill=true;
      }else for(const a of actors)if(present(a)){
        const count=a.buffs.find(b=>b.source==='1306'&&b.key==='sparkleTalent')?.values.stacks||0;
        buff(a,'1306','sparkleTalent',{stacks:Math.min(3,count+1)},2);
      }
    }
    function silverBug(actor,index=0,baseChance=params('1006','04')[3]){if(chanceOf('silver-wolf-bug',effectChance(actor,baseChance,index))){const keys=['swAtkUntil','swDefUntil','swSpeedUntil'],enemy=dummies[index],missing=keys.filter(key=>!(enemy[key]>enemy.turn));const options=missing.length?missing:keys;const key=options[pick('silver-wolf-bug-type',options.length)];if(key==='swDefUntil')applyDefenseDebuff(actor,index,key,4);else{dummies[index][key]=dummies[index].turn+4;debuffApplied(actor,index);}record(actor,'Баг · '+key);}}
    function silverSkill(actor,index,p){
      const enemy=dummies[index],many=debuffCount(index)>=3;
      if(actor.s.novaflare){
        const first=actors.find(ally=>!ally.defeated&&!ally.departed)||actor;
        if(chanceOf('silver-wolf-implant',effectChance(actor,p[1],index))){
          const type=data.characters[first.id].element;
          enemy.swWeakness=type;
          enemy.swWeaknessUntil=enemy.turn+p[2];
          enemy.swWeaknessRes=boss&&!enemy.weaknesses.includes(type)?p[3]:0;
          debuffApplied(actor,index);
          if(scenario.audit)record(actor,'Имплант уязвимости · '+type,0,'debuff',null,{targets:[index],element:type});
        }
      }else if(boss){
        const types=[...new Set(actors.filter(ally=>!ally.defeated&&!ally.departed).map(ally=>data.characters[ally.id].element))];
        const possible=types.filter(type=>!enemy.weaknesses.includes(type));
        if(possible.length&&chanceOf('silver-wolf-implant',effectChance(actor,p[1],index))){
          enemy.swWeakness=possible[pick('silver-wolf-implant-type',possible.length)];
          enemy.swWeaknessUntil=enemy.turn+p[2]+1;
          enemy.swWeaknessRes=p[3];
          debuffApplied(actor,index);
          if(scenario.audit)record(actor,'Имплант уязвимости · '+enemy.swWeakness,0,'debuff',null,{targets:[index],element:enemy.swWeakness});
        }
      }
      if(chanceOf('silver-wolf-res',effectChance(actor,p[4],index))){
        enemy.swResUntil=enemy.turn+p[6];
        enemy.swResAmount=p[5]+(!actor.s.novaflare&&many?.03:0);
        debuffApplied(actor,index);
      }
      hit(actor,p[0],[index],'Навык Серебряного Волка',{toughness:20});
      afterAttack(actor);
    }
    function silverTransfer(index){
      const wolf=find('1006'),source=dummies[index];
      if(!wolf?.s.novaflare||wolf.defeated||!(source.swWeaknessUntil>source.turn))return;
      const target=allTargets().find(i=>!(dummies[i].swWeaknessUntil>dummies[i].turn));
      if(target===undefined)return;
      const enemy=dummies[target];
      enemy.swWeakness=source.swWeakness;
      enemy.swWeaknessUntil=enemy.turn+source.swWeaknessUntil-source.turn;
      enemy.swWeaknessRes=enemy.weaknesses.includes(source.swWeakness)?0:source.swWeaknessRes;
      if(scenario.audit)record(wolf,'Серебряный Волк · перенос уязвимости',0,'debuff',null,{targets:[target],element:enemy.swWeakness});
    }
    function ash(actor,targets,chance=1,fromTalent=true){for(const i of targets)if(chanceOf('jiaoqiu-ashen',effectChance(actor,chance,i,'burn'))){const d=dummies[i],p=params('1218','04');d.ashStacks=Math.min(actor.s.eidolon>=6?9:p[3],(d.ashenBurn?d.ashStacks||0:0)+(actor.s.eidolon>=1&&fromTalent?2:1));setDot(d,'ashenBurn',{owner:actor.id,expires:d.turn+p[4],coefficient:p[5]+(actor.s.eidolon>=2?3:0)});debuffApplied(actor,i);record(actor,'Жаркий пепел · '+d.ashStacks+' ур.');}}
    function huohuoProvision(actor,duration){
      actor.divineUntil=actor.turn+duration+(actor.s.eidolon>=1?1:0);
      actor.divineCleanses=params(actor.id,'04')[6];
      record(actor,'Хохо · Жертвенность жизни');
    }
    function allyDebuffs(actor){
      return (actor.debuffs||[]).filter(status=>status.expires>=actor.turn);
    }
    function controlled(actor){return allyDebuffs(actor).some(status=>statusRules.isControl(status.kind));}
    function inflictAllyDebuff(actor,kind,value=0,turns=1,options={}){
      if(!statusRules.kinds.includes(kind))throw Error('Неподдержанное ослабление: '+kind);
      if(actor.defeated||actor.departed)return false;
      const control=statusRules.isControl(kind),profile=scenario.allyStatusProfiles?.[actor.id]||{};
      if(profile.immunities?.includes(kind)||control&&profile.immunities?.includes('control')){record(actor,'Иммунитет · '+kind,0,'resist');return false;}
      const fu=find('1208');
      if(control&&fu&&!fu.defeated&&!fu.departed&&fu.matrixUntil>fu.turn&&
        (!fu.matrixCCUsed||fu.matrixCCAction===enemySerial)){
        fu.matrixCCUsed=true;fu.matrixCCAction=enemySerial;
        record(fu,'Матрица · контроль предотвращён',0,'resist',null,{recipient:actor.id});return;
      }
      if(control&&actor.id==='1304'&&actor.avenShield?.expires>=actor.turn&&actor.turn>=(actor.avenResistUntil||0)){
        actor.avenResistUntil=actor.turn+params(actor.id,'04')[4];
        record(actor,'Укреплённая ставка · контроль предотвращён',0,'resist');return;
      }
      if(actor.id==='1207'&&actor.turn>=(actor.yukongResistUntil||0)){
        actor.yukongResistUntil=actor.turn+2;
        record(actor,'Юйкун · ослабление предотвращено',0,'resist');return;
      }
      const ccResistance=control?(profile.controlRes??(actor.id==='1217'?.35:actor.id==='1203'?.7:actor.id==='1107'?.35:0)):0;
      const chance=statusRules.chance(options.baseChance??1,options.effectHit??0,profile.effectRes??stat(actor).effectRes,ccResistance,profile.statusRes?.[kind]||0);
      if(!chanceOf('ally-debuff-'+actor.id,chance))return;
      actor.debuffs=allyDebuffs(actor).filter(d=>d.kind!==kind);
      actor.debuffs.push({kind,value,expires:actor.turn+turns,removable:options.removable!==false,source:options.source||'enemy',power:options.power||0});
      if(kind==='imprisonment'||kind==='entangle')actor.distance+=10000*(options.delay??(kind==='imprisonment'?.3:.2));
      record(actor,'Наложено ослабление · '+kind,0,'ally-debuff');
      return true;
    }
    function cleanse(actor,source,count=1){
      actor.debuffs=allyDebuffs(actor);
      let removed=0;
      while(removed<count&&actor.debuffs.some(d=>d.removable!==false)){
        const candidates=actor.debuffs.map((status,index)=>({status,index})).filter(x=>x.status.removable!==false);
        // User-confirmed 2026-11-21: removable controls first, then LIFO.
        candidates.sort((a,b)=>Number(statusRules.isControl(b.status.kind))-Number(statusRules.isControl(a.status.kind))||b.index-a.index);
        const status=actor.debuffs.splice(candidates[0].index,1)[0];
        record(source,'Очищение · '+status.kind,0,'cleanse',null,{recipient:actor.id,status:status.kind});
        removed++;
      }
      return removed;
    }
    function cleanseControl(actor,source){
      const controls=allyDebuffs(actor).filter(status=>statusRules.isControl(status.kind)&&status.removable!==false);
      actor.debuffs=allyDebuffs(actor).filter(status=>!controls.includes(status));
      for(const status of controls)
        record(source,'Очищение контроля · '+status.kind,0,'cleanse',null,{recipient:actor.id,status:status.kind});
    }
    function controlTurn(actor){
      const controls=allyDebuffs(actor).filter(d=>statusRules.isControl(d.kind));
      const skipping=controls.filter(d=>d.kind==='freeze'||d.kind==='strongReverberation');
      const ending=controls.filter(d=>d.expires<=actor.turn);
      actor.debuffs=allyDebuffs(actor).filter(d=>!ending.includes(d));
      if(!skipping.length)return false;
      record(actor,'Контроль · пропуск действия',0,'controlled',null,{statuses:skipping.map(d=>d.kind)});
      if(ending.some(d=>d.kind==='freeze'))actor.distance=5000;
      return true;
    }
    function tickAllyDots(actor){
      for(const status of [...allyDebuffs(actor)])if(statusRules.dots.includes(status.kind)||['freeze','entangle'].includes(status.kind)&&status.expires<=actor.turn&&status.power>0){
        if(actor.defeated)break;
        incomingHit(actor,{name:(statusRules.dots.includes(status.kind)?'Входящий DoT · ':'Урон статуса · ')+status.kind,power:status.power||0,dot:true,element:({bleed:'Physical',burn:'Fire',shock:'Thunder',windShear:'Wind',freeze:'Ice',entangle:'Quantum'})[status.kind]},0,1);
      }
    }
    function huohuoRestore(actor,hh,amount){
      heal(actor,amount,hh);
      energy(hh,1);
      if(hh.divineCleanses>0)hh.divineCleanses-=cleanse(actor,hh);
    }
    const hpFraction=a=>a.currentHP/stat(a).hp;
    function huohuoHeal(target){const hh=find('1217');if(!hh||hh.defeated||!(hh.divineUntil>hh.turn))return;if(hh.s.novaflare){
        const p=params(hh.id,'04'),amount=stat(hh).hp*p[2]+p[4];
        const team=livingAllies().filter(a=>!a.departed);
        const lowest=[...team].sort((a,b)=>hpFraction(a)-hpFraction(b))[0];

        const restore=a=>huohuoRestore(a,hh,amount);
        if(team.includes(target))restore(target);
        if(lowest)restore(lowest);
        for(const ally of team)if(hpFraction(ally)<=p[5])restore(ally);
        return;
      }
      const list=[target,...livingAllies().filter(a=>hpFraction(a)<=.5)];
      for(const a of list)huohuoRestore(a,hh,stat(hh).hp*params('1217','04')[2]+params('1217','04')[4]);
    }
    function aventShield(actor,ratio=.24,flat=320,extraTarget=null){const value=(stat(actor).def*ratio+flat)*shieldScale(actor),cap=(stat(actor).def*.24+320)*2*shieldScale(actor);for(const a of extraTarget?[extraTarget]:actors){const previous=a.avenShield?.expires>=a.turn?a.avenShield.amount:0;giveShield(a,'avenShield',{amount:Math.min(cap,previous+value),expires:a.turn+3,source:actor.id});finalHealing(a,actor);}record(actor,'Укреплённая ставка · '+value.toFixed(2));}
    function aventFollow(actor){if((actor.blindBet||0)<7)return;beginAction(actor);actor.blindBet-=7;actor.resource=actor.blindBet;actor.followups++;energy(actor,1);if(actor.s.eidolon>=4)buff(actor,actor.id,'aventE4',{def:.4},2);if(G)G.followupStart(actor,actors);const talent=params('1304','04');const hits=talent[1]+(actor.s.eidolon>=4?3:0);for(let n=0;n<hits;n++)hit(actor,0,[randomTarget()],'Авантюрин · попадание бонус-атаки',{followup:true,group:true,baseDamage:stat(actor).def*talent[2],toughness:10/7});if(G)G.followupEnd(actor);const lowest=[...actors].sort((a,b)=>(a.avenShield?.amount||0)-(b.avenShield?.amount||0))[0];aventShield(actor,.072,96);aventShield(actor,.072,96,lowest);afterAttack(actor,false,'followup');}
    function jadeFollow(actor){
      const targets=allTargets();
      if(actor.defeated||(actor.jadeCharges||0)<8||!targets.length)return;
      beginAction(actor);
      actor.jadeCharges-=8;actor.resource=actor.jadeCharges;actor.followups++;energy(actor,10);
      const boosted=actor.jadeEnhanced>0;if(boosted)actor.jadeEnhanced--;
      actor.pawn=Math.min(50,(actor.pawn||0)+5);
      if(G)G.followupStart(actor,actors);
      hit(actor,params(actor.id,'04')[4]+(boosted?params(actor.id,'03')[0]:0),targets,'Яшма · бонус-атака',{followup:true,bonus:actor.s.eidolon>=1?.32:0});
      if(G)G.followupEnd(actor);
      afterAttack(actor,false,'followup',true);
    }
    function ilHits(actor,weights,main,adjacent=0,roar=false,ultimate=false){for(let n=0;n<weights.length;n++){if(roar&&n>=3){actor.outroar=Math.min(4,(actor.outroar||0)+1);if(actor.s.eidolon>=4)actor.outroarUntil=actor.turn+1;}const s=stat(actor),bonus=(actor.righteous||0)*params('1213','04')[0],extraCritDamage=(actor.outroar||0)*.12;hit(actor,main*weights[n],[0],'Пожиратель Луны · удар '+(n+1),{statSnapshot:s,bonus,extraCritDamage});if(adjacent&&(ultimate||n>=3))hit(actor,ultimate?adjacent*weights[n]:adjacent/(weights.length-3),allTargets().slice(1,3),'Пожиратель Луны · соседние цели',{statSnapshot:s,bonus,extraCritDamage});actor.righteous=Math.min(6+(actor.s.eidolon>=1?4:0),(actor.righteous||0)+(actor.s.eidolon>=1?2:1));}}
    function ilBasic(actor){const level=actor.s.policy==='basic'?0:Math.min(3,sp+(actor.squama||0)),key=['121301','121308','121310','121312'][level],p=data.character_skills[key].params[actor.s.eidolon>=3?6:5];actor.actionKind='basic';for(let n=0;n<level;n++){spendSP(actor.squama>0?'squama':'sp');}actor.resource=actor.squama||0;if(!level)gainSP(1,'basic',actor);energy(actor,[20,30,35,40][level]);record(actor,'Усиление базовой · '+level);actor.ilLeap=level===3;if(G)G.beforeBasic(actor);ilHits(actor,[[.3,.7],[.33,.33,.34],[.2,.2,.2,.2,.2],[.142,.142,.142,.142,.142,.142,.148]][level],p[0],p[1]||0,level>=2);if(actor.ilLeap)actor.ilPen=0;actor.ilLeap=false;afterAttack(actor,false,'basic');if(G)G.afterBasic(actor);}
    function argentiTalent(actor,count){actor.apotheosis=Math.min(10+(actor.s.eidolon>=4?2:0),(actor.apotheosis||0)+count);energy(actor,params('1302','04')[0]*count);}
    function weltNovaE1(actor,targets){
      if(!(actor.s.eidolon>=1))return;
      for(const i of targets)if(allTargets().includes(i)&&dummies[i].weightlessUntil>dummies[i].turn)
        hit(actor,params(actor.id,'03')[0]*.4,[i],'Вельт E1 · Невесомость',{kind:'additional',toughness:0});
    }
    function weltNovaSkill(actor,p){
      const main=enemyFor(actor),targets=new Set();
      for(let n=0;n<5&&allTargets().length;n++){
        const i=n?randomTarget():main,wasSlowed=slowed(i);
        targets.add(i);
        hit(actor,p[0],[i],'Навык Вельта · попадание',{toughness:10});
        if(!allTargets().includes(i))continue;
        if(wasSlowed)weltTalent(actor,[i]);
        if(allTargets().includes(i)&&chanceOf('welt-slow',effectChance(actor,p[1],i))){
          dummies[i].weltSlowUntil=dummies[i].turn+p[3];
          debuffApplied(actor,i);
        }
      }
      if(allTargets().includes(main))
        hit(actor,p[0]*1.2,[main],'Вельт · Суждение',{kind:'additional',toughness:0});
      weltNovaE1(actor,targets);
      afterAttack(actor);
    }
    function weltNovaUltimate(actor,p){
      const targets=allTargets(),previouslyWeightless=targets.filter(i=>dummies[i].weightlessUntil>dummies[i].turn);
      for(const share of [.1,.9]){
        const living=allTargets(),alreadySlowed=living.filter(slowed);
        for(const i of living)
          hit(actor,p[0]*share,[i],'Ульта Вельта',{toughness:20*share});
        weltTalent(actor,alreadySlowed.filter(i=>allTargets().includes(i)));
      }
      weltNovaE1(actor,previouslyWeightless);
      for(const i of allTargets()){
        const d=dummies[i];
        if(chanceOf('welt-imprison',effectChance(actor,p[2],i,'imprisonment'))){
          d.imprisonedUntil=d.turn+1;
          d.distance+=10000*p[1];
          debuffApplied(actor,i);
        }
        applyDefenseDebuff(actor,i,'weightlessUntil',p[6]);
      }
      energy(actor,5);
      record(actor,'Вельт · Невесомость',0,'debuff');
      afterAttack(actor,true);
    }
    function weltTalent(actor,targets){for(const i of targets)if(slowed(i)){hit(actor,params('1004','04')[0],[i],'Талант Вельта',{kind:'additional',bonus:!actor.s.novaflare&&dummies[i].maxToughness&&dummies[i].toughness===0?.2:0});if(actor.s.eidolon>=2)energy(actor,3);}}
    function jingliuGain(actor,amount){
      const e6=actor.s.eidolon>=6,enhanced=actor.s.novaflare,cap=(enhanced?4:3)+(e6?1:0);
      actor.syzygy=Math.min(cap,(actor.syzygy||0)+amount);
      if(!actor.transmigration&&actor.syzygy>=2){
        queueTriggered('jingliuTransform',actor,()=>{
          if(actor.transmigration||actor.syzygy<2)return;
          beginAction(actor);
          actor.syzygy=Math.min(cap,actor.syzygy+(enhanced?1+(e6?2:0):e6?1:0));
          actor.transmigration=true;actor.distance=0;actor.resource=actor.syzygy;
          if(enhanced&&actor.syzygy===cap)actor.jingliuPen=true;
          record(actor,'Спектральная трансмиграция · продвижение 100%');
        },{unique:true});
      }
      if(enhanced&&actor.syzygy===cap)actor.jingliuPen=true;
      actor.resource=actor.syzygy;
    }
    function jingliuHPLoss(target,enemyHit){
      const actor=find('1212');
      if(!actor?.s.novaflare||actor.defeated||enemyHit&&target.jingliuLossSerial===enemySerial)return;
      if(enemyHit)target.jingliuLossSerial=enemySerial;
      if(actor.transmigration)actor.moonlight=Math.min(5,(actor.moonlight||0)+1);
      actor.jingliuLosses=(actor.jingliuLosses||0)+1;
      if(scenario.audit)record(actor,'Цзинлю · событие потери HP',0,'hp-loss',null,{recipient:target.id,moonlight:actor.moonlight||0,lossEvents:actor.jingliuLosses});
      if(actor.jingliuLosses===20){actor.jingliuLosses=0;jingliuGain(actor,1);}
    }
    function jingliuNovaAttack(actor,coefficient,splash,label,bonus=0){
      const defIgnore=actor.jingliuPen?.25:0;
      actor.jingliuPen=false;
      if(actor.transmigration)for(const ally of livingAllies())if(ally!==actor)loseHP(ally,stat(ally).hp*.05);
      if(actor.s.eidolon>=1&&(actor.actionKind==='ultimate'||splash))buff(actor,actor.id,'jingliuE1',{critDamage:.36},1);
      const s=stat(actor),primary=enemyFor(actor),adjacent=allTargets().filter(i=>Math.abs(i-primary)===1);
      hit(actor,0,[primary],label,{statSnapshot:s,baseDamage:s.hp*coefficient,bonus,defIgnore});
      if(splash&&adjacent.length)hit(actor,0,adjacent,label+' · соседние цели',{statSnapshot:s,baseDamage:s.hp*splash,bonus,defIgnore,toughness:actor.actionKind==='ultimate'?20:10});
      if(actor.s.eidolon>=1&&(actor.actionKind==='ultimate'||splash)){
        hit(actor,0,[primary],'Цзинлю E1 · дополнительный урон',{statSnapshot:s,baseDamage:s.hp*.8,defIgnore,kind:'additional',toughness:0});
      }
    }
    function jingliuSnapshot(actor){if(!actor.transmigration)return stat(actor);let lost=0;for(const a of livingAllies())if(a!==actor){const before=a.currentHP;if(copying===actor)lost+=Math.min(stat(a).hp*.04,Math.max(0,before-1));else{loseHP(a,stat(a).hp*.04);lost+=before-a.currentHP;}}const s=stat(actor);const p=params(actor.id,'04');s.atk+=Math.min(actor.s.baseAtk*p[3],lost*p[2]);if(actor.s.eidolon>=4)s.atk+=Math.min(actor.s.baseAtk*.3,lost*.9);record(actor,'Цзинлю · поглощено HP '+lost.toFixed(2));return s;}
    function jingliuE1(actor){
      if(actor.s.eidolon>=1)buff(actor,actor.id,'jingliuE1',{critDamage:.24},1);
    }
    function jingliuOriginalBlast(actor,p,label,bonus){
      jingliuE1(actor);
      // Lock in the targets before damage can kill a secondary target.
      const [primary,...others]=allTargets();
      if(primary===undefined)return;
      const statSnapshot=jingliuSnapshot(actor);
      hit(actor,p[0],[primary],label,{statSnapshot,bonus});
      if(others.length)hit(actor,p[2],others.slice(0,2),label+' · соседние цели',{statSnapshot,bonus});
      else if(actor.s.eidolon>=1)hit(actor,1,[primary],'Цзинлю E1 · дополнительный урон',{statSnapshot,kind:'additional',toughness:0});
    }
    function jingliuEnhanced(actor){const p=actor.s.novaflare?params(actor.id,'09'):data.character_skills['121209'].params[actor.s.eidolon>=5?11:9];actor.actionKind='skill';if(G)G.beforeSkill(actor);energy(actor,actor.s.novaflare?38:30);const bonus=actor.jingliuE2?.8:0;if(!copying)actor.jingliuE2=false;
      if(actor.s.novaflare)jingliuNovaAttack(actor,p[0],p[2],'Луна на застывшей реке',bonus);
      else jingliuOriginalBlast(actor,p,'Луна на застывшей реке',bonus);
      if(!copying)actor.syzygy--;actor.resource=actor.syzygy;if(!actor.syzygy){actor.transmigration=false;actor.moonlight=0;record(actor,'Спектральная трансмиграция · окончание');}afterAttack(actor);if(G)finishSkill(actor);settleHP();}
    function luochaFlower(actor){
      if(actor.fieldUntil>actor.turn)return;
      actor.flowers=Math.min(2,(actor.flowers||0)+1);
      if(actor.flowers>=2)queueTriggered('luochaField',actor,()=>{
        if(actor.flowers<2||actor.fieldUntil>actor.turn)return;
        beginAction(actor);actor.flowers=0;actor.fieldUntil=actor.turn+2;
        if(actor.s.eidolon>=4)debuffApplied(actor);
        record(actor,'Поле Цветка Бездны · начало');
      },{unique:true});
    }
    function settleHP(){
      if(form.active)return;
      const luocha=find('1203'),fu=find('1208');
      if(luocha&&!luocha.defeated&&luocha.turn>=(luocha.autoHealReady||0)){
        const patient=actors.find(a=>!a.defeated&&a.currentHP<=stat(a).hp*.5);
        if(patient)queueTriggered('luochaAutoHeal',luocha,()=>{
          if(patient.defeated||luocha.turn<(luocha.autoHealReady||0)||patient.currentHP>stat(patient).hp*.5)return;
          beginAction(luocha);
          luocha.autoHealReady=luocha.turn+2;
          luochaSkillHeal(luocha,patient,params(luocha.id,'02'));energy(luocha,30);
          assist(patient,luocha,Symbol());luochaFlower(luocha);
          record(luocha,'Автоматическое лечение → '+data.characters[patient.id].name);
        },{unique:true});
      }
      if(fu&&!fu.defeated&&!fu.moonUntil&&(fu.reversals||0)>0&&fu.currentHP<=stat(fu).hp*params(fu.id,'04')[1])
        queueTriggered('fuRestore',fu,()=>{
          if(fu.defeated||fu.moonUntil||!(fu.reversals>0)||fu.currentHP>stat(fu).hp*params(fu.id,'04')[1])return;
          beginAction(fu);
          fu.reversals--;addHP(fu,(stat(fu).hp-fu.currentHP)*params(fu.id,'04')[2]);
          record(fu,'Фу Сюань · восстановление HP');
        },{unique:true});
      const blade=find('1205');
      if(blade&&!blade.defeated&&blade.bladeCharges>=bladeChargeCap(blade))bladeFollow(blade);
      const jingliu=find('1212');
      if(jingliu&&!jingliu.defeated&&!jingliu.transmigration&&jingliu.syzygy>=2)jingliuGain(jingliu,0);
      const l=find('1222');
      if(l&&!l.defeated&&fuyuan.actions>0&&!fuyuan.acting&&l.turn>=(l.emergencyReady||0)&&hpLossSerial>(l.lastHPSeen||0)&&actors.some(a=>!a.defeated&&a.currentHP<=stat(a).hp*.6))
        queueTriggered('fuyuanEmergency',l,()=>{
          if(fuyuan.actions<=0||fuyuan.acting||l.turn<(l.emergencyReady||0))return;
          l.emergencyReady=l.turn+2;record(l,'Фуюань · экстренное действие');fuyuanTurn(true);
        },{unique:true,ignoreControl:true});
      if(l)l.lastHPSeen=hpLossSerial;
      mydeiState();settleMemories();
    }
    function burning(index){return dotTypes(index).has('burn');}
    function enemyBuffValue(index,kind){const d=dummies[index];return (d.buffs||[]).filter(b=>b.expires>=d.turn&&b.kind===kind).reduce((sum,b)=>sum+b.value,0);}
    function enemyMitigation(index){const d=dummies[index];return (d.buffs||[]).filter(b=>b.expires>=d.turn&&b.kind==='mitigation').reduce((factor,b)=>factor*(1-b.value),1);}
    function finishPelaAttack(actor,targets){
      const exposed=targets.filter(i=>isExposed(i)&&(!boss||dummies[i].hp>0));
      if(exposed.length){
        energy(actor,params(actor.id,'04')[0]);
        if(actor.s.eidolon>=6)hit(actor,.4,exposed,'Пела E6 · дополнительный урон',{kind:'additional',toughness:0});
      }
      actor.pelaNext=false;
    }
    function dispelEnemy(actor,index,count=1){
      const d=dummies[index];d.buffs=(d.buffs||[]).filter(b=>b.expires>=d.turn);
      let removed=0;
      for(let i=d.buffs.length-1;i>=0&&removed<count;i--)if(d.buffs[i].dispellable!==false){
        const b=d.buffs.splice(i,1)[0];removed++;
        record(actor,'Снято усиление · '+(b.name||b.kind),0,'dispel',null,{target:index,buffKind:b.kind});
      }
      return removed;
    }
    function effectChance(actor,base,index,kind){
      const enemy=dummies[index],wolf=find('1006'),swan=find('1307');
      const reduction=(wolf?.s.eidolon>=2&&!wolf.s.novaflare?.2:0)+
        (enemy.guiResUntil>enemy.turn?.1:0)+
        (swan?.s.eidolon>=4&&!swan.s.novaflare&&enemy.epiphanyUntil>enemy.turn?.1:0)+
        (enemy.ratioDebuff>enemy.turn?.1:0);
      const profile=enemy.statusProfile||{},control=statusRules.isControl(kind);
      if(profile.immunities?.includes(kind)||control&&profile.immunities?.includes('control'))return 0;
      const resistance=(profile.effectRes??scenario.enemyEffectRes??0)+enemyBuffValue(index,'effectRes')-reduction;
      return statusRules.chance(base,stat(actor).effectHit,resistance,control?clamp((profile.controlRes||0)+enemyBuffValue(index,'controlRes'),0,1):0,profile.statusRes?.[kind]||0);
    }
    function luochaSkillHeal(actor,target,p){
      cleanse(target,actor);
      targetedRelics(actor,target);
      const atk=stat(actor).atk;
      const low=target.currentHP<stat(target).hp*.5;
      heal(target,atk*p[0]+p[1],actor,actor.s.eidolon>=2&&low?.3:0);
      if(actor.s.eidolon>=2&&!low){
        giveShield(target,'luochaShield',{amount:Math.max(target.luochaShield?.expires>=target.turn?target.luochaShield.amount:0,(atk*.18+240)*shieldScale(actor)),expires:target.turn+2,source:actor.id});
        finalHealing(target,actor);
      }
    }
    function bailuSkillHeal(actor,target,amount){
      heal(target,amount,actor);
      if(actor.s.eidolon>=4){
        const previous=target.buffs.find(b=>b.key==='bailuE4'&&b.expires>=target.turn);
        const stacks=Math.min(3,(previous?.values.bailuStacks||0)+1);
        buff(target,actor.id,'bailuE4',{damage:stacks*.1,bailuStacks:stacks},2);
      }
    }
    function sparkleSkillBuff(actor,target,value,duration){
      buff(target,actor.id,'sparkleSkill',{critDamage:value},duration);
      if(actor.s.eidolon>=6)for(const ally of actors){
        if(ally!==target&&ally.buffs.some(b=>b.key==='cipher'&&b.expires>=ally.turn))
          buff(ally,actor.id,'sparkleSkill',{critDamage:value},duration);
      }
    }
    function targetedRelics(actor,target){
      const cone=actor.eq?.cone;
      if(cone?.id==='23065'&&actor!==target&&actor.actionKind==='skill'&&actor.ultimateKey!==actor.actionKey&&actor.turn>=(actor.eq.improvReadyTurn??0)){
        const [,humor,interval,ignore]=cone.params;
        actor.eq.improvReadyTurn=actor.turn+interval;
        punch(humor);
        improvDefenseIgnore=Math.max(improvDefenseIgnore,ignore);
        if(scenario.audit)record(actor,'Импровизированное турне',0,'buff',null,{defenseIgnore:improvDefenseIgnore});
      }
      if(actor!==target&&G?.has(actor,'133',4)){
        buff(target,actor.id,'dreamlitElation',{elation:.16},3);
        if(banger(actor)>=10)for(const ally of actors)buff(ally,'133','dreamlitCrit',{critDamage:.12},3);
      }
      if(!G?.has(actor,'121',4))return;
      const spirit=actor.id==='1313'?memo(target.id):null;
      for(const recipient of spirit?.active?[target,spirit.unit]:[target]){
        const existing=recipient.buffs.find(effect=>effect.key==='sacerdos'&&effect.source===actor.id&&effect.expires>=recipient.turn);
        const stacks=Math.min(2,(existing?.values.stacks||0)+1);
        buff(recipient,actor.id,'sacerdos',{critDamage:.18*stacks,stacks},2);
      }
    }
    function assist(target,source,action=source.actionKey){if(source.id==='1313'&&source.sundayTechnique){source.sundayTechnique=false;buff(target,source.id,'sundayTechnique',{damage:.5},2);}if(target!==source&&source.buffs?.some(b=>b.key==='summerGuest'&&b.expires>=source.turn)&&source.advanceSnapshot?.[target.id]!==undefined){target.distance=source.advanceSnapshot[target.id];record(source,'Особый гость · продвижение союзника запрещено');}phainonTarget(target,source);if(target.id==='1321'&&source!==target&&target.blessTurn!==target.turn){target.blessTurn=target.turn;dahliaBless();}if(G)G.assist(target,source,action);if(target.id==='1002'&&target!==source&&target.turn>=(target.danReadyTurn||0)){target.danPen=true;target.danReadyTurn=target.turn+params('1002','04')[1]-(target.s.eidolon>=2?1:0);record(target,'Превосходство досягаемости · следующая атака');}}
    function applyBurn(actor,key,targets,chance,coefficient,duration){for(const i of targets)if(chanceOf('burn',effectChance(actor,chance,i,'burn'))){setDot(dummies[i],key,{owner:actor.id,expires:dummies[i].turn+duration,coefficient});debuffApplied(actor,i);}}
    function firekiss(index){const gui=find('1210');if(!present(gui))return;const p=params('1210','04'),d=dummies[index];if(chanceOf('guinaifen-firekiss',effectChance(gui,p[0],index))){d.firekiss=Math.min(p[5]+(gui.s.eidolon>=6?1:0),(d.firekissUntil>d.turn?d.firekiss:0)+1);d.firekissUntil=d.turn+p[4];debuffApplied(gui,index);record(gui,'Огненный поцелуй · '+d.firekiss+' ур.');}}
    function guiAttack(actor,targets,chance,isSkill=false){
      if(isSkill&&actor.s.eidolon>=1)for(const i of targets)if(chanceOf('guinaifen-e1',effectChance(actor,1,i))){
        dummies[i].guiResUntil=dummies[i].turn+2;debuffApplied(actor,i);
      }
      const alreadyBurning=actor.s.eidolon>=2?targets.filter(burning).map(i=>[i,dummies[i].guiBurn]):[];
      const [,,,damage,duration]=params(actor.id,'02');
      applyBurn(actor,'guiBurn',targets,chance,damage,duration);
      for(const [i,previous] of alreadyBurning){
        const d=dummies[i];
        if(d.guiBurn!==previous&&d.guiBurn?.expires>=d.turn)d.guiBurn.guiE2=.4;
      }
    }
    function dotHit(index,key,multiplier=1,label='Тик DoT',natural=false,triggerSource){
      const d=dummies[index],dot=d[key],actor=find(dot.owner);
      const enhancedArcana=key==='arcana'&&actor.s.novaflare;
      const cap=actor.s.novaflare&&actor.id==='1307'&&actor.s.eidolon>=6?80:50;
      const stacks=enhancedArcana?d.arcanaStacks||1:Math.min(cap,d.arcanaStacks||1);
      const arcana=key==='arcana'?params('1307','04'):null;
      const ignore=arcana&&(enhancedArcana||natural&&stacks>=arcana[5])?arcana[6]:0;
      const element={hysiWind:'Wind',hysiBurn:'Fire',hysiShock:'Thunder',hysiBleed:'Physical'}[key.replace(/E1$/,'')];
      const coefficient=key==='arcana'?
        params('1307','04')[0]+params('1307','04')[2]*(enhancedArcana?stacks:stacks-1):
        dot.coefficient+(dot.guiE2||0);
      hit(actor,coefficient*multiplier,[index],label,{dot:true,element,triggerSource:triggerSource||(natural?actor.id:activeActor?.id||actor.id),
        defIgnore:ignore,
        baseDamage:boss&&['lukaBleed','hysiBleed','hysiBleedE1'].includes(key)?
          Math.min(d.maxHP*params(actor.id,key==='lukaBleed'?'02':'04')[2],stat(actor).atk*dot.coefficient)*multiplier:undefined,
        noHysi:key==='arcana'});
      if(enhancedArcana){
        d.arcanaStacks=Math.min(cap,d.arcanaStacks||1);
        if(scenario.audit)record(actor,'Аркан · после урона '+d.arcanaStacks,0,'arcana',null,
          {targets:[index],arcanaStacks:d.arcanaStacks,arcanaDamageStacks:stacks,natural});
      }
      if((key==='guiBurn'||key==='kafkaShock')&&actor.s.eidolon>=4)energy(actor,2);
      if(burnKeys.includes(key)||(key==='arcana'&&(enhancedArcana||d.epiphanyUntil>d.turn)))firekiss(index);
      if(natural&&key==='arcana'){
        if(enhancedArcana||stacks>=arcana[3])for(const i of [index-1,index+1].filter(i=>i>=0&&i<dummies.length)){
          hit(actor,params('1307','04')[4],[i],'Аркан · соседний DoT',{dot:true,defIgnore:ignore});
          arcanaAdd(i);
        }
        if(enhancedArcana){
          if(!(d.epiphanyUntil>d.turn))d.arcanaStacks=Math.floor(d.arcanaStacks/2);
          if(d.arcanaStacks===0)d.arcana=null;
        }
        else if(d.epiphanyUntil>d.turn&&!d.epiphanyUsed)d.epiphanyUsed=true;
        else d.arcanaStacks=1;
        hysiExtra(index);
      }else{
        if(natural)arcanaAdd(index);
        else if(find('1307')){
          const owner=activeActor||actor;owner.arcanaProcs??={};
          if(find('1307')?.s.novaflare||(owner.arcanaProcs[index]||0)<3){
            owner.arcanaProcs[index]=(owner.arcanaProcs[index]||0)+1;arcanaAdd(index);
          }
        }
        if(key==='arcana')hysiExtra(index);
      }
    }
    function coneEnergy(owner,event){
      const cone=owner.eq?.cone;
      if(!cone||owner.defeated||copying===owner)return;
      const {id,params:p}=cone;
      if(id==='20008'&&event==='entry'||id==='21007'&&event==='skill'){
        for(const target of actors)if(present(target))energy(target,id==='20008'?p[0]:p[1],'cone',owner);
      }else if(id==='21021'&&event==='turn'){
        const targets=actors.filter(a=>present(a)&&a!==owner&&!resourceRules.alternate[a.id]&&
          a.energy<data.characters[a.id].max_sp*p[0]);
        if(targets.length)energy(targets[pick('quid-pro-quo',targets.length)],p[1],'cone',owner);
      }else if(id==='20012'&&(event==='attack'||event==='received')||
               id==='21004'&&event==='attack'||id==='20013'&&event==='skill'){
        // One trigger per turn, shared by both triggers of Meshing Cogs.
        if(owner.eq.energyTurn===eventSerial)return;
        owner.eq.energyTurn=eventSerial;
        energy(owner,id==='21004'?p[1]:p[0],'cone',owner);
      }
    }
    function finishSkill(actor){
      G.afterSkill(actor);
      coneEnergy(actor,'skill');
    }
    function useEnergy(actor,cost){
      const before=actor.energy;
      actor.energy=Math.max(0,before-cost);
      if(scenario.audit)record(actor,'Расход энергии · сверхспособность',0,'energy-use',null,
        {recipient:actor.id,before,after:actor.energy,cost:before-actor.energy});
    }
    function energyFloor(actor,value){
      if(value>actor.energy)energy(actor,value-actor.energy,'floor');
    }
    function energy(actor,amount,source='ability',owner=actor){
      if(actor.defeated||actor._memo||copying===actor||amount===0)return;
      const base=data.characters[actor.id].max_sp;
      if(resourceRules.alternate[actor.id]){
        const before=actor.resource;
        if(actor.id==='1408'&&owner!==actor&&present(owner)&&!form.active&&
           (source==='ally-fixed'||source==='ally-percent'||source==='ally-scaled'))phainonGain(1);
        if(scenario.audit)record(actor,actor.resource>before?'Ядро пламени · заряд':'Обычная энергия не применяется',0,'energy-alternate',null,
          {recipient:actor.id,source,provider:owner.id,before,after:actor.resource,amount});
        return;
      }
      const rate=resourceRules.fixed.includes(source)?1:stat(actor).energyRegen;
      const result=resourceRules.credit(actor.energy,amount,resourceRules.cap(actor,base)+(actor.id==='1505'?(ascent(actor.id)?.[2]||0):0),rate);
      const {before,after,actual}=result;
      actor.energy=after;
      const threshold=resourceRules.threshold(actor,base);
      const unlocked=before+1e-8<threshold&&after+1e-8>=threshold;
      if(scenario.audit)record(actor,'Восстановление энергии',0,'energy-gain',null,
        {recipient:actor.id,provider:owner.id,source,...result,threshold,unlocked,
          ...(source==='cone'?{cone:owner.eq.cone.id}:{})});
      if(actual<=0)return;
      const mem=memo('8007');
      if(mem?.active)memCharge(actual/(100*params('8007','04')[2]));
      if(actor.id==='1505')evanEnergy(actor,actual,source==='banger');
      if(['1310','1507'].includes(actor.id)&&after>=base)cleanse(actor,actor,Infinity);
      const yukong=find('1207');
      if(present(yukong)&&yukong.s.eidolon>=2&&before<base&&after>=base){
        yukong.yukongCredits??=new Set();
        if(!yukong.yukongCredits.has(actor.id)){
          yukong.yukongCredits.add(actor.id);
          energy(yukong,5,'talent');
        }
      }
    }
    function readyToUlt(actor){
      if(actor.id==='1506'&&actor.godmode||actor.id==='1407'&&memo('1407').active)return false;
      const value=resourceRules.alternate[actor.id]?actor.resource:actor.energy;
      return value+1e-8>=resourceRules.threshold(actor,data.characters[actor.id].max_sp);
    }
    function splitHit(actor,coefficient,target,label,plan,options={}){
      packetRules.validate(plan);
      if(options.targeting!==undefined&&!['locked','bounce'].includes(options.targeting))throw Error('Неизвестное правило целей серии.');
      const originalTargets=Array.isArray(target)?[...target]:[target];
      const originalPhase=boss?.phase;
      const sequenceId=++packetSerial;
      if(plan.coverage==='toughness-unverified'&&!packetWarnings.has(plan.abilityId)){
        packetWarnings.add(plan.abilityId);
        if(scenario.audit)record(actor,'Распределение стойкости не подтверждено',0,'coverage',null,{abilityId:plan.abilityId});
      }
      if(options.statPolicy==='action'&&actor.actionKind==='basic'&&G)G.beforeBasic(actor);
      const snapshot=options.statSnapshot||(options.statPolicy==='action'?stat(actor):null);
      let total=0;
      for(const [index,packet] of plan.packets.entries()){
        if(options.beforePacket)options.beforePacket(index);
        if(boss?.phase!==originalPhase)break;
        const bounce=options.targeting==='bounce'&&index>0;
        const targets=packetRules.targets(bounce?[]:originalTargets,allTargets(),bounce?'random-living':options.retarget||'locked',count=>pick('packet-retarget-'+actor.id,count));
        if(!targets.length)break;
        total+=hit(actor,coefficient*packet.damageShare,targets,label,{...options,statSnapshot:snapshot||undefined,
          baseDamage:options.baseDamage===undefined?undefined:options.baseDamage*packet.damageShare,toughness:packet.toughness,
          packet:{sequenceId,index:index+1,count:plan.packets.length,abilityId:plan.abilityId||null,coverage:plan.coverage||'explicit'}});
        if(options.afterPacket)options.afterPacket(index);
      }
      return total;
    }
    function hit(actor,coefficient,targets,label,options={}){
      if(boss&&actor.defeated)return 0;
      const requestedTargets=[...targets];
      const living=allTargets();
      targets=packetRules.targets(targets,living,options.retarget||'locked',count=>pick('hit-retarget-'+actor.id,count));
      if(!targets.length){if(scenario.audit)record(actor,'Нет допустимой цели попадания',0,'hit-skipped',null,{attackLabel:label,requestedTargets});return 0;}
      if(options.statPolicy!==undefined&&!['packet','action','target'].includes(options.statPolicy))throw Error('Неизвестное правило снимка статов.');
      const packetPhase=boss?.phase;
      const evernight=options.memo&&find('1413');
      const evernightE1=present(evernight)&&evernight.s.eidolon>=1
        ?[1,1.5,1.3,1.25,1.2][Math.min(4,living.length)]:1;
      const castoriceE1=actor.id==='1407'&&actor.s.eidolon>=1&&(options.castoriceJoint||options.memo);
      const spirit=options.memo;
      if(spirit)startMemoryAttack(spirit);
      refreshPunklorde(actor);
      const kind=options.dot?'dot':options.kind||(options.followup?'followup':actor.actionKind),mort=find('1507'),followup=Boolean(options.followup||mort?.s.eidolon>=2&&mort.rageUntil>now&&(kind==='ultimate'||options.ultimate));
      const acheronE6=actor.id==='1308'&&actor.s.eidolon>=6;
      if((astra||ellen)&&!options.dot&&kind!=='additional')collabAttackStart(actor,kind);
      if(G&&kind==='basic'&&options.basicAttack!==false&&!options.memo)G.beforeBasic(actor);
      const ultimate=kind==='ultimate'||Boolean(options.ultimate)||(acheronE6&&['basic','skill'].includes(kind));
      if(followup&&!actor.attackTargets&&activeActor!==actor)beginAction(actor);
      if(G&&followup&&!options.group)G.followupStart(actor,actors);
      if(G&&followup&&options.group)G.followupDamageStart(actor);
      const hanya=find('1215');if(hanya&&hanya.burden!==undefined&&targets.includes(hanya.burden)&&(['basic','skill','ultimate'].includes(kind)||ultimate)){const [damage,duration]=params(hanya.id,'04');buff(actor,hanya.id,'hanyaDamage',{damage:damage+(hanya.s.eidolon>=6?.1:0)},duration);}const packetStats=spirit?memoStat(spirit):options.statSnapshot||stat(actor),bonus=(options.bonus||0)+(kind==='basic'&&present(astra)?astra.resource*params(astra.id,'04')[0]:0)+(kind==='skill'&&find('1405')?.odeAnaxaUntil>find('1405')?.turn&&data.characters[actor.id].path==='Mage'?.4:0)+(actor.id==='1510'&&ultimate&&actor.protocol==='verdict'?1:0)+(actor.id==='1413'&&options.memo&&actor.ode==='evernight'&&label.includes('Роса')?.18:0);let total=0;
      if(!options.dot&&kind!=='additional'){
        actor.attackTargets??=new Set();
        for(const i of targets){
          actor.attackTargets.add(i);
          if(actor.id==='8001'&&actor.s.eidolon>=2&&hasWeakness(i,'Physical'))actor.trailHitPhysical=true;
        }
        if(followup)actor.attackFollowup=true;
      }
      // Average linear damage on infinite-HP targets, except hits whose crit changes combat state.
      const yanqingCrit=actor.id==='1209'&&!options.dot&&options.fixedCritical===undefined;
      const rollCrits=yanqingCrit||Boolean(options.onCritical)||scenario.rollCrits&&(!chooseBranch||boss);
      const crits=keepLog&&rollCrits?[]:null;
      const packetDukeStart=followup&&G?.has(actor,'115',4)?actor.eq.duke:null;
      for(const target of targets){
        if(boss?.phase!==packetPhase)break;
        const s=options.statPolicy==='target'&&!options.statSnapshot?(spirit?memoStat(spirit):stat(actor)):packetStats;
        const dukeStart=options.statPolicy==='target'&&packetDukeStart!==null?actor.eq.duke:packetDukeStart;
        const targetBonus=actor.id==='1209'&&actor.yanTechniqueUntil>=actor.turn&&enemyHPFraction(target)>=.5?.3:0;
        const dummy=dummies[target],shielded=boss?.shield>0||dummy.barrier;
        if(actor.id==='1005'&&actor.s.novaflare&&actor.s.eidolon>=1&&!options.dot&&kind!=='additional'){
          actor.kafkaDebuffedTargets??=new Set();
          if(!actor.kafkaDebuffedTargets.has(target)){
            actor.kafkaDebuffedTargets.add(target);
            if(chanceOf('kafka-e1',effectChance(actor,1,target))){
              dummy.kafkaDotVulnUntil=dummy.turn+2;
              debuffApplied(actor,target);
            }
          }
        }
        const tallyOwner=find('1406'),patron=tallyOwner?cipherPatron(tallyOwner):undefined;
        if(G&&!options.memo&&!options.dot&&kind!=='additional')G.hitStart(actor,hasWeakness(target,'Fire'));
        if(actor.eq?.cone?.id==='23024'&&!options.dot&&kind!=='additional'){
          dummy.mirage??={};
          if(dummy.mirage[actor.id]?.action!==actor.actionKey){
            dummy.mirage[actor.id]={action:actor.actionKey,until:dummy.turn+1};
            debuffApplied(actor,target);
          }
        }
        const gear=G?G.damage(actor,s,{kind:acheronE6&&ultimate?'ultimate':kind,followup,ultimate,dot:options.dot,element:options.element},{debuffs:debuffCount(target),defenseReduced:defenseDebuffs.some(key=>dummy[key]>dummy.turn),mirage:dummy.mirage?.[actor.id]?.until>dummy.turn,shockOrWind:actor.eq?.cone?.id==='21022'&&['shock','wind'].some(type=>dotTypes(target).has(type)||dummy.breakStatuses?.[type]),imprisoned:scenario.imprisoned||dummy.imprisonedUntil>dummy.turn||dummy.breakSlowUntil>dummy.turn,element:data.characters[actor.id].element}):{damage:0,crit:0,critDamage:0};
        if(actor.id==='1308'&&actor.s.eidolon>=1&&debuffCount(target)>0)gear.crit+=.18;
        const seeleE1=actor.id==='1102'&&actor.s.eidolon>=1&&enemyHPFraction(target)<=.8;
        const weltE6=actor.id==='1004'&&actor.s.novaflare&&actor.s.eidolon>=6&&['skill','ultimate'].includes(kind)&&slowed(target);
        if(dummy.weightlessUntil>dummy.turn&&!options.dot&&kind!=='additional'&&kind!=='break'){
          actor.struckWeightless=true;
          if(dummy.weightlessTurn!==dummy.turn){dummy.weightlessTurn=dummy.turn;dummy.weightlessHits=0;}
          const p=params('1004','03');
          if(dummy.weightlessHits++<p[5])dummy.distance+=10000*p[4];
        }
        const danE1=actor.id==='1002'&&actor.s.eidolon>=1&&enemyHPFraction(target)>=.5;
        const critRate=options.guaranteedCrit?1:clamp(s.crit+gear.crit+(danE1?.12:0)+(seeleE1?.15:0)+(weltE6?.3:0)+(options.extraCrit||0)+(actor.id==='8001'&&actor.s.eidolon>=4&&dummy.maxToughness&&dummy.toughness===0?.25:0),0,1), critWeight=rollCrits&&!options.dot&&options.fixedCritical===undefined?Number(chanceOf('crit-'+actor.id+'-'+kind+'-'+label+'-'+target,critRate)):critRate;
        if(crits&&!options.dot&&options.fixedCritical===undefined)crits.push(Boolean(critWeight));
        if(critWeight===1){
          options.onCritical?.();
          if(yanqingCrit)buff(actor,actor.id,'yanSpeed',{speedPct:.1},2);
        }
        const panicCD=dummies[target].panicUntil>dummies[target].turn?.15:0,critical=options.dot?1:options.fixedCritical!==undefined?options.fixedCritical+(options.fixedCritical>1?panicCD:0):1+critWeight*(s.critDamage+(weltE6?.6:0)+(options.extraCritDamage||0)+(actor.id==='1213'&&hasWeakness(target,'Imaginary')?.24:0)+(kind==='skill'&&find('1412')?.merit===actor.id&&(find('1412').cCharge>=6||actor.peerageOriginal)?.72:0)+gear.critDamage+(find('1223')?.s.eidolon>=2&&find('1223').prey===target?.4:0)+(kind==='skill'&&find('1510')?.protocol==='decimation'?1:0)+(followup&&find('1309')?.concertoUntil>now?.25:0)+panicCD+(followup&&find('1504')?.8:0)+(followup?(dummies[target].topazE1||0)*.25:0)),native=(!options.element||options.element===data.characters[actor.id].element)?(actor.s.elementBonus||0):0;
        const ratioBonus=actor.id==='1305'&&debuffCount(target)>=3?Math.min(.5,debuffCount(target)*.1):0,himekoBonus=actor.id==='1003'&&kind==='skill'&&(burning(target)||dummies[target].breakStatuses?.Fire)?.2:0;
        const guiBonus=actor.id==='1210'&&burning(target)?.2:0,danBonus=actor.id==='1002'&&kind==='basic'&&slowed(target)?.4:0,danPen=actor.id==='1002'&&actor.danPen?params('1002','04')[0]:0,d=dummies[target],vulnerability=(d.firekissUntil>d.turn?d.firekiss*params('1210','04')[3]:0)+(zoneActive()?params(astra.id,'03')[2]:0)+(kind==='basic'&&present(ellen)&&d.biteMark?params('1514','02')[4]:0);
        const weltVulnerability=(d.weltVulnUntil>d.turn?.12:0)+(d.himekoFireVulnUntil>d.turn&&(options.element||data.characters[actor.id].element)==='Fire'?.1:0);
        const jiao=find('1218'),ashParams=jiao?params('1218','04'):[];
        const ashen=d.ashenBurn?.expires>=d.turn?ashParams[1]+Math.max(0,(d.ashStacks||0)-1)*ashParams[2]:0,jiaoUlt=jiao?.jiaoZoneUntil>jiao?.turn&&ultimate?params('1218','03')[2]:0,topaz=(followup&&numby?.target===target&&!find('1112').defeated?params('1112','02')[1]:0)+(followup&&find('1223')?.departed&&target===find('1223').prey?.25:0),swRes=(d.swResUntil>d.turn?(d.swResAmount||.1):0)+(d.swWeaknessUntil>d.turn&&d.swWeakness===(options.element||data.characters[actor.id].element)?d.swWeaknessRes:0)+(d.avenResUntil>d.turn?.12:0)+(d.pelaIceUntil>d.turn&&(options.element||data.characters[actor.id].element)==='Ice'?.12:0),topazBonus=actor.id==='1112'&&hasWeakness(target,'Fire')?.15:0;
        const trib=find('1403'),hysi=d.hysiVulnUntil>d.turn?params('1410','02')[2]:0,epiphany=d.epiphanyUntil>d.turn&&(find('1307')?.s.novaflare||enemyPhase&&target===enemyIndex)?params('1307','03')[2]+(find('1307')?.s.novaflare&&find('1307').s.eidolon>=4?.2:0):0,cipher=find('1406'),tribV=trib?.tribZoneUntil>trib?.turn?.3:0,nihility=actors.filter(a=>a!==actor&&data.characters[a.id].path==='Warlock').length,abyss=actor.id==='1308'?(nihility>=(actor.s.eidolon>=2?1:2)?1.6:nihility?1.15:1):1;
        if(actor.id==='1406'&&actor.s.eidolon>=2&&chanceOf('cipher-e2',effectChance(actor,1.2,target))){d.cipherE2Until=d.turn+2;debuffApplied(actor,target);}
        const targetHP=castoriceE1?enemyHPFraction(target):1;
        const originalMultiplier=(options.originalMultiplier||1)*(targetHP<=.5?1.4:targetHP<=.8?1.2:1);
        const damageFactors=[(options.baseDamage??coefficient*(s.atk+(dukeStart===null?0:actor.s.baseAtk*.06*(actor.eq.duke-dukeStart))+(find('1303')?.s.eidolon>=2&&d.maxToughness&&d.toughness===0?actor.s.baseAtk*.4:0))),(options.elation?1:1+s.damage+native+bonus+targetBonus+gear.damage+(followup&&mort?.s.eidolon>=2&&mort.rageUntil>now?.75:0)+(options.dot&&find('1005')?.s.eidolon>=2&&!find('1005').defeated?(find('1005').s.novaflare?.33:.25):0)+(ashen&&jiao?.s.eidolon>=1?.4:0)+(actor.id==='1103'&&actor.s.eidolon>=6&&dotTypes(target).has('shock')?.3:0)+(actor.id==='1109'&&actor.s.eidolon>=6&&!options.dot&&burning(target)?.2:0)+(actor.id==='1006'&&actor.s.eidolon>=6?Math.min(1,debuffCount(target)*.2):0)+ratioBonus+(actor.id==='1405'&&weaknessCount(target)>=5?.3:0)+(actor.id==='1302'&&enemyHPFraction(target)<=.5?.15:0)+himekoBonus+guiBonus+danBonus+topazBonus+(actor.id==='1106'&&debuffCount(target)>0?.2:0)+(actor.pelaNext?.2:0)+(actor.id==='1204'&&['basic','skill','ultimate'].includes(kind)&&actor.buffs.some(b=>b.key==='jingE2'&&b.expires>=actor.turn)?.2:0)),critical,defenseMultiplier(actor,target,kind,Boolean(options.memo||options.summon),options.elation,(options.defIgnore||0)+(seeleE1&&actor.s.novaflare?.2:0)),resistanceMultiplier(target,options.element||data.characters[actor.id].element,s.resPen+(options.extraResPen||0)+danPen+swRes+eidolonEnemyRes(target,options.element||data.characters[actor.id].element)+(d.archerQuantumUntil>d.turn&&data.characters[actor.id].element==='Quantum'?.2:0)+(numby?.acting&&actor.id==='1112'&&actor.s.eidolon>=6?.1:0)+(dummies[target].luochaResUntil>dummies[target].turn?.2:0)+(ashen&&jiao?.s.eidolon>=6?d.ashStacks*.03:0)+(actor.id==='1213'&&actor.ilLeap?(actor.ilPen||0)*.2:0)+(acheronE6&&ultimate?.2:0)+(actor.id==='1220'&&actor.s.eidolon>=6&&ultimate?.2:0)),(1+sparkleVulnerability(actor)+sixthVulnerability(target)+(ultimate&&find('1308')?.s.eidolon>=4?.08:0)+(d.jingWeak||0)*.12+vulnerability+weltVulnerability+ashen+jiaoUlt+topaz+hysi+epiphany+tribV+(cipher?.4:0)+(d.cipherE2Until>d.turn?.3:0)+eidolonVulnerability(target)+(d.lukaVulnUntil>d.turn?params('1111','03')[2]:0)+(options.dot&&d.sampoVulnUntil>d.turn?params('1108','03')[1]:0)+(options.dot&&d.kafkaDotVulnUntil>d.turn?.3:0)+(actor.id==='1315'&&actor.duelUntil>actor.turn&&target===0?(actor.s.eidolon>=4?.42:.3):0)),abyss,(options.elation?1:originalMultiplier),(kind==='skill'&&find('1508')?.s.eidolon>=2?1.3:1),(actor.id==='1510'&&actor.s.eidolon>=2&&(ultimate||actor.novaActing)?1.3:1),evernightE1,(actor.id==='1405'&&actor.s.eidolon>=6?1.3:1),(options.dot&&present(find('1410'))&&find('1410').s.eidolon>=1?1.16:1),(actor.id==='1014'&&ultimate&&actor.kingUltActive?2:1),(d.maxToughness&&d.toughness>0?.9:1),(options.elation?1:1-(actor.s.weaken||0)),((1-(scenario.enemyMitigation||0))*enemyMitigation(target))];const calculated=damageRules.product(damageFactors);const damage=enemyDamage(target,calculated,options.dot?null:actor,kind,{damageOwner:actor.id,triggerSource:options.triggerSource||actor.id,sourceAction:activeActor?.actionKey??null});actor.total+=damage;damageByTarget[target]+=damage;total+=damage;summerRecord(actor,damage);if(trib?.s.eidolon>=1&&!options.dot&&kind!=='additional')actor.tribAttackDamage=(actor.tribAttackDamage||0)+damage;if(aeon&&aha.acting)aha.instantDamage+=damage;sixthTrue(actor,damage,target,options);if(options.memo)actor.memoDamage=(actor.memoDamage||0)+damage;if(cipher&&!cipher.cipherUlting){const speed=stat(cipher).speed,mult=speed>=170?2:speed>=140?1.5:1;cipher.bank=(cipher.bank||0)+damage*((target===patron?params(cipher.id,'04')[1]:.08)*mult*(cipher.s.eidolon>=1?1.5:1)+(actor===cipher&&followup&&cipher.s.eidolon>=6?.16:0));}if(!shielded&&!options.dot&&kind!=='additional'){const entangle=d.breakStatuses?.Quantum;if(entangle?.remaining>0&&entangle.action!==actor.actionKey){entangle.stacks=Math.min(5,entangle.stacks+1);entangle.action=actor.actionKey;}}if(!shielded)reduceToughness(actor,target,toughnessAmount(actor,target,label,options,kind),options);if(actor.id==='1405'&&['basic','skill','ultimate'].includes(kind)&&(!boss||d.hp>0))anaxaImplant(actor,target);if(scenario.audit&&keepLog)record(actor,'Расчёт попадания',0,'damage-calculation',null,{attackLabel:label,executorType:options.memo?'memosprite':options.summon?'summon':'hero',executorId:options.memo?'1'+actor.id:options.summon||actor.id,packet:options.packet||null,statPolicy:options.statPolicy||'packet',action:actor.actionKey,targets:[target],damageKind:kind,coefficient,baseDamage:options.baseDamage??null,stats:{atk:s.atk,hp:s.hp,def:s.def,crit:critRate,critDamage:s.critDamage},equipment:gear,factors:Object.fromEntries(["base","damageBoost","critical","defense","resistance","vulnerability","abyss","originalMultiplier","rinE2","novaE2","evernightE1","anaxaE6","hysilensE1","saberUltimate","toughness","weaken","mitigation"].map((key,i)=>[key,damageFactors[i]])),criticalMultiplier:critical,calculated,effectiveDamage:damage});if(dukeStart!==null)G.hitEnd(actor,1,true);}
      if(astra&&kind==='basic')actor.basicTotal=(actor.basicTotal||0)+total;
      const mei=find('1303');if(!options.dot&&kind!=='additional'&&mei?.meiUltUntil>mei?.turn)for(const i of targets)if(!dummies[i].rebloomLock)dummies[i].rebloom={owner:mei.id};if(G&&followup&&!options.group)G.followupEnd(actor);record(actor,label,total,options.dot?'dot':followup?'followup':'attack',crits,{targets,action:actor.actionKey,...(options.packet?{packet:options.packet}:{}),statPolicy:options.statPolicy||'packet',damageOwner:actor.id,triggerSource:options.triggerSource||actor.id});if(options.dot&&!options.noHysi)for(const i of targets)hysiExtra(i);return total;
    }
    function debuffCount(index=0){const d=dummies[index];return (d.swE2?1:0)+(find('1308')?.s.eidolon>=4?1:0)+Object.values(d.mirage||{}).filter(status=>status.until>d.turn).length+(find('1223')?.departed&&find('1223').prey===index?1:0)+Object.values(d.breakStatuses||{}).filter(status=>status.remaining>0).length+(d.breakSlowUntil>d.turn?1:0)+(scenario.externalDebuffs||0)+(d.swWeaknessUntil>d.turn?1:0)+(d.exposed>d.turn?1:0)+(d.ratioDebuff>d.turn?1:0)+(d.slowUntil>d.turn?1:0)+(d.weltSlowUntil>d.turn?1:0)+(d.imprisonedUntil>d.turn?1:0)+(d.weltVulnUntil>d.turn?1:0)+(d.freeze?1:0)+(d.firekissUntil>d.turn?1:0)+(numby?.target===index&&!find('1112').defeated?1:0)+(d.topazE1?1:0)+(find('1203')?.s.eidolon>=4&&find('1203').fieldUntil>find('1203').turn?1:0)+['swAtkUntil','swDefUntil','swSpeedUntil','swUltUntil','swResUntil','panicUntil','befogUntil','epiphanyUntil','swanDefUntil','cipherWeakUntil','hysiVulnUntil','fugueDefUntil','tauntUntil','avenResUntil','pelaIceUntil','luochaResUntil','gepardSlowUntil','guiResUntil','seeleFlurryUntil','weightlessUntil','pelaTechniqueUntil','himekoFireVulnUntil','natashaWeakenUntil','huohuoAtkUntil','ratioTechniqueSlowUntil','kafkaDotVulnUntil','mishaDefUntil','archerQuantumUntil','anaxaDefUntil','cipherE2Until','tbE4Until','balefireUntil'].filter(k=>d[k]>d.turn).length+(d.sublimationUntil>d.turn?1:0)+(find('1410')?.hysiUntil>find('1410')?.turn?2:0)+dotKeys.filter(k=>d[k]&&d[k].expires>=d.turn).length;}
    function isExposed(index=0){return debuffCount(index)>0;}
    function blessedAlly(tingyun){
      const ally=tingyun?.blessing&&find(tingyun.blessing.target);
      return ally?.buffs.some(effect=>effect.key==='benediction'&&effect.source===tingyun.id&&effect.expires>=ally.turn)?ally:null;
    }
    function addBlessingDamage(attacker,target){
      const tingyun=find('1202');
      if(blessedAlly(tingyun)===attacker)
        hit(attacker,params('1202','02')[0]+(tingyun.s.eidolon>=4?.2:0),[target],'Благословение · доп. урон',{kind:'additional',element:'Thunder',triggerSource:tingyun.id});
    }
    function feixiaoFollow(actor,target=enemyFor(actor)){if(actor.defeated||controlled(actor))return;beginAction(actor);actor.followups++;if(actor.s.eidolon>=4)buff(actor,actor.id,'feixiaoE4',{speedPct:.08},2);actor.fuaSinceTurn=true;buff(actor,actor.id,'fuaDamage',{damage:params('1220','04')[4]},2);hit(actor,params('1220','04')[0]+(actor.s.eidolon>=6?1.4:0),[target],'Бонус-атака Фэйсяо',{followup:true,ultimate:actor.s.eidolon>=6,extraCritDamage:.36,toughness:actor.s.eidolon>=4?10:5});afterAttack(actor,false,'followup');}
    function ratioFollow(actor,target=enemyFor(actor)){
      if(actor.defeated||controlled(actor))return;
      beginAction(actor);actor.followups++;energy(actor,5+(actor.s.eidolon>=4?15:0));
      hit(actor,params('1305','04')[0],[target],'Бонус-атака Рацио',{followup:true,bonus:actor.s.eidolon>=6?.5:0});
      if(actor.s.eidolon>=2)for(let n=0,count=Math.min(4,debuffCount(target));n<count;n++)hit(actor,.2,[target],'Рацио E2 · дополнительный урон',{kind:'additional',toughness:0});
      afterAttack(actor,false,'followup');
    }
    function kafkaRecharge(actor){
      const p=params(actor.id,'04');
      actor.kafkaCharges=Math.min(p[4],(actor.kafkaCharges||0)+p[3]);
      actor.resource=actor.kafkaCharges;
    }
    function kafkaShock(actor,index){
      const d=dummies[index],p=params(actor.id,'03'),e6=actor.s.eidolon>=6;
      if(!chanceOf('kafka-shock',effectChance(actor,p[1]+(actor.s.novaflare?0:.3),index,'shock')))return;
      setDot(d,'kafkaShock',{owner:actor.id,expires:d.turn+p[2]+(e6?1:0),coefficient:p[3]+(e6?1.56:0)});
      debuffApplied(actor,index);
    }
    function kafkaFollow(actor,index){
      if(actor.defeated||controlled(actor))return;
      actor.followups++;actor.fuaReady=false;if(actor.s.novaflare)actor.resource=--actor.kafkaCharges;beginAction(actor);energy(actor,10);
      hit(actor,params(actor.id,'04')[0],[index],'Бонус-атака Кафки',{followup:true,toughness:10});
      kafkaShock(actor,index);
      if(!actor.s.novaflare&&actor.s.eidolon>=1&&chanceOf('kafka-e1',effectChance(actor,1,index))){
        dummies[index].kafkaDotVulnUntil=dummies[index].turn+2;debuffApplied(actor,index);
        record(actor,'Кафка E1 · уязвимость к DoT');
      }
      if(actor.s.novaflare)detonate([index],.8);
      afterAttack(actor,false,'followup');
    }
    function detonate(targets,multiplier,onlyBurn=false){
      const triggerSource=activeActor?.id;
      for(const i of targets){
        const enemy=dummies[i],pending=orderedDots(i).filter(entry=>!onlyBurn||entry.types.includes('burn'));
        for(const entry of pending){
          if(dummies[i]!==enemy||boss&&enemy.hp<=0)break;
          if(entry.break)breakTick(i,multiplier,false,entry.element);
          else if(enemy[entry.key]?.expires>=enemy.turn)dotHit(i,entry.key,multiplier,onlyBurn?'Подрыв Горения':'Подрыв DoT',false,triggerSource);
        }
      }
    }
    function heal(actor,amount,healer=actor,extraOutgoing=0){if(actor.defeated)return;if(allyDebuffs(actor).some(d=>d.kind==='healingBlock')){record(healer,'Лечение заблокировано',0,'healing-blocked',null,{recipient:actor.id});return;}const owner=healer._memo?.owner||healer;const max=stat(actor).hp,before=actor.currentHP,fraction=before/max,incoming=(actor.s.healingTaken||0)+(actor.id==='1205'&&(actor.s.novaflare||fraction<=.5)?.2:0)+(actor.id==='1507'&&actor.rageUntil>now?.5:0)+(actor.mydeiHeal||0)+(find('1407')?.s.eidolon>=4?.2:0),outgoing=extraOutgoing+(owner.s.healingBonus||0)+(owner.eq?.p.HealRatioBase||0)+owner.buffs.reduce((sum,b)=>sum+(b.expires>=owner.turn?b.values.healing||0:0),0)+(healer.id==='1409'?Math.min(200,Math.max(0,stat(owner).speed-200))*.01+(fraction<=.5?.25:0):0)+(G?.has(owner,'320')?(stat(owner).speed>=180?.2:stat(owner).speed>=135?.12:0):0)+(healer.id==='1503'?elation(owner)*.2:0)+(healer.id==='1105'?.1:0)+(healer.id==='1105'&&fraction<=params(healer.id,'04')[0]?params(healer.id,'04')[1]:0)+(healer.id==='1222'?Math.min(.2,breakValue(healer)*.1):0)+(healer.id==='1110'&&healer.s.eidolon>=1&&fraction<=.5?.2:0)+(healer.id==='1301'?Math.min(.75,breakValue(healer)*.5):0)+(healer.id==='1217'&&healer.s.novaflare&&healer.s.eidolon>=1&&healer.divineUntil>healer.turn?.2:0)+(healer.id==='1217'&&healer.s.eidolon>=4?.8*Math.max(0,1-fraction):0),value=amount*(1+incoming)*(1+outgoing);if(healer.id==='1211'&&before+value>max)buff(actor,healer.id,'bailuHP',{hp:.1},2);actor.currentHP=Math.min(stat(actor).hp,before+value);if(actor.currentHP>before)releaseMoon(actor,'healing');if(actor.id==='1205'&&actor.s.novaflare)actor.hpLost=Math.min(max*.9,actor.hpLost+Math.max(0,value)*.25);if(actor.id==='1404'&&actor.vendetta&&actor.s.eidolon>=2&&!actor.mydeiActing){const charge=Math.max(0,Math.min(40-(actor.healCharge||0),(actor.currentHP-before)/max*40));actor.healCharge=(actor.healCharge||0)+charge;actor.mydeiCharge=Math.min(200,(actor.mydeiCharge||0)+charge);}if(actor.id==='1321'&&healer!==actor&&actor.blessTurn!==actor.turn){actor.blessTurn=actor.turn;dahliaBless();}if(actor.id==='1415'&&!actor._memo)syncDemiHP();if(healer.id==='1217'&&healer.s.eidolon>=6)buff(actor,healer.id,'huohuoE6',{damage:.5},2);recordHealing(actor,healer,value);if(scenario.audit)record(healer,'Исцеление · '+data.characters[actor.id].name,0,'healing',null,{recipient:actor.id,healing:value,effectiveHealing:Math.max(0,actor.currentHP-before),overheal:Math.max(0,value-(actor.currentHP-before)),hpLossTally:actor.hpLost||0});if(G?.healing)G.healing(owner,actor);phainonTarget(actor,healer,true);if(actor.currentHP>before)record(healer,'Лечение '+(actor._memo?.name||data.characters[actor.id].name)+' · '+(actor.currentHP-before).toFixed(2)+' HP');}
    function loseHP(actor,amount,canDie=false,enemyHit=false,incoming=false){if(copying===actor||actor.defeated||amount<=0)return;const before=actor.currentHP,lost=Math.min(amount,Math.max(0,before-(canDie?0:1)));actor.currentHP-=lost;if(scenario.audit&&lost>0)record(actor,canDie?'Потеря HP':'Расход HP',0,canDie?'hp-loss':'hp-cost',null,{recipient:actor.id,before,after:actor.currentHP,hpLoss:lost,requested:amount,incoming});if(actor.id==='1205'&&actor.s.eidolon>=4&&(actor.bladeE4||0)<2){const half=stat(actor).hp*.5;if(before>half&&actor.currentHP<=half){actor.bladeE4=(actor.bladeE4||0)+1;record(actor,'Блэйд E4 · макс. HP повышено');}}const fu=find('1208');if(fu?.s.eidolon>=6&&fu.matrixUntil>fu.turn&&!actor._memo)fu.matrixLoss=(fu.matrixLoss||0)+lost;if(actor.id==='1415'&&!actor._memo)syncDemiHP();if(lost>0){jingliuHPLoss(actor,enemyHit);if(actor.id==='1507'&&actor.s.eidolon>=6&&actor.rageUntil>now&&actor.mortLossEvent!==eventSerial){actor.mortLossEvent=eventSerial;actor.mortCharge=(actor.mortCharge||0)+1;}const hy=find('1409');if(hy?.s.eidolon>=2)buff(actor,hy.id,'hyacineE2',{speedPct:.3},2);if(actor.id==='1413'){const e=find('1413');everGain(2);buff(e,e.id,'everLoss',{critDamage:.6},2);}
      if(actor.id==='1404'&&!actor.mydeiActing)actor.mydeiCharge=Math.min(200,(actor.mydeiCharge||0)+lost/stat(actor).hp*100);hpLossSerial++;actor.hpLost=Math.min(stat(actor).hp*.9,actor.hpLost+lost);if(!enemyHit||actor.id!=='1205'||actor.bladeEnemyAttack!==enemySerial){actor.bladeCharges=Math.min(bladeChargeCap(actor),actor.bladeCharges+1);if(enemyHit&&actor.id==='1205')actor.bladeEnemyAttack=enemySerial;}if(G)G.hpLoss(actor);const c=find('1407');if(c&&!form.active){c.castStacks=Math.min(3,(c.castBoostUntil>c.turn?c.castStacks||0:0)+1);c.castBoostUntil=c.turn+3;if(actor!==memo('1407').unit)castGain(lost);}const ica=memo('1409');if(ica?.active&&actor!==ica.unit){ica.hurt??=new Set();ica.hurt.add(actor);}}}
    function isMajor(index){return waves?dummies[index].id===encounters.gepard:Boolean(boss&&index===0);}
    function describeEnemy(d){
      return {uid:d.uid,id:d.id,name:d.name,level:d.level,maxHP:d.maxHP,speed:d.speed,weaknesses:[...d.weaknesses],
        maxToughness:d.maxToughness,effectRes:d.statusProfile.effectRes,controlRes:d.statusProfile.controlRes,resistances:{...d.resistances}};
    }
    function enemyAppears(d,reason){
      if(keepLog)encounterLog.push({wave:boss.wave,reason,d});
      record(null,d.name+' · выход на поле',0,'spawn',null,{reason,enemy:describeEnemy(d),slot:dummies.indexOf(d)});
    }
    function support(d){
      const team=dummies.filter(other=>other.hp>0&&other!==d&&other.id!==encounters.cannon);
      const target=team.find(x=>x.id===encounters.gepard)||team.find(x=>!dummies.some(y=>y.support===x.uid))||team[0];
      if(!target)return false;
      d.support=target.uid;
      record(null,d.name+' · поддержка → '+target.name,0,'enemy-support',null,{uid:d.uid,recipientUid:target.uid});
      return true;
    }
    function exposeWave(){
      for(const d of dummies)if(d.hp>0)d.memoryExposed=true;
      record(null,'Воспоминание 15 · получаемый урон +35% до хода цели',0,'wave-effect');
    }
    function waveStart(){
      record(null,'Волна '+boss.wave+' из '+waves.length,0,'wave-start',null,{count:waves.length});
      for(const d of dummies)enemyAppears(d,'wave');
      if(memory15){
        exposeWave();
        for(const d of dummies)if(d.id===encounters.cannon)support(d);
      }
    }
    function replaceEnemies(next){
      // Persist per-enemy state on surviving objects. References held by allies are slot indices.
      const remap=(obj,key)=>{
        if(!obj||!Number.isInteger(obj[key]))return;
        const index=next.indexOf(dummies[obj[key]]);
        obj[key]=index<0?undefined:index;
      };
      remap(numby,'target');
      for(const a of actors){
        for(const key of ['prey','burden','ashBait','ratioTarget'])remap(a,key);
        if(a.ratioTarget===undefined&&a.ratioMarks)a.ratioMarks=0;
        if(a.id==='1223'&&a.departed&&a.prey===undefined)leavePrey(a);
      }
      for(const [slot,d] of dummies.entries()){
        const moved=next.indexOf(d);
        if(moved<0)record(null,d.name+' · уход с поля',0,'despawn',null,{uid:d.uid,slot,reason:d.hp>0?'withdraw':'defeat'});
        else if(moved!==slot)record(null,d.name+' · позиция '+(slot+1)+' → '+(moved+1),0,'enemy-move',null,{uid:d.uid,slot,to:moved});
      }
      dummies.splice(0,dummies.length,...next);
    }
    function applyEnemyEntry(added){
      const argenti=find('1302');if(present(argenti))energy(argenti,2*added.length);
      const wolf=find('1006');
      if(present(wolf)&&wolf.s.novaflare&&wolf.s.eidolon>=2)for(const d of added)d.swE2=true;
      const swan=find('1307');
      if(present(swan)&&swan.s.novaflare)blackSwanEntry(swan,added);
    }
    function settleWaves(){
      if(boss.result!=='timeout')return;
      const alive=dummies.filter(d=>d.hp>0&&!d.withdraw);
      if(alive.length){
        // Do not change indices in a running enemy action or between its hits.
        if(!enemyPhase&&!enemyActionDepth&&!enemySequenceDepth&&alive.length!==dummies.length)replaceEnemies(alive);
        return;
      }
      boss.cleared=boss.wave;
      record(null,'Волна '+boss.wave+' пройдена',0,'wave-end');
      if(boss.wave===waves.length){
        for(const [slot,d] of dummies.entries())record(null,d.name+' · уход с поля',0,'despawn',null,{uid:d.uid,slot,reason:d.withdraw?'withdraw':'defeat'});
        boss.result='victory';return;
      }
      const next=waves[boss.wave].map((e,i)=>enemySlot(i,e));
      replaceEnemies(next);boss.wave++;boss.lock=null;
      if(memory15){
        // New first cycle. Already consumed cycles stay consumed.
        const extension=now+150-nextCycle;
        horizon+=extension;
        for(const checkpoint of checkpoints)if(checkpoint.av>=nextCycle)checkpoint.av+=extension;
        nextCycle=now+150;
        for(const a of actors)if(present(a))a.distance=10000;
        for(const m of memories)if(m.active)m.distance=10000;
        for(const summon of [lord,numby,dragon,fuyuan])if(summon)summon.distance=10000;
        if(elationActors.length)aha.distance=10000;
        if(ellen)sharkDistance=10000;
      }
      rosterEnemyEntry(next);waveStart();applyEnemyEntry(next);
      // Only the wave component of the original preparation repeats. A phase or a summon never calls this.
      const savedActor=activeActor;
      for(const step of orderedTechniques()){
        if(!techniqueRules.waves.includes(step.id))continue;
        const actor=find(step.id);
        if(!present(actor))continue;
        const savedKind=actor.actionKind;
        techniqueEffect(step,true);
        actor.actionKind=savedKind;
      }
      activeActor=savedActor;
      if(!allTargets().length)settleWaves();
    }
    function reinforcement(commander){
      const add=id=>{
        if(allTargets().length>3)return;
        const d=enemySlot(dummies.length,encounters.profile(id));
        if(id===encounters.cannon)d.distance=0;
        d.summoner=commander.uid;
        dummies.push(d);rosterEnemyEntry([d]);enemyAppears(d,'summon');applyEnemyEntry([d]);
        if(id===encounters.cannon)support(d);
      };
      if(commander.callGuards){add(encounters.guard);add(encounters.guard);}
      else add(encounters.cannon);
      commander.callGuards=!commander.callGuards;
      const choices=actors.filter(present);
      const target=choices.length&&choices[pick('gepard-command',choices.length)];
      if(target){
        boss.lock={id:target.id,until:target.turn+2};
        record(null,'Гепард · сосредоточить огонь → '+data.characters[target.id].name,0,'enemy-lock',null,{recipient:target.id});
      }
    }
    function waveTurn(index){
      const enemy=dummies[index];
      if(!memory15){enemyActionSequence(index,[enemy.attack]);return;}
      if(enemy.id===encounters.gepard){
        const actions=[[100402001,100402002],[100402005,100402003],[100402004]][enemy.commandStep||0];
        enemy.commandStep=((enemy.commandStep||0)+1)%3;
        enemyActionSequence(index,actions.map(skillId=>[100402005,100402003].includes(skillId)?{skillId,command:true}:encounters.attack(skillId)));
      }else if(enemy.id===encounters.cannon){
        if(!dummies.some(d=>d.hp>0&&d.uid===enemy.support)&&support(enemy))return;
        enemyActionSequence(index,[encounters.attack(100203001)]);
      }else enemyActionSequence(index,[encounters.attack(enemy.id===encounters.guard?100205001:100204001)]);
    }
    function enemySkill(index,action){
      const enemy=dummies[index];
      if(action.command){
        if(action.skillId===100402005)reinforcement(enemy);
        else{
          for(const d of dummies)if(d.hp>0)d.barrier=true;
          record(null,'Гепард · барьер на одну атаку',0,'shield',null,{skillId:action.skillId});
        }
        return;
      }
      const locked=boss.lock&&find(boss.lock.id);
      const target=trainingAttack(index,{...action,locked:present(locked)&&locked.turn<boss.lock.until?locked.id:null});
      if(!target||!memory15||enemy.hp<=0)return;
      if(action.skillId===100204001)inflictAllyDebuff(target,'defDown',.5,2,{effectHit:encounters.level65.effectHit});
      if(action.skillId===100205001)inflictAllyDebuff(target,'bleed',0,2,{effectHit:encounters.level65.effectHit,power:Math.min(stat(target).hp*.15,encounters.level65.attack*5)});
      for(const gun of dummies){
        if(gun.hp<=0||gun.support!==enemy.uid||gun.freeze||gun.toughness<=0||!actors.some(present))continue;
        const old=enemyIndex;enemyIndex=dummies.indexOf(gun);
        try{
          enemySerial++;
          record(null,gun.name+' · огневая поддержка',0,'enemy-assist',null,{uid:gun.uid,trigger:enemy.uid});
          trainingAttack(enemyIndex,{...encounters.attack(100203003),locked:target.id});
        }finally{enemyIndex=old;}
      }
    }
    function settleEncounter(){
      if(actors.every(actor=>actor.defeated)){boss.result='defeat';return;}
      if(waves){settleWaves();return;}
      if(dummies[0].hp>0)return;
      boss.cleared=boss.phase;
      if(boss.phase===3){boss.result='victory';return;}
      for(const [slot,d] of dummies.entries())record(null,d.name+' · уход с поля',0,'despawn',null,{slot,reason:'phase'});
      boss.phase++;
      record(null,'Гепард · начало фазы '+boss.phase,0,'phase-start');
      boss.shield=boss.hp*.2;
      const inherited=dummies[0].elationDebt;
      for(let i=0;i<dummies.length;i++)dummies[i]=enemySlot(i);
      rosterEnemyEntry(dummies,inherited);
      const argenti=find('1302');if(argenti&&!argenti.defeated)energy(argenti,2*dummies.length);if(numby)numby.target=undefined;
      const ratio=find('1305');if(ratio)ratio.ratioMarks=0;
      const ash=find('1504');if(ash)ash.ashBait=undefined;
      const wolf=find('1006');if(wolf?.s.novaflare&&wolf.s.eidolon>=2&&!wolf.defeated)for(const enemy of dummies)enemy.swE2=true;
      const swan=find('1307');if(swan?.s.novaflare&&!swan.defeated)blackSwanEntry(swan);
      record(null,'Гепард · фаза '+boss.phase+' · призваны стражи',0,'phase',null,{targets:[0,1,2]});
      record(null,'Гарнизонный барьер',0,'shield',null,{shield:boss.shield});
    }
    function bossTurn(index){
      const enemy=dummies[index];
      const area=index===0&&enemy.turn%3===0;
      const name=area?'Ледяной водопад':enemy.name+' · атака';
      const power=(index===0?1800:750)*(1+(boss.phase-1)*.2)*(area?1.25:1);
      enemyActionSequence(index,[{name,power,area,energy:area?15:10,element:scenario.incomingElement||(index===0?'Ice':'Physical')}]);
    }
    function releaseMoon(actor,reason){
      if(!actor.moonUntil)return;
      delete actor.moonUntil;
      record(actor,reason==='expired'?'Лунный кокон · срок истёк':'Лунный кокон · спасение',0,'moon-end',null,{recipient:actor.id,reason});
    }
    function addHP(actor,amount){
      if(actor.defeated)return;
      actor.currentHP+=amount;
      if(amount>0)releaseMoon(actor,'hp-gain');
    }
    function giveShield(actor,key,layer){
      if(actor.defeated||!(layer.amount>0))return;
      const previous=actor[key]?.expires>=actor.turn?actor[key].amount:0;
      actor[key]=layer;
      releaseMoon(actor,'shield');
      if(scenario.audit)record(actor,'Щит · '+layer.amount.toFixed(2),0,'shield',null,{recipient:actor.id,key,previous,...layer});
    }
    function removeShield(actor,key,reason){
      const layer=actor[key];
      actor[key]=null;
      if(scenario.audit)record(actor,reason==='broken'?'Щит пробит':'Щит истёк',0,'shield-end',null,
        {recipient:actor.id,key,source:layer.source,reason});
    }
    function activeShields(actor){
      return incomingRules.shields.filter(key=>actor[key]?.amount>0&&actor[key].expires>=actor.turn);
    }
    function defeat(target,reason){
      target.currentHP=0;target.defeated=true;
      const march=find('1224');
      if(march?.master===target.id)march.master=undefined;
      if(target===aeon)expireFaces();
      delete target.moonUntil;
      target.seeleExtraPending=false;
      target.buffs=[];target.debuffs=[];
      for(const key of incomingRules.shields)target[key]=null;
      if(target.id==='1203')target.fieldUntil=target.turn;
      for(const m of memories)if(m.owner===target){m.active=false;target.memoryActive=false;}
      record(target,'Персонаж выбыл',0,'ally-defeated',null,{recipient:target.id,reason});
    }
    function revive(target,owner,fraction,label){
      target.currentHP=stat(target).hp*Math.min(1,fraction);
      releaseMoon(target,'revive');
      record(owner,label,0,'revive',null,{recipient:target.id,hp:target.currentHP});
    }
    function rescueHeal(target,owner,amount,label,healer=target){
      // Release insert abilities dispel before HealHP. SetHP rescues bypass healing modifiers.
      cleanse(target,owner,Infinity);
      heal(target,amount,healer);
      if(target.currentHP>0)record(owner,label,0,'revive',null,{recipient:target.id,hp:target.currentHP});
    }
    function resolveLethals(reason='damage'){
      // One damage action. Release 4.8 OnLimboWaitHeal priorities -80, -70, -69.
      // Equal priorities and contested single-use rescues use party slot order.
      const fallen=actors.filter(a=>!a.departed&&!a.defeated&&a.currentHP<=0);
      if(!fallen.length)return;
      for(const a of fallen){
        if(a.id==='1104'&&!a.gepardRevived){
          a.gepardRevived=true;
          energyFloor(a,data.characters[a.id].max_sp);
          if(a.s.eidolon>=6)a.distance=0;
          revive(a,a,params(a.id,'04')[0]+(a.s.eidolon>=6?.5:0),'Несгибаемая воля · восстановление HP и энергии');
        }else if(a.id==='1404'&&a.vendetta){
          a.vendettaSaves=(a.vendettaSaves||0)+1;
          rescueHeal(a,a,stat(a).hp*params(a.id,'04')[3],'Кровная месть · восстановление HP');
          if(a.vendettaSaves>3){
            a.vendetta=false;a.vendettaHP=0;
            a.currentHP=Math.min(a.currentHP,stat(a).hp);
          }
        }else if(a.id==='1507'&&a.rageUntil>now){
          a.rageUntil=0;
          energyFloor(a,data.characters[a.id].max_sp*.75);
          revive(a,a,params(a.id,'03')[5],'Безмерная ярость · спасение от смертельного удара');
        }
      }
      for(const owner of actors){
        if(owner.defeated||owner.departed)continue;
        if(owner.id==='1208'&&owner.s.eidolon>=2&&!owner.matrixRevived&&owner.matrixUntil>owner.turn){
          for(const a of fallen)if(a.currentHP<=0){
            owner.matrixRevived=true;
            rescueHeal(a,owner,stat(a).hp*.7,'Фу Сюань E2 · спасение от смертельного удара');
          }
        }else if(owner.id==='1503'&&owner.s.eidolon>=1){
          for(const a of fallen)if(a.currentHP<=0&&(owner.pearlRevives||0)<2){
            owner.pearlRevives=(owner.pearlRevives||0)+1;
            rescueHeal(a,owner,stat(a).hp*.5,'Жемчуг E1 · спасение от смертельного удара',owner);
          }
        }else if(owner.id==='1217'&&owner.s.eidolon>=2){
          for(const a of fallen)if(a.currentHP<=0&&owner.divineUntil>owner.turn&&(owner.huohuoRevives||0)<2){
            owner.huohuoRevives=(owner.huohuoRevives||0)+1;
            owner.divineUntil--;
            rescueHeal(a,owner,stat(a).hp*.5,'Хохо E2 · спасение от смертельного удара');
          }
        }else if(owner.id==='1211'&&owner.currentHP>0&&!controlled(owner)){
          for(const a of fallen)if(a!==owner&&a.currentHP<=0&&(owner.revives||0)<(owner.s.eidolon>=6?2:1)){
            const [,,ratio,flat]=params(owner.id,'04');
            owner.revives=(owner.revives||0)+1;
            rescueHeal(a,owner,stat(owner).hp*ratio+flat,'Байлу · спасение от смертельного удара',owner);
          }
        }
      }
      const pending=fallen.filter(a=>a.currentHP<=0);
      if(!pending.length)return;
      const cocoon=moonAvailable;
      moonAvailable=false;
      for(const a of pending){
        if(!cocoon){defeat(a,reason);continue;}
        a.currentHP=1;a.moonUntil=a.turn+2;
        record(a,'Лунный кокон · отсрочка гибели',0,'mooncocoon',null,{recipient:a.id,until:a.moonUntil});
      }
    }
    function incomingHit(target,attack,hitIndex,hitCount){
      const fu=find('1208'),protecting=fu&&!fu.defeated&&!fu.departed;
      const power=attack.power/hitCount*(enemyIndex>=0?1+enemyBuffValue(enemyIndex,'attackPct'):1);
      const share=protecting&&target!==fu&&fu.matrixUntil>fu.turn?params(fu.id,'02')[0]:0;
      const reduction=protecting?params(fu.id,'04')[0]:0;
      receiveEnemyDamage(target,power*(1-share),attack,hitIndex,hitCount,reduction);
      if(share)receiveEnemyDamage(fu,power*share,attack,hitIndex,hitCount,reduction,true);
      if(!enemyActionDepth||attack.dot)resolveLethals();
    }
    // Отпор is shared by the party. Keep the unspent fraction of a stack between hits.
    function pearlBlock(pearl,damage,talent){
      const amount=Math.min(damage*talent[1],banger(pearl)*talent[4]);
      if(amount<=0)return 0;
      let cost=amount/talent[4];
      for(const entry of pearl.bangers){
        const spent=Math.min(cost,entry.value);
        entry.value-=spent;cost-=spent;
        if(cost<=0)break;
      }
      pearl.bangers=pearl.bangers.filter(entry=>entry.value>1e-10);
      return amount;
    }
    function receiveEnemyDamage(target,power,attack,hitIndex,hitCount,fuReduction,redirected=false){
      const element=attack.element||scenario.incomingElement||'Physical';
      const level=attack.level??scenario.enemyLevel??80;
      const reductions=[fuReduction,scenario.incomingReduction||0,target.s.incomingReduction||0];
      const pearl=find('1503'),talent=present(pearl)&&params(pearl.id,'04');
      if(talent&&target.currentHP<=stat(target).hp*talent[0])reductions.push(talent[3]);
      if(G?.has(target,'106'))reductions.push(.08);
      if(target.amberTeamUntil>target.turn)reductions.push(.15);
      if(target.id==='8003'&&target.amberUntil>target.turn)reductions.push(params(target.id,'02')[0]);
      if(target.id==='1507'&&target.mortTechniqueUntil>target.turn)reductions.push(.9);
      if(target.id==='1507'&&target.rageUntil>now)reductions.push(params(target.id,'03')[5]);
      if(target.id==='1221'&&target.parry)reductions.push(.2);
      if(target.vigorUntil>=target.turn)reductions.push(.1);
      if(target.id==='1107'){
        reductions.push(params(target.id,'04')[2]);
        if(target.counterAggroUntil>target.turn)reductions.push(params(target.id,'03')[3]);
      }
      const keys=activeShields(target),layers=keys.map(key=>target[key].amount);
      const defense=stat(target).def;
      const result=incomingRules.hit({power,level,defense,reductions,layers,
        resistance:target.s.incomingResistances?.[element]??scenario.incomingResistance??0,
        penetration:scenario.incomingPenetration||0,
        vulnerability:(scenario.incomingVulnerability||0)+(target.s.incomingVulnerability||0)});
      for(const [i,key]of keys.entries()){
        target[key].amount=result.layers[i];
        if(!result.layers[i])removeShield(target,key,'broken');
      }
      const hp=target.currentHP;
      const pearlAbsorbed=talent?pearlBlock(pearl,result.remaining,talent):0;
      const remaining=result.remaining-pearlAbsorbed;
      loseHP(target,remaining,true,!attack.dot,true);
      if(target.id==='1209'&&target.currentHP<hp&&target.soulUntil>=target.turn){
        target.soulUntil=undefined;
        record(target,'Эмпатическая связь · снята входящим уроном',0,'buff-expired');
      }
      record(null,attack.name+' → '+data.characters[target.id].name,0,redirected?'redirected':'incoming',null,
        {recipient:target.id,hpLoss:hp-target.currentHP,blocked:result.blocked,damageBeforeShield:result.damage,
          ...(talent?{pearlAbsorbed,pearlBanger:banger(pearl)}:{}),
          ...(scenario.audit?{power,level,element,defense,reductions,factors:result.factors,overkill:Math.max(0,remaining-hp),
            shields:keys.map((key,i)=>({key,before:layers[i],after:result.layers[i]}))}:{}),
          ...(hitCount>1?{hit:hitIndex+1,hits:hitCount}:{})});
    }
    function afterDirectHit(target){
      if(target.id==='1107'&&chanceOf('clara-cleanse',.35))cleanse(target,target);
      const bailu=find('1211');
      if(bailu&&!bailu.defeated&&!bailu.departed&&target.vigorUntil>=target.turn&&target.vigorHeals>0){
        target.vigorHeals--;
        const [ratio,flat]=params(bailu.id,'04');
        heal(target,stat(bailu).hp*ratio+flat,bailu);
      }
    }
    let enemyActionDepth=0;
    function enemyActionSequence(index,actions){
      enemySequenceDepth++;
      try{return performEnemyActions(index,actions);}
      finally{enemySequenceDepth--;}
    }
    function performEnemyActions(index,actions){
      const original=dummies[index],phase=boss?.phase,imprisoned=original.imprisonedUntil||0;
      for(let action=0;action<actions.length;action++){
        const reason=boss&&boss.result!=='timeout'?'encounter-ended':
          dummies[index]!==original||boss?.phase!==phase?'phase':
          boss&&original.hp<=0?'defeated':original.freeze?'freeze':
          original.maxToughness&&original.toughness<=0?'break':
          action>0&&(original.imprisonedUntil||0)>imprisoned?'imprisonment':null;
        if(reason){if(scenario.audit)record(null,'Оставшиеся действия врага отменены',0,'enemy-actions-cancelled',null,{enemy:index,remaining:actions.length-action,reason});break;}
        if(scenario.audit)record(null,'Начало действия врага',0,'enemy-action-start',null,{enemy:index,index:action+1,count:actions.length});
        if(action>0)enemySerial++;
        if(waves)enemySkill(index,actions[action]);else trainingAttack(index,actions[action]);
        if(scenario.audit)record(null,'Конец действия врага',0,'enemy-action-end',null,{enemy:index,index:action+1,count:actions.length});
        if(action+1<actions.length){
          const previousPhase=enemyPhase,previousIndex=enemyIndex;
          enemyPhase=false;enemyIndex=-1;
          try{settleHP();settleFinal();runUlts();}
          finally{enemyPhase=previousPhase;enemyIndex=previousIndex;}
        }
      }
    }
    function trainingAttack(index,attack=null){
      enemyActionDepth++;
      try{return trainingAttackBody(index,attack);}
      finally{enemyActionDepth--;}
    }
    function trainingAttackBody(index,attack=null){
      const candidates=actors.filter(a=>!a.departed&&!a.defeated),weights=candidates.map(a=>{
        if(a.id==='1221'&&a.parry)return 1e9;
        const path=data.characters[a.id].path,base=path==='Knight'?150:path==='Warrior'?125:['Rogue','Mage'].includes(path)?75:100;
        let weight=base;
        if(a.id==='1107'&&a.counterAggroUntil>a.turn)weight*=6;
        if(a.id==='1104')weight+=3*base;
        if(a.id==='1205'&&a.s.novaflare&&a.bladeUntil>a.turn)weight+=base*params(a.id,'02')[4];
        if(a.id==='1002'&&a.currentHP<=stat(a).hp*.5)weight*=.5;
        if(a.id==='1209'&&a.soulUntil>=a.turn)weight*=.4;
        if(a.marchShield?.skill&&a.marchShield.amount>0&&a.marchShield.expires>=a.turn&&a.currentHP>=stat(a).hp*.3)weight+=5*base;
        return weight;
      });
      if(!candidates.length)return;
      const primary=attack?.area?null:candidates.find(a=>a.id===attack?.locked)||candidates[choose('enemy-target-'+index,weights)];
      const recipients=attack?.area?candidates:attack?.splash?candidates.filter(a=>Math.abs(actors.indexOf(a)-actors.indexOf(primary))<=1):[primary];
      if(waves)record(null,dummies[index].name+' · '+attack.name,0,'enemy-attack',null,
        {uid:dummies[index].uid,skillId:attack.skillId,recipients:recipients.map(a=>a.id),primary:primary?.id,power:attack.power});
      const shieldedBefore=recipients.some(a=>activeShields(a).length);
      const avent=find('1304'),wagers=avent?recipients.filter(a=>a.avenShield?.expires>=a.turn):[];
      const hitCount=attack?.hits??scenario.incomingHits??1;
      if(attack){
        const hysilens=find('1410');
        const atkDown=(dummies[index].huohuoAtkUntil>dummies[index].turn?.25:0)+(dummies[index].swAtkUntil>dummies[index].turn?params('1006','04')[0]:0)+
          (hysilens&&!hysilens.defeated&&hysilens.hysiUntil>hysilens.turn?params('1410','03')[5]:0);
        const weak=dummies[index].natashaWeakenUntil>dummies[index].turn?.3:0;
        const reduced=atkDown||weak?{...attack,power:attack.power*Math.max(0,1-atkDown)*(1-weak)}:attack;
        for(let hitIndex=0;hitIndex<hitCount;hitIndex++)
          for(const recipient of recipients)if(!recipient.defeated)incomingHit(recipient,attack.splash&&recipient!==primary?{...reduced,power:reduced.power*attack.splash}:reduced,hitIndex,hitCount);
        resolveLethals();
      }else{
        const [target]=recipients;
        record(null,'Тренировочная атака '+(index+1)+' → '+data.characters[target.id].name+' · без потери HP');
      }
      const survivors=recipients.filter(a=>!a.defeated);
      for(const target of survivors)attacked(target,attack);
      const fu=find('1208');
      if(fu?.s.eidolon>=4&&!fu.defeated&&!fu.departed&&fu.matrixUntil>fu.turn)energy(fu,5);
      if(avent&&!avent.defeated&&!avent.departed&&wagers.length){
        avent.blindBet=Math.min(10,(avent.blindBet||0)+wagers.length+Number(wagers.includes(avent)));
        avent.resource=avent.blindBet;
        aventFollow(avent);
      }
      if(survivors.length)queueResponses(survivors,index,shieldedBefore);
      return primary||recipients[0];
    }
    function attacked(target,attack){
      if(G&&!attack?.dot)G.receivedAttack(target);
      if(attack)afterDirectHit(target);
      if(!boss&&statusRules.controls.includes(scenario.enemyDebuff))inflictAllyDebuff(target,scenario.enemyDebuff);
      energy(target,attack?.energy??scenario.incomingEnergy??5,'incoming');
      coneEnergy(target,'received');
      const survival=target.buffs.find(effect=>effect.key==='survival'&&effect.expires>=target.turn);
      const lynx=survival&&find(survival.source);
      if(lynx&&!lynx.defeated)energy(lynx,2);
      if(target.id==='1404'&&target.vendetta&&target.s.eidolon>=4)heal(target,stat(target).hp*.1);
      if(target.id==='1105'){if(target.s.eidolon>=4)energy(target,5);if(target.s.eidolon>=1&&!target.natashaE1&&target.currentHP<=stat(target).hp*.3){target.natashaE1=true;heal(target,stat(target).hp*.15+400,target);}}
    }
    function queueResponses(survivors,index,shieldedBefore){
      const clara=find('1107');if(clara&&!clara.defeated&&!controlled(clara)&&(survivors.includes(clara)||clara.counterCharges>0||(clara.s.eidolon>=6&&chanceOf('clara-e6',.5))))queueCounter('claraCounter',clara,index,()=>{
        if(survivors.includes(clara)||clara.s.eidolon>=6)dummies[index].svarogMark=true;
        beginAction(clara);clara.actionKind='followup';clara.followups++;energy(clara,5);
        const enhanced=clara.counterCharges>0,coefficient=params('1107','04')[1]+(enhanced?params('1107','03')[1]:0);
        if(enhanced)clara.counterCharges--;
        if(G)G.followupStart(clara,actors);
        hit(clara,coefficient,[index],'Сварог · контратака',{followup:true,group:true,toughness:10,bonus:.3});
        if(enhanced)hit(clara,coefficient*.5,[index-1,index+1].filter(i=>i>=0&&i<dummies.length),'Сварог · соседние цели',{followup:true,group:true,toughness:10,bonus:.3});
        if(G)G.followupEnd(clara);afterAttack(clara,false,'followup');
      });
      const march=find('1001');
      if(march&&!march.defeated&&!controlled(march)&&shieldedBefore&&(march.marchCounters||0)<params(march.id,'04')[1]+(march.s.eidolon>=4?1:0)){
        queueCounter('marchCounter',march,index,()=>{
          if((march.marchCounters||0)>=params(march.id,'04')[1]+(march.s.eidolon>=4?1:0))return;
          march.marchCounters=(march.marchCounters||0)+1;march.followups++;beginAction(march);march.actionKind='followup';energy(march,10);
          if(G)G.followupStart(march,actors);
          const damage=stat(march).atk*params(march.id,'04')[0]+(march.s.eidolon>=4?stat(march).def*.3:0);
          hit(march,0,[index],'Март 7 · контратака',{followup:true,baseDamage:damage,toughness:10});if(G)G.followupEnd(march);afterAttack(march,false,'followup');
        });
      }
      const yunli=find('1221');if(yunli?.s.eidolon>=6&&!yunli.defeated&&!controlled(yunli)&&yunli.parry&&!survivors.includes(yunli))
        queueCounter('yunliParry',yunli,index,()=>yunliCounter(yunli,true,index));
      if(survivors.includes(yunli)&&!controlled(yunli)){
        const target=yunli;
        energy(target,params('1221','04')[2]);
        if(target.parry)queueCounter('yunliParry',target,index,()=>yunliCounter(target,true,index));
        else queueCounter('yunliCounter',target,index,()=>{
          beginAction(target);target.actionKind='followup';target.followups++;energy(target,10);
          buff(target,target.id,'yunliAtk',{atk:.3},1);if(G)G.followupStart(target,actors);
          hit(target,params('1221','04')[0],[index],'Юньли · контратака',{followup:true,group:true});
          hit(target,params('1221','04')[1],[index-1,index+1].filter(i=>i>=0&&i<dummies.length),'Юньли · соседние цели',{followup:true,group:true,toughness:10});
          if(G)G.followupEnd(target);afterAttack(target,false,'followup');
        });
      }
    }
    function bladeChargeCap(actor){return actor.id==='1205'&&actor.s.eidolon>=6?4:5;}
    function bladeFollow(actor){if(actor.bladeCharges<bladeChargeCap(actor))return;actor.bladeCharges=0;actor.followups++;const p=params('1205','04'),s=stat(actor);beginAction(actor);hit(actor,0,allTargets(),'Бонус-атака Блэйда',{followup:true,baseDamage:(actor.s.novaflare?0:s.atk*p[1])+s.hp*(p[3]+(actor.s.eidolon>=6?.5:0)),bonus:.2});heal(actor,s.hp*p[2]);energy(actor,actor.s.novaflare?25:10);afterAttack(actor,false,'followup');}
    function himekoBurn(actor,targets){for(const i of targets)if(chanceOf('himeko-burn',effectChance(actor,.5,i,'burn'))){setDot(dummies[i],'himekoBurn',{owner:actor.id,expires:dummies[i].turn+2,coefficient:.3});debuffApplied(actor);}}
    function hertaFollow(actor){
      if(!actor||actor.defeated||actor.hertaActing||!actor.hertaSpins)return;
      if(!allTargets().length){actor.hertaSpins=0;return;}
      actor.hertaActing=true;
      beginAction(actor);
      actor.followups++;
      if(G)G.followupStart(actor,actors);
      const [,damage]=params(actor.id,'04');
      while(actor.hertaSpins&&allTargets().length){
        actor.hertaSpins--;
        hit(actor,damage,allTargets(),'Герта · вращение',{followup:true,group:true,toughness:5});
        energy(actor,5);
      }
      actor.hertaSpins=0;
      if(G)G.followupEnd(actor);
      afterAttack(actor,false,'followup');
      actor.hertaActing=false;
    }
    function seeleBoost(actor){
      const [damage,duration]=params(actor.id,'04');
      buff(actor,actor.id,'seeleBoost',{damage,resPen:actor.s.novaflare?.25:.2},actor.s.novaflare?duration:1);
    }
    function seeleDefeat(actor,target,own,kind){
      const marked=target.seeleFlurryUntil>target.turn;
      if(own){
        const previous=actor.buffs.find(b=>b.key==='seeleKills'&&b.expires>=actor.turn);
        buff(actor,actor.id,'seeleKills',{damage:Math.min(1.5,(previous?.values.damage||0)+.5)},3);
        if(actor.s.eidolon>=4)energy(actor,15);
      }
      if(actor.seeleExtraActive||(!marked&&!(own&&['basic','skill','ultimate'].includes(kind))))return;
      seeleBoost(actor);
      if(!actor.seeleExtraPending){
        actor.seeleExtraPending=true;
        record(actor,'Зеле · Повторное появление');
      }
    }
    function seeleSkill(actor,index,automatic=false){
      const p=params(actor.id,'02');
      const old=actor.buffs.find(b=>b.key==='seeleSpeed'&&b.expires>=actor.turn)?.values.speedPct||0;
      buff(actor,actor.id,'seeleSpeed',{speedPct:actor.s.eidolon>=2?Math.min(p[1]*2,old+p[1]):p[1]},p[2]);
      hit(actor,p[0],[index],automatic?'Зеле · автоматический навык':'Навык Зеле',{kind:'skill'});
      afterAttack(actor,false,'skill');
    }
    function queueExtraTurn(actor,source,options={}){
      extraTurns.push({actor,source,order:++reactionOrder,...options});
      record(actor,'Назначен дополнительный ход',0,'extra-turn-queued',null,{source});
    }
    function takeExtraTurn(entry){
      const actor=entry.actor;
      if(actor.defeated||actor.departed||controlled(actor)){
        record(actor,'Дополнительный ход недоступен',0,'extra-turn-skipped');
        if(entry.continuation==='nova'&&!actor.defeated){actor.novaExtraAction=true;finishTurn(actor);}
        return;
      }
      if(entry.allowsUltimate&&entry.continuation!=='nova'){
        const previousWindow=novaUltimateWindow;
        novaUltimateWindow=true;
        try{runUlts();}finally{novaUltimateWindow=previousWindow;}
        if(actor.defeated||actor.departed||controlled(actor)||!allTargets().length)return;
      }
      if(entry.continuation==='nova'){
        turnOwner=actor;turnSPSpent=0;beginAction(actor);actor.novaExtraAction=true;
        if(!entry.started&&scenario.audit)record(actor,'Поддержка · начало дополнительного хода',0,'extra-turn',null,{source:entry.source,action:actor.actionKey,normalTurns:actor.normal,turnCounter:actor.turn,distance:actor.distance,allowsUltimate:true});
        entry.started=true;
        const previousWindow=novaUltimateWindow;novaUltimateWindow=true;
        try{runUlts();}finally{novaUltimateWindow=previousWindow;}
        if(find('1102')?.seeleExtraPending){extraTurns.unshift(entry);activeActor=null;turnOwner=null;return;}
        if(boss&&boss.result!=='timeout')return;
        const policy=actor.s.policy;actor.s.policy=entry.policy;
        try{regularAction(actor);}finally{actor.s.policy=policy;}
        return;
      }
      const amplification=entry.amplification||1;
      const humor={remaining:(entry.punchline||0)*amplification};
      const amount=(entry.banger||0)*amplification;
      let token=null;
      if(amount){addBanger(actor,amount);token=actor.bangers.at(-1);token.expires=Infinity;}
      if(humor.remaining){aha.temporaryPools??=[];aha.temporaryPools.push(humor);punch(humor.remaining);}
      const previous=actor.extraTurnActive;actor.extraTurnActive=true;extraActionDepth++;
      try{playTurn(actor);}finally{
        actor.extraTurnActive=previous;extraActionDepth--;
        const retain=entry.source==='1503'?(ascent('1503')?.[1]??0):0;
        if(token){token.value*=retain;token.expires=actor.turn+2;if(!token.value)actor.bangers=actor.bangers.filter(b=>b!==token);}
        if(humor.remaining){aha.punchline=Math.max(0,aha.punchline-humor.remaining*(1-retain));}
        if(aha.temporaryPools)aha.temporaryPools=aha.temporaryPools.filter(pool=>pool!==humor);
        record(actor,'Дополнительный ход · окончание',0,'extra-turn-end',null,{source:entry.source,distance:actor.distance,normalTurns:actor.normal,turnCounter:actor.turn});
      }
      runUlts();
    }
    function seeleExtraTurn(actor){
      if(actor.defeated||actor.departed||controlled(actor)){
        actor.seeleExtraPending=false;
        record(actor,'Воскрешение недоступно',0,'extra-turn-skipped',null,{source:actor.id});
        if(!actor.defeated)endRecipientEffects(actor);
        return;
      }
      actor.seeleExtraPending=false;
      actor.seeleExtraActive=true;
      turnOwner=actor;
      turnSPSpent=0;
      beginAction(actor);
      record(actor,'Зеле · дополнительный ход',0,'extra-turn',null,{action:actor.actionKey});
      const useSkill=actor.s.policy!=='basic'&&sp>0;
      actor.actionKind=useSkill?'skill':'basic';
      if(useSkill){
        spendSP();
        coup(actor,()=>castRegularSkill(actor));
        castRegularSkill(actor);
        if(G)finishSkill(actor);
      }else{
        if(G)G.beforeBasic(actor);
        gainSP();
        energy(actor,20);
        hit(actor,params(actor.id,'01')[0],[enemyFor(actor)],'Базовая атака');
        actor.distance=Math.max(0,actor.distance-2000);
        afterAttack(actor);
        if(G)G.afterBasic(actor);
      }
      settleHP();settleFinal();
      actor.seeleExtraActive=false;
      endRecipientEffects(actor);
      turnOwner=null;
      runUlts();
    }
    function seeleReact(actor,targets){
      if(!boss||actor.seeleSkillUsed||actor.defeated)return;
      const threshold=params(actor.id,'02')[3];
      const trigger=targets.find(i=>enemyHPFraction(i)<=threshold);
      if(trigger===undefined)return;
      const valid=allTargets();
      const index=valid.includes(trigger)?trigger:[...valid].sort((a,b)=>enemyHPFraction(a)-enemyHPFraction(b))[0];
      if(index===undefined)return;
      actor.seeleSkillUsed=true;
      queueFinal('seeleSkill',actor,{index});
    }
    function seeleAutomaticSkill(actor,index){
      const valid=allTargets();
      if(!valid.includes(index))index=valid.sort((a,b)=>enemyHPFraction(a)-enemyHPFraction(b))[0];
      if(index===undefined)return;
      const previous=actor.actionKind;
      actor.actionKind='skill';
      beginAction(actor);
      if(G)G.beforeSkill(actor);
      seeleSkill(actor,index,true);
      if(G)finishSkill(actor);
      actor.actionKind=previous;
    }
    function yanqingE1(actor,target){const d=dummies[target];if(actor.s.eidolon>=1&&(d.freeze||d.breakFrozen))hit(actor,.6,[target],'Яньцин E1 · дополнительный урон',{kind:'additional',toughness:0});}
    function afterAttack(attacker,isUltimate=false,kind=attacker.actionKind,suppressJadeCharge=false){
      const previous=activeActor;
      try{return afterAttackBody(attacker,isUltimate,kind,suppressJadeCharge);}
      finally{activeActor=previous;}
    }
    function afterAttackBody(attacker,isUltimate,kind,suppressJadeCharge){
      activeActor=attacker;
      if(memory15)for(const d of dummies)if(d.barrierOwner===attacker){
        delete d.barrierOwner;delete d.barrier;
        record(null,d.name+' · барьер снят',0,'shield-break',null,{uid:d.uid});
      }
      if(kind!=='memo'&&attacker.attackTargets?.size&&attacker.eq?.smithTriggered)
        attacker.eq.smithTriggered=false;
      const tribDamage=attacker.tribAttackDamage||0;attacker.tribAttackDamage=0;
      const hasAttackTargets=Boolean(attacker.attackTargets?.size),targets=[...(attacker.attackTargets||new Set([0]))],wasFollow=attacker.attackFollowup||kind==='followup';attacker.attackTargets=null;attacker.attackFollowup=false;if(form.active&&attacker.id==='1408'){if(attacker.ode==='phainon')for(let n=0;n<5;n++)hit(attacker,.1,[randomTarget()],'Вечное горение · огонь',{kind:'additional',element:'Fire',toughness:0});cerydraAction(attacker,kind);if(G&&hasAttackTargets&&kind!=='memo')G.afterAttack(attacker);if(!copying)attacker.peerageOriginal=false;activeActor=null;return;}
      if(astra&&kind==='basic'&&hasAttackTargets)astraAdditional(attacker,targets);
      const welt=find('1004'),struckWeightless=attacker.struckWeightless;
      attacker.struckWeightless=false;
      if(welt?.s.novaflare&&hasAttackTargets&&struckWeightless){
        const recipient=attacker._memo?.owner||attacker;
        const previous=recipient.buffs.find(b=>b.key==='weltWeightless'&&b.expires>=recipient.turn);
        buff(recipient,welt.id,'weltWeightless',{damage:Math.min(1,(previous?.values.damage||0)+.1)},2);
      }
      if(hasAttackTargets&&kind!=='memo')coneEnergy(attacker,'attack');
      if(attacker.id==='1106'&&hasAttackTargets)finishPelaAttack(attacker,targets);
      if(attacker.trailHitPhysical){
        attacker.trailHitPhysical=false;
        heal(attacker,stat(attacker).atk*.05);
      }
      const hy=find('1409');if(hy?.s.eidolon>=1&&hy.rainUntil>hy.turn)heal(attacker,stat(hy).hp*.08,hy);
      if(attacker.id==='1402'&&targets.some(i=>dummies[i].stitch)){if(attacker.s.eidolon>=1)energy(attacker,20);const seam=memo('1402');if(kind!=='memo'&&attacker.s.eidolon>=4&&seam?.active)seam.stacks=Math.min(7,seam.stacks+1);}
      const acheron=find('1308');
      if(acheron?.s.exEidolon&&acheron!==attacker&&acheron.exTurn!==acheron.turn&&hasAttackTargets&&
         targets.some(i=>dummies[i].knots>0)&&!finalQueue.some(e=>e.kind==='acheronEX')){
        queueFinal('acheronEX',acheron);
      }
      const seele=find('1102');if(seele?.s.eidolon>=6&&!seele.defeated&&(!seele.s.novaflare||hasAttackTargets))for(const target of targets){const dummy=dummies[target];if(dummy.seeleFlurryUntil>dummy.turn)trueHit(seele,dummy.seeleFlurryDamage,[target],'Зеле E6 · Вихрь бабочек','additional',seele.s.novaflare);}
      if(seele?.s.novaflare&&hasAttackTargets)seeleReact(seele,targets);
      const topazOwner=find('1112');if(topazOwner?.s.eidolon>=1&&wasFollow&&targets.includes(numby.target)){const marked=dummies[numby.target];marked.topazE1=Math.min(2,(marked.topazE1||0)+1);}
      if(attacker.eq?.cone?.id==='21029'&&['basic','skill'].includes(kind)&&targets.length){
        const eligible=targets.filter(target=>allTargets().includes(target));
        if(eligible.length){const target=eligible.length===1?eligible[0]:eligible[pick('form-bounce',eligible.length)];
        hit(attacker,attacker.eq.cone.params[0],[target],'Мы ещё встретимся · дополнительный урон',{kind:'additional',toughness:0});}
      }
      sixthAfterAttack(attacker,targets,kind,isUltimate,wasFollow,hasAttackTargets);if(kind==='followup'||kind==='elation'||(kind==='memo'&&!attacker.jointKey))sixthAction(attacker,kind);
      attacker.attackMarked=attacker.actionKey;attacker.attackKindMarked=kind;if(kind!=='memo')attacker.lastHeroAttackKey=attacker.actionKey;
      yukongAction(attacker);
      const h=find('1215');if(h&&h.burden!==undefined&&targets.includes(h.burden)&&(['basic','skill','ultimate'].includes(kind)||isUltimate)){
        h.burdenHits=(h.burdenHits||0)+1;if(h.burdenHits%2===0){gainSP(1,'refund',h);h.burdenRefunds++;energy(h,2);buff(attacker,h.id,'hanyaTrace',{atk:.1},1);record(h,'Ноша · возврат SP '+h.burdenRefunds+'/2');if(h.burdenRefunds>=2)h.burden=undefined;}
      }
      if(kind!=='memo')cerydraAction(attacker,kind);const swan=find('1307');if(swan?.s.novaflare&&attacker===swan&&hasAttackTargets){
        for(const i of targets.filter(index=>allTargets().includes(index))){
          arcanaAdd(i,.65,5);
          if(kind==='basic'||isUltimate)blackSwanDefense(swan,i);
        }
      }if(swan?.s.eidolon>=6&&attacker!==swan&&hasAttackTargets)for(const i of targets)arcanaAdd(i);const c=find('1412');if(kind!=='memo'&&present(c)&&c.merit===attacker.id){if((c.cExtra||0)<20){c.cExtra=(c.cExtra||0)+1;hit(c,params(c.id,'04')[2]+(c.s.eidolon>=6?3:0),[targets[0]],'Керидра · дополнительный урон',{kind:'additional',element:'Wind'});}}
      const march=find('1224');if(kind!=='memo'&&march?.master===attacker.id)marchGain(march);
      const dhpt=find('1414');if(kind!=='memo'&&dhpt?.bondmate===attacker.id){energy(dhpt,6);if(dragon.active)dragon.distance=Math.max(0,dragon.distance-1500);}
      superBreak(attacker);
      const gallagher=find('1301');if(gallagher&&targets.some(i=>dummies[i].besottedUntil>dummies[i].turn)){const amount=params('1301','04')[1];for(const a of attacker===gallagher&&attacker.gallagherEnhanced?actors:[attacker])heal(a,amount,gallagher);}
      if(attacker.id==='1206'&&dummies.some(d=>d.maxToughness&&d.toughness===0)&&['basic','skill'].includes(kind))attacker.distance=Math.max(0,attacker.distance-1500);
      if(hasAttackTargets)hysiApply(targets.filter(i=>allTargets().includes(i)));
      const fugue=find('1225');if(hasFoxPrayer(attacker,fugue))for(const i of targets)if(chanceOf('fugue-defense',effectChance(fugue,1,i))){applyDefenseDebuff(fugue,i,'fugueDefUntil',2);}
      const herta=find('1401');if(herta){for(const i of targets)interpret(i);const two=actors.filter(a=>data.characters[a.id].path==='Mage').length>=2;energy(herta,3*Math.min(5,Math.max(two?3:0,targets.length)),'fixed');if(two){const i=targets.reduce((a,b)=>(dummies[a].interpret||0)>=(dummies[b].interpret||0)?a:b,targets[0]);interpret(i,data.characters[attacker.id].path==='Mage'?3:1);}}
      const trib=find('1403');if(trib){if(attacker!==trib)energy(trib,targets.length*1.5);if(trib.tribZoneUntil>trib.turn){const target=targets.reduce((best,i)=>dummies[i].hp>dummies[best].hp?i:best,targets[0]),baseDamage=stat(trib).hp*params(trib.id,'03')[2]*targets.length*(trib.ode==='tribbie'&&attacker===trib&&wasFollow?2:1)*(trib.s.eidolon>=2?1.2:1);for(let n=0;n<(trib.s.eidolon>=2?2:1);n++)hit(trib,0,[target],'Зона Трибби · дополнительный урон',{kind:'additional',baseDamage});if(trib.s.eidolon>=1&&tribDamage>0)trueHit(trib,tribDamage*.24,[target],'Трибби E1 · истинный урон');}}
      const wolf=find('1006');
      if(hasAttackTargets&&wolf&&!wolf.defeated&&(attacker===wolf||wolf.s.novaflare&&wolf.s.eidolon>=2))
        for(const i of targets)if(allTargets().includes(i))silverBug(wolf,i);
      if(attacker.id==='1209'&&hasAttackTargets){
        const p=params(attacker.id,'04'),target=targets[0];
        if(kind!=='followup')yanqingE1(attacker,target);
        const iceTargets=targets.filter(i=>(!boss||dummies[i].hp>0)&&hasWeakness(i,'Ice'));
        if(iceTargets.length)hit(attacker,.3,iceTargets,'Ледяная благодать',{kind:'additional'});
        if(kind!=='followup'&&attacker.soulUntil>=attacker.turn&&(!boss||dummies[target].hp>0)&&chanceOf('yanqing-followup',p[2])){queueTriggered('yanqingFollow',attacker,()=>{
          beginAction(attacker);attacker.followups++;
          energy(attacker,10);
          if(G)G.followupStart(attacker,actors);
          for(const share of [.3,.7]){
            if(boss&&dummies[target].hp<=0)break;
            hit(attacker,p[3]*share,[target],'Яньцин · бонус-атака',{followup:true,group:true,toughness:10*share});
          }
          if(G)G.followupEnd(attacker);
          yanqingE1(attacker,target);
          if((!boss||dummies[target].hp>0)&&chanceOf('yanqing-freeze',effectChance(attacker,p[5],target,'freeze'))){
            dummies[target].freeze={owner:attacker.id,coefficient:p[4]};
            debuffApplied(attacker,target);
          }
          afterAttack(attacker,false,'followup');
        });}
      }
      if(numby&&!find('1112').defeated&&!numby.acting&&targets.includes(numby.target)){if(wasFollow)numby.distance=Math.max(0,numby.distance-5000);if(numby.enhanced>0&&['basic','skill','ultimate'].includes(kind))numby.distance=Math.max(0,numby.distance-5000);}
      const avent=find('1304');if(avent&&attacker!==avent&&wasFollow&&attacker.avenShield?.expires>=attacker.turn&&(avent.bingo||0)<3){avent.bingo=(avent.bingo||0)+1;avent.blindBet=Math.min(10,(avent.blindBet||0)+1);avent.resource=avent.blindBet;}
      const jade=find('1314');if(jade){const debtor=kind!=='memo'&&jade.debtUntil>jade.turn&&(jade.debtor===attacker.id||(jade===attacker&&jade.s.eidolon>=6));if(debtor){hit(jade,params(jade.id,'02')[2],targets,'Сборщик долгов · дополнительный урон',{kind:'additional'});if(attacker!==jade)loseHP(attacker,stat(attacker).hp*.02);}if(!suppressJadeCharge&&(attacker===jade||debtor)){jade.jadeCharges=(jade.jadeCharges||0)+targets.length+(debtor&&jade.s.eidolon>=1?Math.max(0,3-targets.length):0);jade.resource=jade.jadeCharges;}}
      if(attacker.id==='1002'&&hasAttackTargets){attacker.danPen=false;if(chanceOf('dan-heng-speed',.5))buff(attacker,attacker.id,'danSpeed',{speedPct:.2},2);}
      if(G&&hasAttackTargets&&kind!=='memo')G.afterAttack(attacker);
      const robin=find('1309');
      if(robin&&!robin.defeated&&hasAttackTargets){
        energy(robin,params('1309','04')[1]+(robin.s.eidolon>=2?1:0));
        const target=targets.find(i=>allTargets().includes(i));
        if(robin.concertoUntil>now&&attacker!==robin&&target!==undefined){
          const boosted=robin.s.eidolon>=6&&robin.e6Hits<8;
          if(boosted)robin.e6Hits++;
          hit(robin,params('1309','03')[3],[target],'Концерт · дополнительный урон',{kind:'additional',fixedCritical:boosted?7:2.5});
        }
      }
      const luocha=find('1203');if(luocha&&luocha.fieldUntil>luocha.turn){const atk=stat(luocha).atk;for(const a of livingAllies())heal(a,a===attacker?atk*.18+240:atk*.07+93,luocha);}
      const fx=find('1220');if(fx&&fx!==attacker&&wasFollow&&fx.s.eidolon>=2&&(fx.e2Triggers||0)<6){fx.e2Triggers=(fx.e2Triggers||0)+1;fx.resource=Math.min(12,fx.resource+1);}if(fx&&!fx.defeated&&hasAttackTargets&&!(attacker.id==='1220'&&isUltimate)){attacks++;if(attacks%2===0)fx.resource=Math.min(12,fx.resource+1);}
      if(hasAttackTargets&&kind!=='memo')addBlessingDamage(attacker,targets[0]);
      const archer=find('1015'),remainingTargets=archer?allTargets():[];
      if(archer&&!archer.defeated&&attacker!==archer&&archer.archerCharge>0&&hasAttackTargets&&remainingTargets.length){queueTriggered('archerFollow',archer,()=>{
        const living=allTargets();if(archer.archerCharge<=0||!living.length)return;
        const target=living.includes(targets[0])?targets[0]:living[pick('archer-followup-retarget',living.length)];
        archer.archerCharge--;archer.resource=archer.archerCharge;archer.followups++;beginAction(archer);energy(archer,5);gainSP();
        hit(archer,params(archer.id,'04')[0],[target],'Арчер · бонус-атака',{followup:true,toughness:10});afterAttack(archer,false,'followup');
      });}
      const moze=find('1223');if(moze?.departed&&targets.includes(moze.prey)&&(attacker!==moze||isUltimate)){const prey=moze.prey;if(moze.s.eidolon>=1)energy(moze,2);hit(moze,params(moze.id,'04')[0],[prey],'Моцзэ · дополнительный урон',{kind:'additional',toughness:0});if(moze.departed){moze.mozeCharge--;moze.mozeSpent++;moze.resource=moze.mozeCharge;if(moze.mozeSpent%3===0)mozeFollow(moze,prey);if(moze.departed&&moze.mozeCharge===0)leavePrey(moze);}}
      const dh=find('1321');if(dh?.s.eidolon>=1&&attacker.id===dh.partner){for(const i of targets)if(dummies[i].maxToughness&&!dummies[i].dahliaE1){dummies[i].dahliaE1=true;reduceToughness(attacker,i,clamp(dummies[i].maxToughness*.25,10,300)/efficiency(attacker));}superBreak(attacker);}if(dh&&attacker.id===dh.partner&&!dh.dahliaUsed){queueTriggered('dahliaFollow',dh,()=>{if(dh.dahliaUsed)return;dh.dahliaUsed=true;dh.followups++;dh.actionKind='followup';beginAction(dh);if(G)G.followupStart(dh,actors);for(let n=0;n<5+(dh.s.eidolon>=4?5:0);n++){energy(dh,2);hit(dh,params(dh.id,'04')[0],[randomTarget()],'Георгина · бонус-атака',{followup:true,group:true,toughness:3,superRate:2});}if(G)G.followupEnd(dh);if(dh.s.eidolon>=4)for(const d of dummies)d.dahliaVulnUntil=d.turn+2;if(dh.s.eidolon>=6)attacker.distance=Math.max(0,attacker.distance-2000);dh.dahliaFuas=(dh.dahliaFuas||0)+1;if(dh.dahliaFuas%2===1)gainSP();afterAttack(dh,false,'followup');});}
      const x=find('1214'),karmaCap=x?.s.eidolon>=6?6:8;if(x&&x.karma>=karmaCap&&!x.xueyiActing){queueTriggered('xueyiFollow',x,()=>{if(x.xueyiActing||x.karma<karmaCap)return;x.xueyiActing=true;x.karma=Math.min(6,x.karma-karmaCap);x.followups++;beginAction(x);if(G)G.followupStart(x,actors);for(let n=0;n<3;n++)hit(x,params(x.id,'04')[1],[randomTarget()],'Сюэи · бонус-атака',{followup:true,group:true,toughness:5,bonus:x.s.eidolon>=1?.4:0});if(x.s.eidolon>=2)heal(x,stat(x).hp*.05);energy(x,6);if(G)G.followupEnd(x);afterAttack(x,false,'followup');x.xueyiActing=false;});}
      const hm=find('1003');if(hm&&hm.himekoCharges>=3&&!hm.himekoActing){queueTriggered('himekoFollow',hm,()=>{if(hm.himekoActing||hm.himekoCharges<3)return;hm.himekoActing=true;hm.himekoCharges-=3;hm.followups++;beginAction(hm);if(hm.s.eidolon>=1)buff(hm,hm.id,'himekoE1',{speedPct:.2},2);hit(hm,params('1003','04')[0],allTargets(),'Химеко · бонус-атака',{followup:true,toughness:10});energy(hm,10);himekoBurn(hm,allTargets());afterAttack(hm,false,'followup');hm.himekoActing=false;});}
      if(fx&&!fx.defeated&&attacker!==fx&&hasAttackTargets&&fx.fuaReady&&allTargets().length){fx.fuaReady=false;feixiaoFollow(fx,allTargets().includes(targets[0])?targets[0]:randomTarget());}
      const kafka=find('1005');if(kafka&&!kafka.defeated&&attacker!==kafka&&hasAttackTargets&&allTargets().includes(targets[0])&&(kafka.s.novaflare?kafka.kafkaCharges>0:kind==='basic'&&kafka.fuaReady))kafkaFollow(kafka,targets[0]);
      if(hasAttackTargets)hertaFollow(find('1013'));
      const ratio=find('1305');if(ratio&&!ratio.defeated&&attacker!==ratio&&ratio.ratioMarks>0&&hasAttackTargets&&
        targets.includes(ratio.ratioTarget)&&allTargets().includes(ratio.ratioTarget)){
        ratio.ratioMarks--;ratioFollow(ratio,ratio.ratioTarget);
      }
      if(avent)aventFollow(avent);if(jade)jadeFollow(jade);const cipher=find('1406');
      if(cipher&&!cipher.defeated&&attacker!==cipher&&hasAttackTargets){
        const patron=cipherPatron(cipher);
        if(targets.includes(patron)){
          if(cipher.s.eidolon>=4)hit(cipher,.5,[patron],'Цифер E4 · дополнительный урон',{kind:'additional',toughness:0});
          if(!cipher.cipherUsed&&allTargets().includes(patron)){queueTriggered('cipherFollow',cipher,()=>{
            if(cipher.cipherUsed||!allTargets().includes(patron))return;
            cipher.cipherUsed=true;cipher.followups++;beginAction(cipher);energy(cipher,5);
            if(cipher.s.eidolon>=1)buff(cipher,cipher.id,'cipherE1',{atk:.8},2);
            if(G)G.followupStart(cipher,actors);
            hit(cipher,params(cipher.id,'04')[0],[patron],'Цифер · бонус-атака',{followup:true,extraCritDamage:1,bonus:cipher.s.eidolon>=6?3.5:0});
            if(G)G.followupEnd(cipher);
            afterAttack(cipher,false,'followup');
          });}
        }
      }settleHP();if(!copying)attacker.peerageOriginal=false;
      if(march?.s.eidolon>=2&&march.master===attacker.id&&['basic','skill'].includes(kind)&&march.marchE2Turn!==march.turn){march.marchE2Turn=march.turn;marchFollow(march,attacker,targets[0]??0);}
      const bronya=find('1101');
      if(present(bronya)&&bronya.s.eidolon>=4&&attacker!==bronya&&kind==='basic'&&bronya.e4Turn!==bronya.turn&&hasAttackTargets){
        // The multi-target branch retargets AllDarkTeam, not just enemies hit.
        const living=allTargets();
        const candidates=living.filter(i=>(targets.length>1||i===targets[0])&&hasWeakness(i,'Wind'));
        const index=candidates[pick('bronya-e4-target',candidates.length)],enemy=dummies[index];
        if(enemy)queueTriggered('bronyaFollow',bronya,()=>{
          if(!present(bronya)||controlled(bronya)||bronya.e4Turn===bronya.turn||enemy!==dummies[index]||!allTargets().includes(index))return;
          bronya.e4Turn=bronya.turn;beginAction(bronya);bronya.followups++;
          energy(bronya,5);
          hit(bronya,params('1101','01')[0]*.8,[index],'Броня E4 · бонус-атака',{followup:true});
          afterAttack(bronya,false,'followup');
        });
      }
      activeActor=null;
    }
    function activeShocks(enemy){return shockKeys.map(key=>enemy[key]).filter(shock=>shock?.expires>enemy.turn);}
    function servalTalent(actor){
      const targets=allTargets().filter(i=>dotTypes(i).has('shock'));
      if(targets.length){hit(actor,params('1103','04')[0],targets,'Талант Сервал',{kind:'additional',toughness:0});if(actor.s.eidolon>=2)energy(actor,4);}
    }
    function ult(actor){
      beginAction(actor);
      if(scenario.audit&&resourceRules.alternate[actor.id]){
        const cost=actor.id==='1407'?actor.resource:resourceRules.threshold(actor);
        record(actor,'Расход особого ресурса · сверхспособность',0,'resource-use',null,
          {recipient:actor.id,before:actor.resource,cost,after:Math.max(0,actor.resource-cost)});
      }
      actor.ultimateKey=actor.actionKey;if(['1415','1506'].includes(actor.id)){actor.ults++;finalUlt(actor);return;}if(actor.id==='1014'){actor.kingUltActive=actor.kingUlt;actor.kingUlt=false;}const p=params(actor.id,'03'),all=dummies.map((_,i)=>i);actor.ults++;
      if(actor===aeon){aeonUlt(actor);return;}
      if(actor.id==='1308'){
        actor.resource-=9;
        if(scenario.audit)record(actor,'Рассечённый сон · сверхспособность',0,'resource',null,{before:actor.resource+9,after:actor.resource});
        actor.acheronUlting=true;
        for(let n=0;n<3;n++){
          const i=mostKnots();if(i===undefined)break;
          const removed=Math.min(3,dummies[i].knots||0);
          if(removed){
            actor.acheronStacks=Math.min(3,(actor.acheronStacks||0)+1);
            buff(actor,actor.id,'thunderCore',{damage:actor.acheronStacks*.3},3);
            dummies[i].knots-=removed;
          }
          hit(actor,p[0],[i],'Клинок дождя');
          if(removed)hit(actor,p[1]*(removed+1),allTargets(),'Клинок дождя · узлы');
        }
        hit(actor,p[2],allTargets(),'Стигийское возрождение');
        for(let n=0;n<6&&allTargets().length;n++)hit(actor,.25,[randomTarget()],'Ядро грома · дополнительный удар');
        for(const d of dummies)d.knots=0;
        afterAttack(actor,true);actor.acheronUlting=false;return;
      }
      if(actor.id==='1221'){useEnergy(actor,120);energy(actor,5,'ultimate');actor.parry=true;actor.parryAt=eventSerial;for(const d of dummies)d.tauntUntil=d.turn+1;debuffApplied(actor);record(actor,'Юньли · Блок');return;}
      if(actor.id==='1220')huohuoHeal(actor);
      if(actor.id==='1220'){
        actor.resource-=6;
        if(G)G.followupStart(actor,actors);
        for(let i=0;i<p[2];i++){
          const unbroken=dummies[0].toughness>0;
          const strike=data.character_skills[unbroken?'122009':'122008'].params[actor.s.eidolon>=3?11:9];
          hit(actor,strike[0]+strike[1],[0],'Ульта Фэйсяо · удар',{
            extraCritDamage:.36,followup:true,ultimate:true,group:true,toughness:unbroken?10:5,originalMultiplier:actor.s.eidolon>=1?1+Math.min(5,i)*.1:1
          });
        }
        hit(actor,p[0],[0],'Ульта Фэйсяо · завершение',{extraCritDamage:.36,followup:true,ultimate:true,group:true,toughness:0,originalMultiplier:actor.s.eidolon>=1?1.5:1});
        if(G)G.followupEnd(actor);
        afterAttack(actor,true);
        return;
      }
      useEnergy(actor,data.characters[actor.id].max_sp);energy(actor,5,'ultimate');huohuoHeal(actor);
      if(actor===ellen){
        ensureMark();
        const marked=allTargets().filter(i=>dummies[i].biteMark);
        hit(actor,p[0],allTargets(),'Добро пожаловать в ледниковый период',{toughness:20});
        if(marked.length)hit(actor,p[1],marked,'След от укуса · сверхспособность',{toughness:0});
        afterAttack(actor,true);return;
      }
      if(actor===astra){
        actor.zoneUntil=actor.turn+p[1];
        hit(actor,p[0]*(actor.s.eidolon>=4?2:1),allTargets(),'Звёздная ночь на бис',{toughness:20});
        afterAttack(actor,true);return;
      }
      if(finalUlt(actor)||sixthUlt(actor)||fifthUlt(actor)||batchUlt(actor)||breakUlt(actor))return;
      if(actor.id==='1222'){for(const d of dummies)d.befogUntil=d.turn+p[4];debuffApplied(actor);if(actor.s.eidolon>=2)for(const a of actors)buff(a,actor.id,'lingshaE2',{breakEffect:.4},3);hit(actor,p[0],all,'Ульта Линша');for(const a of livingAllies())heal(a,stat(actor).atk*p[1]+p[2],actor);if(fuyuan.actions>0)fuyuan.distance=0;afterAttack(actor,true);}
      else if(actor.id==='1225'){hit(actor,p[0],all,'Ульта Фуги',{ignoreWeakness:true});if(actor.s.eidolon>=2)for(const ally of actors)ally.distance=Math.max(0,ally.distance-2400);afterAttack(actor,true);}
      else if(actor.id==='1307'){for(const d of dummies){d.epiphanyUntil=d.turn+2;d.epiphanyUsed=false;d.swanEnergyUsed=false;}debuffApplied(actor);hit(actor,p[0],all,'Ульта Чёрного Лебедя');afterAttack(actor,true);}
      else if(actor.id==='1401'){const sorted=dummies.map(d=>d.interpret||1).sort((a,b)=>b-a);all.forEach(i=>dummies[i].interpret=sorted[i]);hit(actor,p[0]+(actor.answers||0)*.01+(actor.s.eidolon>=6?(all.length===1?4:all.length===2?2.5:1.4):0),all,'Ульта Великой Герты');buff(actor,actor.id,'hertaUlt',{atk:.8},3);actor.inspiration=Math.min(4,(actor.inspiration||0)+(actor.s.eidolon>=2?2:1));actor.distance=0;afterAttack(actor,true);}
      else if(actor.id==='1403'){const before=stat(actor).hp;actor.tribZoneUntil=actor.turn+2;addHP(actor,Math.max(0,stat(actor).hp-before));actor.tribSeen=new Set();hit(actor,0,all,'Ульта Трибби',{baseDamage:stat(actor).hp*p[0]});afterAttack(actor,true);}
      else if(actor.id==='1405'){for(const d of dummies)d.sublimationUntil=d.turn+1;debuffApplied(actor);hit(actor,p[0],all,'Ульта Анаксы');afterAttack(actor,true);}
      else if(actor.id==='1406'){
        const bank=actor.bank||0,primary=enemyFor(actor),targets=[primary,...allTargets().filter(i=>Math.abs(i-primary)===1)];
        actor.patron=primary;actor.bank=actor.s.eidolon>=6?bank*.2:0;actor.cipherUlting=true;
        record(actor,'Цифер · запись '+bank);
        hit(actor,p[0],[primary],'Ульта Цифер · первый удар',{toughness:30});
        trueHit(actor,bank*p[1],[primary],'Цифер · истинный урон 25%');
        hit(actor,p[3],targets,'Ульта Цифер · взрыв',{toughness:20});
        trueHit(actor,bank*p[2],targets,'Цифер · истинный урон 75%');
        actor.cipherUlting=false;afterAttack(actor,true);
      }
      else if(actor.id==='1410'){actor.hysiUntil=actor.turn+3;gainSP();debuffApplied(actor);hit(actor,p[0],all,'Ульта Гисиленсы');detonate(all,1.5);afterAttack(actor,true);}
      else if(actor.id==='1006'){
        const targets=actor.s.novaflare?allTargets():[0];
        for(const i of targets)if(chanceOf('silver-wolf-ultimate',effectChance(actor,p[1],i)))applyDefenseDebuff(actor,i,'swUltUntil',p[3]);
        hit(actor,p[0],targets,'Ульта Серебряного Волка',{toughness:actor.s.novaflare?20:30});
        const counts=targets.map(i=>Math.min(5,debuffCount(i)));
        if(actor.s.eidolon>=1)energy(actor,7*Math.min(5,counts.reduce((sum,count)=>sum+count,0)));
        if(actor.s.eidolon>=4)targets.forEach((i,index)=>{if(counts[index])hit(actor,.2*counts[index],[i],'Серебряный Волк E4 · дополнительный урон',{kind:'additional',toughness:0});});
        afterAttack(actor,true);
      }
      else if(actor.id==='1107'){actor.counterCharges=p[4]+(actor.s.eidolon>=6?1:0);if(actor.s.eidolon>=2)buff(actor,actor.id,'claraE2',{atk:.3},2);actor.counterAggroUntil=actor.turn+p[2];record(actor,'Клара · усиление контратаки');}
      else if(actor.id==='1112'){numby.enhanced=p[3]+(actor.s.eidolon>=6?1:0);record(actor,'Счетовод · Поразительный рост');}
      else if(actor.id==='1209'){buff(actor,actor.id,'yanUlt',{crit:p[0],critDamage:actor.soulUntil>=actor.turn?p[1]:0},1);hit(actor,p[2],[enemyFor(actor)],'Ульта Яньцина',{toughness:30});afterAttack(actor,true);}
      else if(actor.id==='1213'){ilHits(actor,[.3,.3,.4],p[0],p[1],false,true);actor.squama=Math.min(p[3]+(actor.s.exEidolon?1:0),(actor.squama||0)+p[2]+(actor.s.eidolon>=2?1:0));if(actor.s.eidolon>=2)actor.distance=0;actor.resource=actor.squama;afterAttack(actor,true);}
      else if(actor.id==='1217'){if(actor.s.novaflare)huohuoProvision(actor,params(actor.id,'04')[0]);for(const a of actors)if(a!==actor){const max=data.characters[a.id].max_sp;energy(a,max*p[0],'ally-percent',actor);buff(a,actor.id,'huohuoUlt',{atk:p[1]+(actor.s.novaflare&&max>=160?.24:0)},p[2]);assist(a,actor);}record(actor,'Хохо · энергия и ATK команды');}
      else if(actor.id==='1218'){const max=Math.max(0,...dummies.map(d=>d.ashenBurn?d.ashStacks||0:0));for(const d of dummies)if(max){d.ashStacks=max;setDot(d,'ashenBurn',{owner:actor.id,expires:d.turn+2,coefficient:params('1218','04')[5]+(actor.s.eidolon>=2?3:0)});}actor.jiaoZoneUntil=actor.turn+p[3];actor.jiaoTriggers=0;hit(actor,p[0],all,'Ульта Цзяоцю');ash(actor,all);afterAttack(actor,true);}
      else if(actor.id==='1304'){actor.blindBet=Math.min(10,(actor.blindBet||0)+1+pick('aventurine-bet',p[0]));actor.resource=actor.blindBet;dummies[0].panicUntil=dummies[0].turn+p[3];debuffApplied(actor);hit(actor,0,[0],'Ульта Авантюрина',{baseDamage:stat(actor).def*p[1]});if(actor.s.eidolon>=1)aventShield(actor,...params('1304','02').slice(0,2));afterAttack(actor,true);}
      else if(actor.id==='1313'){const target=focusFor(actor);actor.beatified=target.id;actor.beatifiedUntil=actor.turn+p[2];actor.beatifiedCD=stat(actor).critDamage*p[1]+p[3];if(actor.s.eidolon>=2&&actor.ults===1){gainSP();gainSP();}if(actor.s.eidolon>=6)sundayCrit(target,actor);energy(target,Math.max(40,data.characters[target.id].max_sp*p[0]),'ally-percent',actor);targetedRelics(actor,target);assist(target,actor);record(actor,'Блаженный → '+data.characters[target.id].name);}
      else if(actor.id==='1314'){if(actor.s.eidolon>=4)buff(actor,actor.id,'jadeE4',{},3);hit(actor,p[2],all,'Ульта Яшмы');actor.jadeEnhanced=p[1];afterAttack(actor,true);}
      else if(actor.id==='1004'&&actor.s.novaflare)weltNovaUltimate(actor,p);
      else if(actor.id==='1004'){
        for(const i of allTargets())if(chanceOf('welt-vulnerability',effectChance(actor,1,i))){dummies[i].weltVulnUntil=dummies[i].turn+2;debuffApplied(actor,i);}
        for(const share of [.1,.9]){
          const targets=allTargets(),slowedTargets=targets.filter(slowed);
          for(const i of targets)hit(actor,p[0]*share,[i],'Ульта Вельта',{bonus:dummies[i].maxToughness&&dummies[i].toughness===0?.2:0,toughness:20*share});
          weltTalent(actor,slowedTargets);
        }
        for(const i of allTargets())if(chanceOf('welt-imprison',effectChance(actor,p[2],i,'imprisonment'))){const d=dummies[i];d.imprisonedUntil=d.turn+1;d.distance+=10000*p[1];debuffApplied(actor,i);}
        energy(actor,10);if(actor.s.eidolon>=1)actor.weltEcho=2;afterAttack(actor,true);}
      else if(actor.id==='1302'){const q=data.character_skills['130214'].params[actor.s.eidolon>=5?11:9];if(actor.s.eidolon>=2&&all.length>=3)buff(actor,actor.id,'argentiE2',{atk:.4},1);hit(actor,q[0],all,'Аргенти · полная ульта');argentiTalent(actor,all.length);for(let i=0;i<q[1];i++){hit(actor,q[2],[randomTarget()],'Аргенти · отскок ульты');argentiTalent(actor,1);}afterAttack(actor,true);}
      else if(actor.id==='1212'){const enhanced=actor.transmigration;
        if(actor.s.novaflare)jingliuNovaAttack(actor,p[0],p[2],'Ульта Цзинлю',enhanced?.2:0);
        else jingliuOriginalBlast(actor,p,'Ульта Цзинлю',enhanced?.2:0);
        if(actor.s.eidolon>=2)actor.jingliuE2=true;jingliuGain(actor,p[1]);afterAttack(actor,true);settleHP();}
      else if(actor.id==='1303'){actor.meiUltUntil=actor.turn+p[1]+(actor.s.eidolon>=6?1:0);for(const a of actors)assist(a,actor);record(actor,'Зона Жуань Мэй · пробитие RES');}
      else if(actor.id==='1309'){actor.e6Hits=0;actor.concertoATK=stat(actor).atk*p[0]+p[2];actor.concertoUntil=now+10000/p[1];for(const a of actors){if(actor.s.eidolon>=4)cleanseControl(a,actor);if(a!==actor)a.distance=0;assist(a,actor);}record(actor,'Концерт · продвижение команды и отсчёт SPD 90');}
      else if(actor.id==='1306'){const recovered=(actor.s.novaflare?6:p[1])+(actor.s.eidolon>=4?1:0);const overflow=gainSP(recovered,'ultimate',actor);if(actor.s.novaflare)actor.spReserve=Math.min(p[4],(actor.spReserve||0)+overflow);for(const a of actors){buff(a,actor.id,'cipher',{cipher:1},(actor.s.novaflare?3:p[3]+(actor.s.eidolon>=1?1:0)));assist(a,actor);}if(actor.s.eidolon>=6){const donor=actors.find(a=>a.buffs.some(b=>b.key==='sparkleSkill'&&b.expires>=a.turn));const shared=donor?.buffs.find(b=>b.key==='sparkleSkill'&&b.expires>=donor.turn);if(shared)sparkleSkillBuff(actor,donor,shared.values.critDamage,Math.max(1,shared.expires-donor.turn));}record(actor,'Искорка · +'+recovered+' SP и Шифр');}
      else if(actor.id==='1203'){for(const i of all)dispelEnemy(actor,i);hit(actor,p[0],all,'Ульта Лочи');if(actor.s.eidolon>=6){for(const d of dummies)d.luochaResUntil=d.turn+2;debuffApplied(actor);}luochaFlower(actor);afterAttack(actor,true);}
      else if(actor.id==='1211'){if(actor.s.eidolon>=2)buff(actor,actor.id,'bailuE2',{healing:.15},2);for(const a of livingAllies()){a.vigorUntil=a.vigorUntil>a.turn?a.vigorUntil+1:a.turn+p[2];a.vigorHeals=params(actor.id,'04')[4]+1;heal(a,stat(actor).hp*p[0]+p[1],actor);assist(a,actor);}record(actor,'Ульта Байлу · лечение и Бодрость');}
      else if(actor.id==='1104'){const shield=(stat(actor).def*p[0]+p[2])*shieldScale(actor);for(const a of actors){giveShield(a,'shield',{amount:shield,expires:a.turn+p[1],source:actor.id});finalHealing(a,actor);assist(a,actor);}record(actor,'Щит Гепарда · '+shield.toFixed(2));}
      else if(actor.id==='1208'){hit(actor,0,all,'Ульта Фу Сюань',{baseDamage:stat(actor).hp*p[0]+(actor.s.eidolon>=6?2*Math.min(actor.matrixLoss||0,stat(actor).hp*1.2):0)});actor.matrixLoss=0;actor.reversals=Math.min(2,(actor.reversals||0)+1);for(const a of actors)if(a!==actor){heal(a,stat(actor).hp*.05+133,actor);assist(a,actor);}afterAttack(actor,true);settleHP();}
      else if(actor.id==='1101'){const cd=stat(actor).critDamage;for(const target of actors){buff(target,actor.id,'bronyaUlt',{atk:p[0],critDamage:p[1]*cd+p[2]},p[3]);assist(target,actor);}record(actor,'Ульта Брони · баф команды');}
      else if(actor.id==='1202'){const target=focusFor(actor);energy(target,(p[0]+(actor.s.eidolon>=6?10:0)),'ally-fixed',actor);buff(target,actor.id,'tingyunUlt',{damage:p[2]},p[1]);targetedRelics(actor,target);assist(target,actor);record(actor,'Ульта Тинъюнь → '+data.characters[target.id].name);}
      else if(actor.id==='1009'){if(actor.s.eidolon>=2)actor.keepCharges=true;for(const target of actors){buff(target,actor.id,'astaUlt',{speed:p[0]},p[1]);assist(target,actor);}record(actor,'Ульта Асты · скорость');}
      else if(actor.id==='1106'){hit(actor,p[3],all,'Ульта Пелы');for(const i of allTargets())if(chanceOf('pela-exposed',effectChance(actor,p[0],i)))applyDefenseDebuff(actor,i,'exposed',p[2]);record(actor,'Ослабление DEF');afterAttack(actor,true);}
      else if(actor.id==='1102'){
        seeleBoost(actor);
        const index=allTargets()[0];
        const damage=hit(actor,p[0],[index],'Ульта Зеле',{toughness:30});
        afterAttack(actor,true);
        if(actor.s.eidolon>=6&&dummies[index]&&(!boss||dummies[index].hp>0)){
          const d=dummies[index];d.seeleFlurryUntil=d.turn+(actor.s.novaflare?3:1);
          d.seeleFlurryDamage=damage*(actor.s.novaflare?.3:.15);debuffApplied(actor,index);
        }
      }
      else if(actor.id==='1103'){
        hit(actor,p[0],all,'Ульта Сервал');
        for(const i of allTargets()){
          const d=dummies[i],shocks=activeShocks(d),breakShock=d.breakStatuses?.Thunder;
          for(const shock of shocks)shock.expires+=p[1];
          if(breakShock?.remaining>0)breakShock.remaining+=p[1];
          if(!dotTypes(i).has('shock')&&actor.s.eidolon>=4&&chanceOf('serval-e4',effectChance(actor,1,i,'shock'))){
            const skill=params(actor.id,'02');setDot(d,'shock',{owner:actor.id,expires:d.turn+skill[3],coefficient:skill[4]});debuffApplied(actor,i);
          }
        }
        servalTalent(actor);afterAttack(actor,true);
      }
      else if(actor.id==='1013'){for(const i of allTargets())hit(actor,p[0],[i],'Ульта Герты',{bonus:dummies[i].freeze||dummies[i].breakFrozen?.2:0,toughness:20});if(actor.s.eidolon>=6)buff(actor,actor.id,'hertaE6',{atk:.25},1);afterAttack(actor,true);}
      else if(actor.id==='1003'){const living=allTargets();hit(actor,p[0],living,'Ульта Химеко');if(boss)energy(actor,p[1]*living.filter(i=>dummies[i].hp<=0).length);if(actor.s.eidolon>=6)for(let n=0;n<2;n++)hit(actor,p[0]*.4,[pick('himeko-e6',all.length)],'Химеко E6 · отскок',{toughness:0});himekoBurn(actor,all);afterAttack(actor,true);}
      else if(actor.id==='1005'){if(actor.s.novaflare)kafkaRecharge(actor);hit(actor,p[0],all,'Ульта Кафки');for(const i of all)kafkaShock(actor,i);detonate(all,p[4]);afterAttack(actor,true);}
      else if(actor.id==='1204'){hit(actor,p[0],all,'Ульта Цзин Юаня');lordAdd(actor,p[1],12);afterAttack(actor,true);}
      else if(actor.id==='1305'){
        const marked=enemyFor(actor);
        hit(actor,p[0],[marked],'Ульта Рацио');
        actor.ratioTarget=marked;
        actor.ratioMarks=allTargets().includes(marked)?p[1]+(actor.s.eidolon>=6?1:0):0;
        afterAttack(actor,true);
      }
      else if(actor.id==='1205'){const s=stat(actor),next=s.hp*.5;if(actor.currentHP>next)loseHP(actor,actor.currentHP-next);else if(next>actor.currentHP){actor.currentHP=next;releaseMoon(actor,'hp-gain');}const lost=actor.hpLost;hit(actor,0,[0],'Ульта Блэйда',{baseDamage:(actor.s.novaflare?s.hp*p[0]:s.atk*p[0]+s.hp*p[1])+lost*(p[4]+(actor.s.eidolon>=1?1.5:0))});if(all.length>1)hit(actor,0,all.slice(1,3),'Ульта Блэйда · соседние цели',{baseDamage:(actor.s.novaflare?s.hp*p[2]:s.atk*p[2]+s.hp*p[3])+lost*p[5]});actor.hpLost=actor.s.novaflare?lost*.5:0;afterAttack(actor,true);bladeFollow(actor);}
      else if(actor.id==='1002'){const enemy=enemyFor(actor);hit(actor,p[0]+(slowed(enemy)?p[1]:0),[enemy],'Ульта Дань Хэна',{toughness:30});afterAttack(actor,true);}
      else if(actor.id==='1109'){hit(actor,p[0],[0],'Ульта Хук',{toughness:30});hookTalent(actor,[0]);actor.hookEnhanced=true;actor.distance=Math.max(0,actor.distance-2000);energy(actor,5);afterAttack(actor,true);}
      else if(actor.id==='1210'){hit(actor,p[0],all,'Ульта Гуйнайфэнь');detonate(all,p[1],true);afterAttack(actor,true);}
      else if(actor.id==='1105'){for(const a of actors){const low=a.currentHP<=stat(a).hp*.3;heal(a,stat(actor).hp*p[0]+p[1],actor);if(low&&actor.s.eidolon>=2)a.natashaE2=actor.id;assist(a,actor);}record(actor,'Ульта Наташи · лечение');}
    }
    function waitForUltimate(actor){
      if(scenario.rotation?.actor!==actor.id||scenario.rotation.ultimate!=='buff')return false;
      const offensiveBuff=actor.buffs.some(buff=>buff.source!==actor.id&&buff.expires>=actor.turn&&
        ['atk','flatAtk','damage','crit','critDamage','resPen'].some(key=>buff.values[key]>0));
      const since=actor.ultimateReadyAt??now;
      actor.ultimateReadyAt=since;
      if(offensiveBuff||now-since>=100||horizon-now<=25){
        actor.ultimateReadyAt=null;
        if(scenario.audit&&now>since)record(actor,'Сверхспособность после ожидания',0,'decision',null,
          {reason:offensiveBuff?'Действует атакующий баф':'Истёк срок ожидания',waitAV:now-since});
        return false;
      }
      if(scenario.audit&&since===now&&actor.ultimateWaitEvent!==eventSerial){
        actor.ultimateWaitEvent=eventSerial;
        record(actor,'Сверхспособность отложена',0,'decision',null,{reason:'Ожидание атакующего бафа'});
      }
      return true;
    }
    function runUlts(){if(!entryReady||enemyActionDepth||extraActionDepth||settlingFinal||find('1102')?.seeleExtraActive)return;settleFinal();if(extraTurns.length&&!novaUltimateWindow)return;if(boss){settleEncounter();if(boss.result!=='timeout')return;}if(find('1102')?.seeleExtraPending&&!form.active)return;
      settleFinal();if(form.active||find('1102')?.seeleExtraPending)return;
      let fired=true,guard=0;
while(fired){fired=false;for(const actor of [...actors].sort((a,b)=>(models[b.id].role==='support')-(models[a.id].role==='support'))){if(form.active)break;if(actor.defeated||controlled(actor))continue;if(actor.id==='1507'&&actor.rageUntil>now&&actor.energy<data.characters[actor.id].max_sp)continue;if(actor.id==='1310'&&actor.combustionUntil>now)continue;if(actor.id==='1317'&&actor.ink>0)continue;if(actor.id==='1221'&&actor.parry)continue;if(['1313','1512'].includes(actor.id)&&actors.length===1)continue;if(actor.id==='1503'&&focusFor(actor)===actor)continue;if(actor.id==='1309'&&actor.concertoUntil>now)continue;if(actor.id==='1105'&&actors.every(a=>a.currentHP>=stat(a).hp*.7))continue;if(readyToUlt(actor)&&!waitForUltimate(actor)){if(guard++>=100)timeline.limit('ultimates',100);const previous=actor.actionKind;actor.actionKind='ultimate';if(G)G.beforeUltimate(actor);ult(actor);if(G)G.afterUltimate(actor);afterUlt(actor);melody(actor);linkAfterUlt(actor);actor.actionKind=previous;fired=true;settleFinal();if(extraTurns.length&&!novaUltimateWindow)return;if(boss){settleEncounter();if(boss.result!=='timeout')return;}if(find('1102')?.seeleExtraPending)return;}}}

    }
    function castRegularSkill(actor,opening=false){const target=focusFor(actor),p=params(actor.id,'02');
if(G&&actor.id!=='1405')G.beforeSkill(actor);if(!opening&&!['1205','1405'].includes(actor.id))energy(actor,actor.id==='1212'?20:30);
        if(actor===ellen){
          bite(p[2],'Навык');biteMark(enemyFor(actor));
          blast(actor,p[0],p[1],'Метель особого приготовления');afterAttack(actor);
        }
        else if(actor===astra)astraSkill(actor);
        else if(actor.id==='1221'){heal(actor,stat(actor).atk*p[2]+p[3]);hit(actor,p[0],[0],'Навык Юньли');if(dummies.length>1)hit(actor,p[1],allTargets().slice(1,3),'Навык Юньли · соседние цели');afterAttack(actor);}
        else if(actor.id==='1222'){hit(actor,p[0],allTargets(),'Навык Линша');for(const a of livingAllies())heal(a,stat(actor).atk*p[1]+p[2],actor);if(!fuyuan.actions)fuyuan.distance=10000;fuyuan.actions=Math.min(5,fuyuan.actions+3);actor.fuyuanActive=true;actor.lastHPSeen=hpLossSerial;fuyuan.distance=Math.max(0,fuyuan.distance-2000);afterAttack(actor);}
        else if(actor.id==='1225'){actor.fugueUntil=actor.turn+3;actor.prayer=target.id;if(!actor.fugueFirst){actor.fugueFirst=true;gainSP(1,'refund',actor);}targetedRelics(actor,target);assist(target,actor);record(actor,'Фуга · Молитва лисы');}
        else if(actor.id==='1307'){
          const main=enemyFor(actor),adjacent=allTargets().filter(i=>Math.abs(i-main)===1);
          hit(actor,p[0],[main],'Навык Чёрного Лебедя',{toughness:20});
          if(adjacent.length)hit(actor,p[0],adjacent,'Навык Чёрного Лебедя · соседние цели',{toughness:10});
          for(const i of [main,...adjacent]){
            if(!allTargets().includes(i))continue;
            if(!actor.s.novaflare){const types=dotTypes(i);arcanaAdd(i,1);for(const t of types)arcanaAdd(i);}
            blackSwanDefense(actor,i);
          }
          afterAttack(actor);
        }
        else if(actor.id==='1308'){acheronGain(p[2]);hit(actor,p[0],[0],'Навык Ахерон');if(dummies.length>1)hit(actor,p[1],allTargets().slice(1,3),'Навык Ахерон · соседние цели');afterAttack(actor);}
        else if(actor.id==='1401')hertaSkill(actor);
        else if(actor.id==='1403'){actor.sanctifyUntil=actor.turn+p[1];for(const a of actors)assist(a,actor);record(actor,'Трибби · Освящение');}
        else if(actor.id==='1405'){const target=anaxaSkill(actor);if(target!==undefined)queueTriggered('anaxaAutomatic',actor,()=>anaxaSkill(actor,target));}
        else if(actor.id==='1406'){const primary=enemyFor(actor),adjacent=allTargets().filter(i=>Math.abs(i-primary)===1);actor.patron=primary;let applied=false;for(const i of [primary,...adjacent])if(chanceOf('cipher-weakness',effectChance(actor,1.2,i))){dummies[i].cipherWeakUntil=dummies[i].turn+2;debuffApplied(actor,i);applied=true;}if(applied)buff(actor,actor.id,'cipherAtk',{atk:.3},2);hit(actor,p[0],[primary],'Навык Цифер');if(adjacent.length)hit(actor,p[1],adjacent,'Навык Цифер · соседние цели');afterAttack(actor);}
        else if(actor.id==='1410'){for(const i of allTargets())if(chanceOf('hysilens-vulnerability',effectChance(actor,1,i))){dummies[i].hysiVulnUntil=dummies[i].turn+3;debuffApplied(actor,i);}hit(actor,p[0],allTargets(),'Навык Гисиленсы');afterAttack(actor);}
        else if(actor.id==='1006')silverSkill(actor,enemyFor(actor),p);
        else if(actor.id==='1107'){hit(actor,p[0],allTargets(),'Навык Клары');const marked=allTargets().filter(i=>dummies[i].svarogMark);if(marked.length)hit(actor,p[1],marked,'Метка Сварога · навык');if(!(actor.s.eidolon>=1))for(const d of dummies)d.svarogMark=false;afterAttack(actor);}
        else if(actor.id==='1112'){const marked=enemyFor(actor);markDebt(marked);actor.followups++;hit(actor,p[0],[marked],'Навык Топаз',{followup:true});afterAttack(actor);}
        else if(actor.id==='1209'){actor.soulUntil=actor.turn+1;splitHit(actor,p[0],enemyFor(actor),'Навык Яньцина',packetPlans['120902']);afterAttack(actor);}
        else if(actor.id==='1217'){const patient=[...actors].filter(a=>!a.defeated&&!a.departed).sort((a,b)=>a.currentHP/stat(a).hp-b.currentHP/stat(b).hp)[0],i=actors.indexOf(patient);cleanse(patient,actor);heal(patient,stat(actor).hp*p[0]+p[1],actor);assist(patient,actor);for(const n of [i-1,i+1].filter(n=>n>=0&&n<actors.length)){heal(actors[n],stat(actor).hp*p[2]+p[3],actor);assist(actors[n],actor);}huohuoProvision(actor,params(actor.id,'04')[0]);}
        else if(actor.id==='1218'){hit(actor,p[0],[0],'Навык Цзяоцю');const adjacent=[1,2].filter(i=>allTargets().includes(i));if(adjacent.length)hit(actor,p[1],adjacent,'Навык Цзяоцю · соседние цели');const struck=allTargets().filter(i=>i===0||adjacent.includes(i));ash(actor,struck);if(struck.includes(0))ash(actor,[0],p[2],false);afterAttack(actor);}
        else if(actor.id==='1304'){aventShield(actor,p[0],p[1]);for(const a of actors)assist(a,actor);}
        else if(actor.id==='1313'){cleanse(target,actor);const summoned=companionRules.hasSummon(target);buff(target,actor.id,'sundaySkill',{damage:p[1]+(summoned?p[3]:0)},p[2]);sundayCrit(target,actor);if(actor.s.eidolon>=1)buff(target,actor.id,'sundayDef',{},2);if(data.characters[target.id].path!=='Shaman'&&target!==actor&&!actor.buffs.some(b=>b.key==='summerGuest'&&b.expires>=actor.turn)){target.distance=0;if(target.id==='1204'&&lord)lord.distance=0;if(target.id==='1112'&&numby)numby.distance=0;if(target.id==='1222'&&fuyuan.actions>0)fuyuan.distance=0;if(target.id==='1414'&&dragon.active)dragon.distance=0;if(target===ellen)sharkDistance=0;const spirit=memo(target.id);if(spirit?.active&&memoSpeed(spirit)>0)spirit.distance=0;}if(actor.beatified===target.id&&actor.beatifiedUntil>actor.turn)gainSP(1,'refund',actor);targetedRelics(actor,target);assist(target,actor);record(actor,'Воскресенье · продвижение → '+data.characters[target.id].name);}
        else if(actor.id==='1314'){actor.debtor=target.id;actor.debtUntil=actor.turn+p[3];if(target!==actor)buff(target,actor.id,'debtSpeed',{speed:p[0]},100000);targetedRelics(actor,target);assist(target,actor);record(actor,'Сборщик долгов → '+data.characters[target.id].name);}
        else if(actor.id==='1004'&&actor.s.novaflare)weltNovaSkill(actor,p);
        else if(actor.id==='1004'){const echo=actor.weltEcho>0;if(echo)actor.weltEcho--;for(let n=0;n<3+(actor.s.eidolon>=6?1:0);n++){const i=n?randomTarget():0;hit(actor,p[0],[i],'Навык Вельта · попадание',{bonus:dummies[i].maxToughness&&dummies[i].toughness===0?.2:0});if(chanceOf('welt-slow',effectChance(actor,p[1]+(actor.s.eidolon>=4?.35:0),i))){dummies[i].weltSlowUntil=dummies[i].turn+p[3];debuffApplied(actor);}weltTalent(actor,[i]);if(echo)hit(actor,p[0]*.8,[i],'Вельт E1 · дополнительный урон',{kind:'additional',toughness:0});}afterAttack(actor);}
        else if(actor.id==='1302'){hit(actor,p[0],allTargets(),'Навык Аргенти');argentiTalent(actor,dummies.length);afterAttack(actor);}
        else if(actor.id==='1212'){if(actor.s.novaflare){jingliuNovaAttack(actor,p[0],0,'Непостижимая Зарница');energy(actor,15);}
          else hit(actor,p[0],[0],'Непостижимая Зарница');
          jingliuGain(actor,p[1]);if(!actor.transmigration&&!actor.s.novaflare)actor.distance=Math.max(0,actor.distance-1000);afterAttack(actor);}
        else if(actor.id==='1303'){actor.meiSkillUntil=actor.turn+p[2];for(const a of actors)assist(a,actor);record(actor,'Обертон Жуань Мэй · баф урона');}
        else if(actor.id==='1309'){actor.robinSkillUntil=actor.turn+p[1];energy(actor,5);for(const a of actors)assist(a,actor);record(actor,'Навык Зарянки · баф урона');}
        else if(actor.id==='1306'){sparkleSkillBuff(actor,target,stat(actor).critDamage*(p[0]+(actor.s.eidolon>=6?.3:0))+p[1],actor.s.novaflare?2:target===actor?1:2);if(actor.s.novaflare&&actor.s.eidolon>=1)buff(actor,actor.id,'sparkleNovaSpeed',{speedPct:.15},2);if(target!==actor)target.distance=Math.max(0,target.distance-10000*p[3]);targetedRelics(actor,target);assist(target,actor);record(actor,'Навык Искорки → '+data.characters[target.id].name);}
        else if(actor.id==='1203'){const patient=[...actors].sort((a,b)=>a.currentHP/stat(a).hp-b.currentHP/stat(b).hp)[0];luochaSkillHeal(actor,patient,p);assist(patient,actor);luochaFlower(actor);record(actor,'Навык Лочи → '+data.characters[patient.id].name);}
        else if(actor.id==='1211'){const patient=[...actors].sort((a,b)=>a.currentHP/stat(a).hp-b.currentHP/stat(b).hp)[0],amount=stat(actor).hp*p[0]+p[1];targetedRelics(actor,patient);bailuSkillHeal(actor,patient,amount);assist(patient,actor);for(let n=1;n<=p[3];n++){const other=actors[pick('bailu-bounce',actors.length)];bailuSkillHeal(actor,other,amount*Math.pow(1-p[2],n));assist(other,actor);}record(actor,'Навык Байлу · лечение с отскоками');}
        else if(actor.id==='1104'){hit(actor,p[0],[0],'Навык Гепарда');if(chanceOf('gepard-freeze',effectChance(actor,p[1]+(actor.s.eidolon>=1?.35:0),0,'freeze'))){dummies[0].freeze={owner:actor.id,coefficient:p[3]};debuffApplied(actor);record(actor,'Заморозка');}afterAttack(actor);}
        else if(actor.id==='1208'){actor.matrixCCUsed=false;const active=actor.matrixUntil>actor.turn,before=actors.map(a=>stat(a).hp);if(actor.matrixWasActive)energy(actor,20);const hp=stat(actor).hp-(active?actor.matrixHP:0);actor.matrixHP=hp*p[3];actor.matrixUntil=actor.turn+p[2];for(const [i,a] of actors.entries()){addHP(a,Math.max(0,stat(a).hp-before[i]));assist(a,actor);}record(actor,'Матрица предвидения · HP и крит. шанс');}
        else if(actor.id==='1101'){cleanse(target,actor);if(actor.s.eidolon>=1&&actor.turn>=(actor.bronyaRefundReady||0)&&chanceOf('bronya-refund',.5)){gainSP(1,'refund',actor);actor.bronyaRefundReady=actor.turn+2;}if(actor.s.eidolon>=2)target.bronyaSpeedPending=true;buff(target,actor.id,'bronyaSkill',{damage:p[0]},p[2]+(actor.s.eidolon>=6?1:0));if(target!==actor)target.distance=0;targetedRelics(actor,target);assist(target,actor);record(actor,'Навык Брони → '+data.characters[target.id].name);}
        else if(actor.id==='1202'){const flat=Math.min(target.s.baseAtk*p[1],stat(actor).atk*p[3]);const previous=blessedAlly(actor);if(previous&&previous!==target)previous.buffs=previous.buffs.filter(effect=>effect.source!==actor.id||effect.key!=='benediction');buff(target,actor.id,'benediction',{flatAtk:flat},p[2]);actor.blessing={target:target.id,expires:target.turn+p[2]};buff(actor,actor.id,'tySpeed',{speedPct:.2},1);targetedRelics(actor,target);if(target!==actor)assist(target,actor);record(actor,'Благословение → '+data.characters[target.id].name);}
        else if(actor.id==='1106'){
        const removed=dispelEnemy(actor,0);
        hit(actor,p[0],[0],'Навык Пелы');
        if(actor.s.eidolon>=4&&chanceOf('pela-e4',effectChance(actor,1,0))){dummies[0].pelaIceUntil=dummies[0].turn+2;debuffApplied(actor);}
        afterAttack(actor);
        if(removed){
          actor.pelaNext=true;
          if(actor.s.eidolon>=2)buff(actor,actor.id,'pelaE2',{speedPct:.1},2);
        }
      }
        else if(actor.id==='1009'){const struck=new Set([0]);hit(actor,p[0],[0],'Навык Асты · первый удар');for(let n=0;n<4+(actor.s.eidolon>=1?1:0);n++){const index=randomTarget();struck.add(index);hit(actor,p[0],[index],'Навык Асты · отскок');}astaCharge(actor,struck);afterAttack(actor);}
        else if(actor.id==='1102')seeleSkill(actor,enemyFor(actor));
        else if(actor.id==='1220'){buff(actor,actor.id,'fxAttack',{atk:.48},3);hit(actor,p[0],[0],'Навык Фэйсяо');afterAttack(actor);feixiaoFollow(actor);}
        else if(actor.id==='1013'){for(const i of allTargets())hit(actor,p[0],[i],'Навык Герты',{bonus:enemyHPFraction(i)>=p[1]?p[2]+.25:0,toughness:10});afterAttack(actor);}
        else if(actor.id==='1103'){hit(actor,p[0],[0],'Навык Сервал');const adjacent=Array.from({length:Math.min(2,dummies.length-1)},(_,i)=>i+1);if(adjacent.length)hit(actor,p[1],adjacent,'Навык Сервал · соседние цели');for(const i of [0,...adjacent])if(chanceOf('serval-shock',effectChance(actor,p[2]+.2,i,'shock'))){setDot(dummies[i],'shock',{owner:actor.id,expires:dummies[i].turn+p[3],coefficient:p[4]});debuffApplied(actor,i);}servalTalent(actor);afterAttack(actor);}
        else if(actor.id==='1003'){hit(actor,p[0],[0],'Навык Химеко');if(dummies.length>1)hit(actor,p[1],allTargets().slice(1,3),'Навык Химеко · соседние цели');himekoBurn(actor,allTargets().slice(0,3));afterAttack(actor);}
        else if(actor.id==='1005'){
          const main=enemyFor(actor),adjacent=allTargets().filter(i=>i!==main&&(!boss||main===0||i===0)).slice(0,2);
          if(main!==undefined){
            hit(actor,p[0],[main],'Навык Кафки');
            const living=adjacent.filter(i=>allTargets().includes(i));
            hit(actor,p[2],living,'Навык Кафки · соседние цели');
            if(allTargets().includes(main))detonate([main],p[1]);
            if(actor.s.novaflare)detonate(living,p[3]);
          }
          afterAttack(actor);
        }
        else if(actor.id==='1204'){buff(actor,actor.id,'jingCrit',{crit:.1},2);hit(actor,p[0],allTargets(),'Навык Цзин Юаня');lordAdd(actor,p[1],6);afterAttack(actor);}
        else if(actor.id==='1305'){
          const index=enemyFor(actor),debuffs=debuffCount(index),talent=params(actor.id,'04');
          actor.ratioStacks=Math.min(actor.s.eidolon>=1?10:6,actor.ratioStacks+debuffs);
          hit(actor,p[0],[index],'Навык Рацио');
          const follows=chanceOf('ratio-followup',Math.min(1,talent[1]+talent[2]*debuffs));
          if(allTargets().includes(index)&&chanceOf('ratio-effect-res',effectChance(actor,1,index))){
            dummies[index].ratioDebuff=dummies[index].turn+2;debuffApplied(actor,index);
          }
          afterAttack(actor);
          const living=allTargets();
          if(follows&&living.length)ratioFollow(actor,living.includes(index)?index:living[pick('ratio-skill-target',living.length)]);
        }
        else if(actor.id==='1205'){loseHP(actor,stat(actor).hp*p[0]);buff(actor,actor.id,'hellscape',{damage:p[3]},p[1]-1);actor.bladeUntil=actor.turn+p[1];record(actor,'Адский пейзаж · расход HP');if(G)finishSkill(actor);bladeFollow(actor);bladeEnhanced(actor);}
        else if(actor.id==='1002'){
          const enemy=enemyFor(actor),target=dummies[enemy];
          let critical=false;
          splitHit(actor,p[0],enemy,'Навык Дань Хэна',packetPlans['100202'],{
            onCritical:()=>{critical=true;},beforePacket:()=>{critical=false;},afterPacket:()=>{
              if(critical&&(!boss||target.hp>0)&&chanceOf('dan-heng-slow',effectChance(actor,p[3],enemy))){
                target.slowUntil=target.turn+p[2];target.danSlow=actor.s.eidolon>=6?p[1]+.08:p[1];debuffApplied(actor,enemy);
                record(actor,actor.s.eidolon>=6?'Замедление · скорость болванки −20%':'Замедление · скорость болванки −12%');
              }
            }
          });
          afterAttack(actor);
        }
        else if(actor.id==='1109'){const enhanced=actor.hookEnhanced,q=enhanced?data.character_skills['110909'].params[actor.s.eidolon>=3?11:9]:p;actor.hookEnhanced=false;hit(actor,q[0],[0],enhanced?'Усиленный навык Хук':'Навык Хук',{bonus:enhanced&&actor.s.eidolon>=1?.2:0});if(enhanced&&dummies.length>1)hit(actor,q[4],allTargets().slice(1,3),'Усиленный навык Хук · соседние цели',{bonus:actor.s.eidolon>=1?.2:0});applyBurn(actor,'hookBurn',[0],q[1],q[3],q[2]+(actor.s.eidolon>=2?1:0));hookTalent(actor,enhanced?allTargets().slice(0,3):[0]);afterAttack(actor);}
        else if(actor.id==='1210'){hit(actor,p[0],[0],'Навык Гуйнайфэнь');if(dummies.length>1)hit(actor,p[1],allTargets().slice(1,3),'Навык Гуйнайфэнь · соседние цели');guiAttack(actor,allTargets().slice(0,3),p[2],true);afterAttack(actor);}
        else if(actor.id==='1105'){const patient=[...actors].filter(a=>!a.defeated&&!a.departed).sort((a,b)=>a.currentHP/stat(a).hp-b.currentHP/stat(b).hp)[0];cleanse(patient,actor);heal(patient,stat(actor).hp*p[0]+p[3],actor);patient.hot={owner:actor.id,amount:stat(actor).hp*p[1]+p[4],turns:p[2]+1};targetedRelics(actor,patient);if(patient!==actor)assist(patient,actor);record(actor,'Лечение → '+data.characters[patient.id].name);}
    }
    function playTurn(actor){
      if(actor.defeated)return;
      if(actor.moonUntil&&!actor.extraTurnActive&&actor.turn+1>=actor.moonUntil){
        releaseMoon(actor,'expired');actor.currentHP=0;resolveLethals('moon-expired');
        if(actor.defeated)return;
      }
      const rule=scenario.rotation;
      if(rule?.actor!==actor.id)return regular(actor);
      const previous=actor.s.policy;
      const opening=rule.opening?.[actor.normal];
      const chosen=opening||(rule.reserve!==undefined&&sp<=rule.reserve?'basic':previous);
      if(scenario.audit&&chosen!==previous)record(actor,chosen==='basic'?'Приоритет базовой атаки':'Приоритет навыка',0,'decision',null,
        {reason:opening?'Порядок первых ходов':'Резерв SP'});
      actor.s.policy=chosen;
      try{return regular(actor);}
      finally{actor.s.policy=previous;}
    }
    function regular(actor){
      turnOwner=actor;turnSPSpent=0;beginAction(actor);if(scenario.audit)record(actor,actor.extraTurnActive?'Дополнительный ход':'Начало хода',0,actor.extraTurnActive?'extra-turn':'turn',null,{action:actor.actionKey,distance:actor.distance,normalTurns:actor.normal,turnCounter:actor.turn});
      if(!actor.extraTurnActive){
      actor.matrixWasActive=actor.matrixUntil>actor.turn;
      const q=find('1201');if(q)drawTile(q);actor.turn++;actor.normal++;actor.distance=10000;
      if(actor===aeon&&actor.turn===aeon.facesUntil)expireFaces();
      if(actor.id==='1104')actor.gepardATK=stat(actor).def*.35;
      if(actor.id==='1009'){if(actor.turn>1&&!actor.keepCharges)actor.charges=Math.max(0,actor.charges-params('1009','04')[2]+(actor.s.eidolon>=6?1:0));actor.keepCharges=false;}
      coneEnergy(actor,'turn');
      if(actor===astra&&actor.syncUntil<=actor.turn)actor.resource=0;
      if(actor===ellen&&actor.s.eidolon>=1)bite(4,'Эллен E1');
      if(ellen)ensureMark();
      tickAllyDots(actor);if(actor.defeated){finishTurn(actor);return;}if(actor.id==='1102')actor.seeleSkillUsed=false;if(actor.lynxHot){const hot=actor.lynxHot,healer=find(hot.owner);if(hot.expires>=actor.turn){const enhanced=actor.buffs.some(b=>b.source===hot.owner&&b.key==='survival'&&b.expires>=actor.turn);const p=params(healer.id,'04');heal(actor,stat(healer).hp*(p[1]+(enhanced?p[3]:0))+p[2]+(enhanced?p[4]:0),healer);}if(hot.expires<=actor.turn)actor.lynxHot=null;}if(G)G.startTurn(actor);if(G?.has(actor,'106',4)&&actor.currentHP<=stat(actor).hp*.5){
        const max=stat(actor).hp;
        heal(actor,max*.08);
        energy(actor,5);
        record(actor,'Страж снежной метели · начало хода');
      }if(actor.hot){heal(actor,actor.hot.amount,find(actor.hot.owner));if(--actor.hot.turns<=0)actor.hot=null;}
      if(actor.id==='1304')actor.bingo=0;
      if(actor.id==='1313'&&actor.s.eidolon>=4)energy(actor,8);
      if(actor.id==='1308'&&actor.s.eidolon>=2)acheronGain(1,mostKnots());
      if(actor.id==='1314'&&!(actor.debtUntil>actor.turn))for(const a of actors)a.buffs=a.buffs.filter(b=>!(b.source==='1314'&&b.key==='debtSpeed'));
      const jade=find('1314');if(jade?.debtor===actor.id&&jade.debtUntil>jade.turn)jade.pawn=Math.min(50,(jade.pawn||0)+3);
      huohuoHeal(actor);
      if(controlTurn(actor)){
        finishTurn(actor);
        return;
      }
      actor.buffs=actor.buffs.filter(b=>!(b.key==='sparkleSkill'&&b.expires<=actor.turn));
      actor.currentHP=Math.min(actor.currentHP,stat(actor).hp);if(actor.id==='1409'&&actor.rainUntil===actor.turn){for(const a of livingAllies())a.currentHP=Math.min(a.currentHP,stat(a).hp);record(actor,'После дождя · окончание');}
      if(actor.id==='1302')actor.apotheosis=Math.min(10+(actor.s.eidolon>=4?2:0),(actor.apotheosis||0)+1);
      if(actor.id==='1001')actor.marchCounters=0;
      if(actor.id==='1015'&&actor.s.eidolon>=6)gainSP();
      if(actor.id==='1224'&&actor.s.eidolon>=4)energy(actor,5);
      const march=find('1001');if(march?.s.eidolon>=6&&actor.marchShield?.skill&&actor.marchShield.expires>=actor.turn)heal(actor,stat(actor).hp*.04+106,march);
      if(actor.id==='1303')energy(actor,5);
      if(actor.id==='1321')actor.dahliaUsed=false;
      if(actor.natashaE2){const healer=find(actor.natashaE2);actor.natashaE2=null;heal(actor,stat(healer).hp*.06+160,healer);}
      const bailu=find('1211');if(bailu?.s.eidolon>=1&&actor.vigorUntil===actor.turn&&actor.currentHP>=stat(actor).hp)energy(actor,8);
      sixthStartTurn(actor);
      if(present(aeon)&&aeon.emanator===actor.id)wishpower(1);
      }
      const assistResult=!actor.extraTurnActive&&novaAllyAssist(actor);
      if(assistResult==='queued'){activeActor=null;turnOwner=null;return;}
      if(assistResult){finishTurn(actor);return;}
      regularAction(actor);
    }
    function regularAction(actor){
      if(actor===aeon){aeonRegular(actor);finishTurn(actor);return;}
      if(finalRegular(actor)||sixthRegular(actor)||fifthRegular(actor)||batchRegular(actor)||breakRegular(actor)){finishTurn(actor);return;}
      if(actor.id==='1212'&&actor.transmigration){coup(actor,()=>jingliuEnhanced(actor),true,'09');jingliuEnhanced(actor);finishTurn(actor);return;}
      if(actor.id==='1213'){ilBasic(actor);finishTurn(actor);return;}
      if(actor.id==='1005'&&!actor.s.novaflare)actor.fuaReady=true;
      if(actor.id==='1220'){actor.e2Triggers=0;if(!actor.fuaSinceTurn){attacks++;if(attacks%2===0)actor.resource=Math.min(12,actor.resource+1);}actor.fuaSinceTurn=false;actor.fuaReady=true;}
      if(actor.id==='1202'||actor.id==='1006'&&actor.s.novaflare)energy(actor,5);
      const target=focusFor(actor),p=params(actor.id,'02');let useSkill=false;
      if(actor.s.policy!=='basic'&&(sp>0||actor.id==='1306'&&actor.s.novaflare&&actor.freeSkill)){
        if(actor.s.policy==='skill')useSkill=actor.id!=='1105';
        else if(actor===astra)useSkill=!songActive();
        else if(actor===ellen)useSkill=actor.resource<3;
        else if(actor.id==='1202')useSkill=!target.buffs.some(b=>b.source===actor.id&&b.key==='benediction');
        else if(actor.id==='1101')useSkill=true;
        else if(actor.id==='1009')useSkill=actor.charges<5;
        else if(actor.id==='1105')useSkill=actors.some(a=>a.currentHP<stat(a).hp*.5);
        else if(actor.id==='1303')useSkill=!(actor.meiSkillUntil>actor.turn);
        else if(actor.id==='1309')useSkill=!(actor.robinSkillUntil>actor.turn);
        else if(actor.id==='1306')useSkill=true;
        else if(actor.id==='1006')useSkill=!(dummies[0].swResUntil>dummies[0].turn);
        else if(actor.id==='1313')useSkill=true;
        else if(actor.id==='1314')useSkill=!(actor.debtUntil>actor.turn);
        else if(actor.id==='1222')useSkill=fuyuan.actions<=1||actors.some(a=>a.currentHP<stat(a).hp*.7);
        else if(actor.id==='1225')useSkill=!(actor.fugueUntil>actor.turn);
        else if(actor.id==='1403')useSkill=!(actor.sanctifyUntil>actor.turn);
        else if(actor.id==='1217')useSkill=!(actor.divineUntil>actor.turn);
        else if(actor.id==='1304')useSkill=actors.some(a=>!(a.avenShield?.expires>a.turn));
        else if(actor.id==='1208')useSkill=!(actor.matrixUntil>actor.turn);
        else if(actor.id==='1203'||actor.id==='1211')useSkill=actors.some(a=>a.currentHP<stat(a).hp*.5);
        else if(actor.id==='1210')useSkill=allTargets().slice(0,3).some(i=>!dummies[i].guiBurn);
        else if(models[actor.id].role==='dps')useSkill=true;
      }
      if(!useSkill&&(actor===ellen||actor===astra)){
        const enhanced=actor===ellen?actor.resource>=3:songActive();
        collabBasic(actor,enhanced?'08':'01');
        finishTurn(actor);return;
      }
      if(actor.id==='1205'&&actor.bladeUntil>actor.turn)useSkill=false;
      if(actor.id==='1314'&&actor.debtUntil>actor.turn)useSkill=false;
      actor.actionKind=useSkill?'skill':'basic';
      if(G&&!useSkill)G.beforeBasic(actor);
      if(useSkill){if(actor.id==='1306'&&actor.s.novaflare&&actor.freeSkill){actor.freeSkill=false;spendSP('free');}else spendSP();coup(actor,()=>castRegularSkill(actor));castRegularSkill(actor);
      }else{
        if(actor.id==='1205'&&actor.bladeUntil>actor.turn){bladeEnhanced(actor);finishTurn(actor);return;}
        gainSP(1,'basic',actor);energy(actor,actor.id==='1306'?30:20);const bonus=actor.id==='1202'?.4:actor.id==='1004'&&!actor.s.novaflare&&dummies[0].maxToughness&&dummies[0].toughness===0?.2:0;
        const followup=actor.id==='1112';if(followup)actor.followups++;
        if(actor.id==='1304'&&actor.s.eidolon>=2){dummies[0].avenResUntil=dummies[0].turn+3;debuffApplied(actor);}
        const fugueBasic=actor.id==='1225'&&actor.fugueUntil>actor.turn;
        if(actor.id==='1002'||actor.id==='1209'){
          splitHit(actor,params(actor.id,'01')[0],enemyFor(actor),'Базовая атака',packetPlans[actor.id+'01']);
        }else{hit(actor,fugueBasic?1:params(actor.id,'01')[0],[actor.id==='1002'?enemyFor(actor):0],'Базовая атака',{bonus,followup,baseDamage:(['1208','1217','1403'].includes(actor.id)||actor.s.novaflare&&['1205','1212'].includes(actor.id))?params(actor.id,'01')[0]*stat(actor).hp:actor.id==='1304'?params(actor.id,'01')[0]*stat(actor).def:undefined,guaranteedCrit:actor.id==='1101'});}
        if(fugueBasic&&dummies.length>1)hit(actor,.5,allTargets().slice(1,3),'Базовая Фуги · соседние цели');
        if(actor.id==='1403'&&dummies.length>1)hit(actor,0,allTargets().slice(1,3),'Базовая Трибби · соседние цели',{baseDamage:stat(actor).hp*.15});
        if(actor.id==='1222'||actor.id==='1405')energy(actor,10);
        if(actor.id==='1307'&&!actor.s.novaflare){const types=dotTypes(0);arcanaAdd(0);for(const t of types)arcanaAdd(0);}
        if(actor.id==='1314'&&dummies.length>1)hit(actor,params(actor.id,'01')[1],allTargets().slice(1,3),'Базовая Яшмы · соседние цели');
        if(actor.id==='1218')ash(actor,[0]);
        if(actor.id==='1004'&&actor.s.novaflare){
          const target=[...(actor.attackTargets||[])][0];
          if(allTargets().includes(target)){
            weltTalent(actor,[target]);
            hit(actor,params(actor.id,'01')[0]*.8,[target],'Вельт · Суждение',{kind:'additional',toughness:0});
          }
        }else if(actor.id==='1004'){weltTalent(actor,[0]);if(actor.weltEcho>0){actor.weltEcho--;hit(actor,params(actor.id,'01')[0]*.5,[0],'Вельт E1 · дополнительный урон',{kind:'additional',toughness:0});}}if(actor.id==='1302')argentiTalent(actor,1);
        if(actor.id==='1101')actor.distance=Math.max(0,actor.distance-10000*params('1101','04')[0]);
        if(actor.id==='1102')actor.distance=Math.max(0,actor.distance-2000);
        if(actor.id==='1009'){astaCharge(actor,[0]);applyBurn(actor,'burn',[0],.8,.5,3);}
        if(actor.id==='1103'){const adjacent=allTargets().slice(1,2);if(actor.s.eidolon>=1&&adjacent.length)hit(actor,params('1103','01')[0]*.6,adjacent,'Сервал E1 · соседняя цель',{toughness:0});servalTalent(actor);}
        if(actor.id==='1003')himekoBurn(actor,[0]);
        if(actor.id==='1105'&&actor.s.eidolon>=6)hit(actor,0,[0],'Наташа E6 · дополнительный урон',{kind:'additional',baseDamage:stat(actor).hp*.4,toughness:0});
        if(actor.id==='1109')hookTalent(actor,[0]);
        if(actor.id==='1210')guiAttack(actor,[0],.8);
        if(actor.id==='1202'){const blessed=blessedAlly(actor);if(blessed)hit(blessed,params('1202','04')[0],[0],'Талант Тинъюнь',{kind:'additional',element:'Thunder',triggerSource:actor.id});}
        afterAttack(actor);
        if(actor.id==='1405'&&weaknessCount(0)>=5)queueTriggered('anaxaAutomatic',actor,()=>anaxaSkill(actor,0));
      }
      if(G){if(useSkill&&!['1205','1405'].includes(actor.id))finishSkill(actor);else if(!useSkill)G.afterBasic(actor);}finishTurn(actor);
    }
function finishTurn(actor){
      if(actor===ellen){actor.biteAdvances=0;feast();}
      if(actor.extraTurnActive){sixthAction(actor);cerydraAction(actor);yukongAction(actor);settleHP();settleFinal();runUlts();activeActor=null;turnOwner=null;return;}if(actor.id==='1005'&&actor.s.novaflare)kafkaRecharge(actor);const sparkle=find('1306');if(sparkle?.s.novaflare&&!sparkle.defeated&&sparkle.spReserve>0&&sp<maxSP){const restored=Math.min(sparkle.spReserve,maxSP-sp);sparkle.spReserve-=restored;gainSP(restored,'reserve',sparkle);record(sparkle,'Искорка · SP из резерва');}if(actor.bronyaSpeedPending){actor.bronyaSpeedPending=false;buff(actor,'1101','bronyaE2',{speedPct:.3},1);}if(actor.id==='1413'&&actor.actionKind==='skill'&&actor.ode==='evernight')everGain(1);if(actor.id==='1409'&&actor.actionKind==='skill'&&actor.odeSky>0)actor.odeSky--;sixthAction(actor);cerydraAction(actor);yukongAction(actor);settleHP();settleFinal();runUlts();const yk=find('1207');if(yk?.bow>0&&!(actor===yk&&yk.bowAcquiredTurn===yk.turn)){yk.bow--;if(!yk.bow)yk.bowCrit=false;record(yk,'Ревущая тетива · осталось '+yk.bow);}actor.currentHP=Math.min(actor.currentHP,stat(actor).hp);actor.righteous=0;if(actor.s.eidolon<4||actor.id!=='1213'||actor.outroarUntil===actor.turn)actor.outroar=0;endRecipientEffects(actor);actor.debuffs=allyDebuffs(actor).filter(d=>d.expires>actor.turn);activeActor=null;turnOwner=null;}
    // The same modeled ally-targeted ultimates qualify for both team relics.
    const allyUltimates=new Set(['1101','1104','1105','1110','1202','1211','1215','1217','1313','1503','1512','8009','1009','1306','8005','1303','1309']);
    function allyUltimateRelics(actor){
      if(!G||!allyUltimates.has(actor.id))return;
      if(G.has(actor,'114',4))for(const ally of [...actors,...memories.filter(m=>m.active).map(m=>m.unit)])
        buff(ally,'114','messenger',{speedPct:.12},1);
      if(G.has(actor,'118',4))for(const ally of actors)buff(ally,'118','watchmaker',{breakEffect:.3},2);
    }
    function afterUlt(actor){if(actor.id==='1308'&&actor.acheronTechnique){actor.acheronTechnique=false;acheronGain(1,randomTarget(),'Четырёхфазное вознесение');}const ty=find('1202');if(ty?.s.eidolon>=1&&actor.buffs.some(b=>b.source===ty.id&&b.key==='benediction'&&b.expires>=actor.turn))buff(actor,ty.id,'tingyunE1',{speedPct:.2},1);const il=find('1213');if(il&&il!==actor&&il.s.eidolon>=6)il.ilPen=Math.min(3,(il.ilPen||0)+1);if(actor.id==='1413'&&actor.ode==='evernight')everGain(1);sixthAfterUlt(actor);sixthAction(actor);yukongAction(actor,actor.ultimateKey);const saber=find('1014');if(saber){resonance(saber,3);energy(saber,5);buff(saber,saber.id,'saberTalent',{damage:params(saber.id,'04')[2]},2);}const c=find('1412');if(c?.merit===actor.id&&!c.cUltUsed&&c.cCharge<8){c.cUltUsed=true;cCharge(c,1);}const m=find('1224');if(m?.master===actor.id&&actor.lastHeroAttackKey!==actor.ultimateKey)marchGain(m);allyUltimateRelics(actor);const t=form.active?null:find('1403');if(t&&(t!==actor||t.s.eidolon>=6)&&!(t.tribSeen||new Set()).has(actor.id)){queueTriggered('tribbieFollow',t,()=>{if((t.tribSeen||new Set()).has(actor.id))return;t.tribSeen??=new Set();t.tribSeen.add(actor.id);t.followups++;beginAction(t);if(G)G.followupStart(t,actors);energy(t,5);hit(t,0,allTargets(),'Трибби · бонус-атака',{followup:true,toughness:5,baseDamage:stat(t).hp*params(t.id,'04')[0],bonus:t.s.eidolon>=6?7.29:0});t.tribStacks=Math.min(3,(t.tribStacksUntil>t.turn?t.tribStacks||0:0)+1);t.tribStacksUntil=t.turn+3;if(G)G.followupEnd(t);afterAttack(t,false,'followup');});}activeActor=null;}
    function randomTarget(){const key='bounce-'+(activeActor?.id??'enemy');if(!boss)return pick(key,dummies.length);const targets=allTargets();return targets[pick(key,targets.length)]??0;}
    function enemyFor(actor){
      const targets=allTargets();
      if(scenario.rotation?.actor===actor.id&&scenario.rotation.enemy==='weakest')return targets.reduce((best,index)=>dummies[index].hp<dummies[best].hp?index:best,targets[0])??0;
      return targets[0]??0;
    }
    function allTargets(){return dummies.map((_,i)=>i).filter(i=>!boss||dummies[i].hp>0&&!dummies[i].withdraw);}
    function markDebt(index){
      if(numby.target!==undefined&&numby.target!==index)dummies[numby.target].topazE1=0;
      numby.target=index;
    }
    function updateDebt(){
      if(!numby||find('1112').defeated)return;
      const targets=allTargets();
      if(targets.length&&!targets.includes(numby.target))markDebt(targets[pick('topaz-debt',targets.length)]);
    }
    function hookTalent(actor,targets){const burned=targets.filter(burning);if(!burned.length)return;hit(actor,params('1109','04')[0],burned,'Талант Хук · дополнительный урон',{kind:'additional'});energy(actor,params('1109','04')[1]);heal(actor,stat(actor).hp*.05);if(actor.s.eidolon>=4){const p=params('1109','02');const adjacent=[...new Set(burned.flatMap(i=>[i-1,i+1]))].filter(i=>i>=0&&i<dummies.length);applyBurn(actor,'hookBurn',adjacent,1,p[3],p[2]+1);}}
    function bladeEnhanced(actor){actor.actionKind='basic';if(G)G.beforeBasic(actor);const p=actor.s.novaflare?params(actor.id,'08',5):data.character_skills['120508'].params[actor.s.eidolon>=5?6:5];loseHP(actor,stat(actor).hp*p[0]);energy(actor,30);const s=stat(actor);hit(actor,0,[0],'Частокол мечей',{baseDamage:actor.s.novaflare?s.hp*p[1]+(actor.s.eidolon>=1?actor.hpLost*1.5:0):s.atk*p[1]+s.hp*p[3]});if(dummies.length>1)hit(actor,0,allTargets().slice(1,3),'Частокол мечей · соседние цели',{baseDamage:actor.s.novaflare?s.hp*p[2]:s.atk*p[2]+s.hp*p[4]});afterAttack(actor);if(G)G.afterBasic(actor);if(!actor.s.novaflare&&(dummies.slice(0,3).some(d=>!d.maxToughness||d.toughness===0)))heal(actor,s.hp*.05+100);bladeFollow(actor);}
    function lordTurn(){const actor=find('1204');if(!present(actor)||controlled(actor)||form.active)return;const p=params('1204','04'),hits=lord.hits;beginAction(actor);actor.followups++;if(G)G.followupStart(actor,actors);for(let i=0;i<hits;i++){const index=randomTarget();hit(actor,p[1],[index],'Повелитель молний · удар',{summon:'lord',followup:true,group:true,extraCritDamage:hits>=6?.25:0});const adjacent=[index-1,index+1].filter(j=>j>=0&&j<dummies.length);if(adjacent.length)hit(actor,p[1]*(p[4]+(actor.s.eidolon>=1?.25:0)),adjacent,'Повелитель молний · соседние цели',{secondary:true,summon:'lord',followup:true,group:true,extraCritDamage:hits>=6?.25:0});if(actor.s.eidolon>=4)energy(actor,2);if(actor.s.eidolon>=6)for(const target of [index,...adjacent])dummies[target].jingWeak=Math.min(3,(dummies[target].jingWeak||0)+1);}if(G)G.followupEnd(actor);afterAttack(actor,false,'followup');if(actor.s.eidolon>=2)buff(actor,actor.id,'jingE2',{},2);if(actor.s.eidolon>=6)for(const d of dummies)d.jingWeak=0;lord.hits=3;lord.distance=10000;lord.exUntil=actor.turn+4;runUlts();}
    function numbyTurn(){if(!present(find('1112'))||form.active||!allTargets().length)return;const actor=find('1112'),enhanced=numby.enhanced>0;beginAction(actor);if(actor.s.eidolon>=4)actor.distance=Math.max(0,actor.distance-2000);numby.acting=true;numby.distance=10000;actor.followups++;hit(actor,params('1112','04')[1]+(enhanced?params('1112','03')[0]:0),[numby.target],enhanced?'Счетовод · усиленная атака':'Счетовод · атака',{summon:'numby',followup:true,extraCritDamage:enhanced?params('1112','03')[1]:0});if(enhanced){numby.enhanced--;energy(actor,10);}if(actor.s.eidolon>=2)energy(actor,5);afterAttack(actor,false,'followup');numby.acting=false;if(actor.topazTechniqueEnergy){energy(actor,actor.topazTechniqueEnergy);actor.topazTechniqueEnergy=0;}runUlts();}
    function techniqueHit(a,coefficient,targets=allTargets(),options={}){
      return hit(a,coefficient,targets,'Техника · '+data.characters[a.id].name,
        {kind:'technique',toughness:techniqueType(a.id)==='attack'?20:0,...options});
    }
    function techniqueDebuff(a,targets,key,duration,chance=1){
      for(const i of targets)if(chanceOf('technique-'+key,effectChance(a,chance,i))){
        dummies[i][key]=dummies[i].turn+duration;
        debuffApplied(a,i);
      }
    }
    function techniqueBuff(a,targets,values,duration){
      for(const ally of targets)buff(ally,a.id,'technique',values,duration);
    }
    function techniqueFreeze(a,targets,chance,coefficient,hp=false){
      for(const i of targets)if(chanceOf('technique-freeze',effectChance(a,chance,i,'freeze'))){
        dummies[i].freeze={owner:a.id,coefficient,hp};
        debuffApplied(a,i);
      }
    }
    function yaoSkill(a){
      const p=params(a.id,'02');
      a.yaoZoneUntil=a.turn+p[0];punch(p[2]);record(a,'Свет десяти граней · зона');
    }
    function navigationSkill(a){
      a.navUntil=a.turn+params(a.id,'02')[1];a.assistUses=a.s.eidolon>=2?2:1;
      record(a,'Навигационный сигнал · поддержка восстановлена');
    }
    function openingSkill(a,target){
      const previous=a.actionKind,oldTarget=a.openingTarget;
      a.actionKind='skill';a.openingTarget=target;
      beginAction(a);
      try{
        // The release inserts Skill02 and zeroes BPNeed only. Normal energy
        // and equipment still apply, but the cast never spends the team's SP.
        energy(a,30,'technique');
        if(['1412','1414'].includes(a.id))batchSkill(a,false,true);
        else if(a.id==='1502'||a.id==='1510'){
          G?.beforeSkill(a);
          if(a.id==='1502')yaoSkill(a);else navigationSkill(a);
        }else castRegularSkill(a,true);
        if(G)finishSkill(a);
      }finally{a.actionKind=previous;a.openingTarget=oldTarget;}
    }
    function techniqueEffect(step,repeatWave=false){
      const a=find(step.id),p=skill(a.id,'07')?.params?.[0]||[];
      const target=find(step.ally)||focusFor(a),all=allTargets();
      if(!all.length||!present(a))return;
      beginAction(a);a.actionKind='technique';
      record(a,repeatWave?'Эффект техники в начале волны':'Применение техники',0,repeatWave?'wave-technique':'technique',null,{wave:boss?.wave||1,recipient:techniqueRules.targeted.includes(a.id)?target.id:a.id,
        cost:repeatWave?0:techniqueRules.cost(a.id)*techniqueRules.uses(step),priority:techniqueRules.priority(a.id)});
      const party=actors.filter(present);
      switch(a.id){
        case '1001':
          reduceToughness(a,0,20);
          techniqueFreeze(a,[randomTarget()],p[0],p[2]);break;
        case '1002':case '1013':case '1401':
          techniqueBuff(a,[a],{atk:p[0]},p[1]);break;
        case '1003':
          techniqueDebuff(a,all,'himekoFireVulnUntil',p[2],p[0]);break;
        case '1004':
          for(const i of all)if(chanceOf('technique-imprison',effectChance(a,p[0],i,'imprisonment'))){
            dummies[i].imprisonedUntil=dummies[i].turn+1;
            dummies[i].distance+=10000*p[1];debuffApplied(a,i);
          }break;
        case '1005':
          techniqueHit(a,p[2]);
          for(const i of allTargets())kafkaShock(a,i);break;
        case '1006':
          techniqueHit(a,p[0],all,{ignoreWeakness:true});break;
        case '1008':case '1009':case '1206':case '1214':
          techniqueHit(a,p[0]);
          if(a.id==='1009')astaCharge(a,all);break;
        case '1014':
          techniqueBuff(a,[a],{atk:p[0]},p[1]);resonance(a,p[2]);break;
        case '1015':
          techniqueHit(a,p[0]);a.archerCharge+=p[1];a.resource=a.archerCharge;break;
        case '1101':
          techniqueBuff(a,party,{atk:p[0]},p[1]);break;
        case '1102':
          seeleBoost(a);
          if(a.s.novaflare)techniqueHit(a,params(a.id,'02')[0],[randomTarget()],{guaranteedCrit:true,toughness:20});
          break;
        case '1103':
          techniqueHit(a,p[3],[randomTarget()]);
          for(const i of allTargets())if(chanceOf('technique-shock',effectChance(a,p[0],i,'shock'))){
            setDot(dummies[i],'shock',{owner:a.id,expires:dummies[i].turn+p[2],coefficient:p[1]});
            debuffApplied(a,i);
          }break;
        case '1104':
          for(const ally of party)giveShield(ally,'shield',{amount:(stat(a).def*p[0]+p[2])*shieldScale(a),expires:ally.turn+p[1],source:a.id});
          break;
        case '1105':
          techniqueHit(a,p[3],[randomTarget()]);
          techniqueDebuff(a,allTargets(),'natashaWeakenUntil',p[2],p[0]);break;
        case '1106':{
          const target=randomTarget();
          techniqueHit(a,p[3],[target]);
          for(const i of allTargets())if(chanceOf('technique-pela',effectChance(a,p[0],i)))
            applyDefenseDebuff(a,i,'pelaTechniqueUntil',p[2]);
          finishPelaAttack(a,[target]);
          break;
        }
        case '1107':
          reduceToughness(a,0,20);a.counterAggroUntil=a.turn+p[0];break;
        case '1108':
          for(const d of dummies)d.distance+=10000*p[2];break;
        case '1109':
          techniqueHit(a,p[3],[randomTarget()]);
          applyBurn(a,'hookBurn',allTargets(),p[0],p[1],p[2]);break;
        case '1110':
          for(const ally of party)ally.lynxHot={owner:a.id,expires:ally.turn+p[0]+1};break;
        case '1111':{
          const index=randomTarget();techniqueHit(a,p[0],[index]);
          if(allTargets().includes(index)&&chanceOf('technique-bleed',effectChance(a,p[1],index))){
            const q=params(a.id,'02');setDot(dummies[index],'lukaBleed',{owner:a.id,expires:dummies[index].turn+q[4],coefficient:q[3]});debuffApplied(a,index);
          }a.will=Math.min(4,(a.will||0)+1);break;
        }
        case '1112':a.topazTechniqueEnergy=p[0];break;
        case '1201':drawTile(a,p[0]);break;
        case '1202':
          for(let n=0;n<(step.uses||1);n++)energy(a,p[0],'fixed-technique');break;
        case '1203':a.flowers=1;luochaFlower(a);break;
        case '1204':lordAdd(a,p[0],0);break;
        case '1205':
          loseHP(a,stat(a).hp*p[1]);
          techniqueHit(a,0,all,{baseDamage:stat(a).hp*p[0]});break;
        case '1207':a.bow=p[2];a.bowAcquiredTurn=a.turn;break;
        case '1208':{
          const hp=stat(a).hp,before=party.map(ally=>stat(ally).hp);
          a.matrixHP=hp*params(a.id,'02')[3];a.matrixUntil=a.turn+p[1];a.matrixCCUsed=false;
          party.forEach((ally,i)=>addHP(ally,stat(ally).hp-before[i]));break;
        }
        case '1209':a.yanTechniqueUntil=a.turn+p[2];break;
        case '1210':
          for(let n=0;n<p[1]&&allTargets().length;n++){
            const i=randomTarget();techniqueHit(a,p[0],[i],{toughness:5});
            if(allTargets().includes(i)&&chanceOf('technique-firekiss',effectChance(a,p[2],i)))firekiss(i);
          }break;
        case '1211':
          for(const ally of party){ally.vigorUntil=ally.turn+p[0]+1;ally.vigorHeals=params(a.id,'04')[4]+1;}break;
        case '1212':
          energy(a,p[5],'technique');jingliuGain(a,p[0]);
          techniqueFreeze(a,all,p[1],p[4],a.s.novaflare);break;
        case '1213':
          techniqueHit(a,p[2]);a.squama=(a.squama||0)+p[0];a.resource=a.squama;break;
        case '1215':
          reduceToughness(a,0,20);a.burden=randomTarget();a.burdenHits=0;a.burdenRefunds=0;
          debuffApplied(a,a.burden);break;
        case '1217':techniqueDebuff(a,all,'huohuoAtkUntil',p[2],p[0]);break;
        case '1218':techniqueHit(a,p[0]);ash(a,allTargets(),p[2]);break;
        case '1220':
          if(!repeatWave)a.resource=Math.min(12,a.resource+p[3]);
          techniqueHit(a,techniqueRules.pulledMultiplier(p,step.pulled??1),all,{guaranteedCrit:true,toughness:repeatWave?10:20});break;
        case '1221':
          queueTriggered('yunliTechnique',a,()=>{
            buff(a,a.id,'yunliTechnique',{damage:p[0]},1);
            try{yunliCounter(a,true,randomTarget());}finally{a.buffs=a.buffs.filter(b=>b.key!=='yunliTechnique');}
          });break;
        case '1222':
          fuyuan.actions=params(a.id,'04')[6];fuyuan.distance=10000;a.fuyuanActive=true;
          techniqueDebuff(a,all,'befogUntil',p[0]);break;
        case '1223':techniqueBuff(a,[a],{damage:p[1]},p[2]);break;
        case '1224':energy(a,p[1],'technique');break;
        case '1225':
          a.distance=Math.max(0,a.distance-10000*p[3]);techniqueDebuff(a,all,'fugueDefUntil',p[2],p[1]);break;
        case '1301':
          techniqueDebuff(a,all,'besottedUntil',p[0]);techniqueHit(a,p[1]);break;
        case '1302':techniqueHit(a,p[1]);energy(a,p[2],'technique');break;
        case '1303':case '1412':case '1414':case '1502':case '1510':case '1515':
          openingSkill(a,target);break;
        case '1304':{
          const rolls=step.outcomes??[step.outcome??0],best=Math.max(...rolls);
          techniqueBuff(a,party,{def:p[best]},p[3]);
          if(scenario.audit)record(a,'Красное или чёрное',0,'technique-result',null,{rolls,outcome:best,bonus:p[best]});
          break;
        }
        case '1305':techniqueDebuff(a,all,'ratioTechniqueSlowUntil',p[3],p[1]);break;
        case '1306':
          gainSP(p[0],'technique',a);if(a.s.novaflare)energy(a,p[1],'technique');break;
        case '1307':
          for(const i of all){let chance=p[0],count=0;
            while(count++<64&&chanceOf('technique-arcana',effectChance(a,chance,i))){
              arcanaAdd(i,1,1,true);chance*=p[1];
            }
          }break;
        case '1308':
          techniqueHit(a,p[0],all,{ignoreWeakness:true});a.acheronTechnique=true;break;
        case '1309':energy(a,p[1],'technique');break;
        case '1310':
          for(const i of all)implantWeakness(i,'Fire',p[2]);
          techniqueHit(a,p[1]);break;
        case '1312':a.mishaHits+=p[1];a.resource=a.mishaHits;break;
        case '1313':a.sundayTechnique=true;break;
        case '1314':
          techniqueHit(a,p[1]);a.pawn=Math.min(50,(a.pawn||0)+p[2]);break;
        case '1315':a.boothillTechnique=true;break;
        case '1317':
          energy(a,p[3],'technique');
          for(const i of all){
            reduceToughness(a,i,p[4],{ignoreWeakness:true});
            breakDamage(a,i,p[1],'Imaginary','Техника Раппы · урон пробития');
            for(const j of all.filter(j=>Math.abs(j-i)===1))
              breakDamage(a,j,p[2],'Imaginary','Техника Раппы · соседняя цель');
          }break;
        case '1321':a.dahliaUntil=a.turn+3;break;
        case '1402':
          spawnMemory(a.id);energy(a,p[1],'technique');techniqueHit(a,p[0]);
          if(allTargets().length)dummies[randomTarget()].stitch=true;break;
        case '1403':a.sanctifyUntil=a.turn+p[0];break;
        case '1404':
          techniqueHit(a,0,all,{baseDamage:stat(a).hp*p[1]});
          techniqueDebuff(a,allTargets(),'tauntUntil',p[3]);a.mydeiCharge=(a.mydeiCharge||0)+p[4];break;
        case '1405':{
          const entry=(scenario.prebattle||[]).find(step=>techniqueType(step.id)==='attack');
          const element=data.characters[entry?.id||scenario.entryId||core.id].element;
          for(const i of all)implantWeakness(i,element,p[1]);break;
        }
        case '1406':{
          const before=a.bank||0;techniqueHit(a,p[2]);
          a.bank=(a.bank||0)+((a.bank||0)-before)*p[1];break;
        }
        case '1407':{
          const m=spawnMemory(a.id);m.unit.currentHP=34000*p[1];m.distance=0;
          for(const ally of party)loseHP(ally,ally.currentHP*p[0]);
          a.resource=34000*p[3];break;
        }
        case '1408':
          if(!repeatWave){
            for(const ally of party)if(ally!==a)energy(ally,p[2],'fixed-technique',a);
            phainonGain(p[1]);gainSP(p[3],'technique',a);
          }
          techniqueHit(a,p[0]);break;
        case '1409':
          techniqueBuff(a,party,{hp:p[2]},p[3]);
          for(const ally of party)heal(ally,stat(a).hp*p[0]+p[1],a);break;
        case '1410':
          for(let n=0;n<p[2];n++)hysiApply(all);break;
        case '1413':a.everSkillUntil=a.turn+2;everGain(p[0]);break;
        case '1415':a.cyreneZoneUntil=a.turn+2;break;
        case '1501':gainSP(p[0],'technique',a);techniqueHit(a,p[1]);break;
        case '1503':
          if(target===a)throw Error('Жемчуг не может передать образец себе.');
          addBanger(a,p[1]);a.pearlLearn=p[0];a.pearlModel=target.id;
          a.pearlRefundTarget=data.characters[target.id].path==='Elation'?target.id:undefined;
          break;
        case '1504':techniqueHit(a,p[1]);a.ashCharge=(a.ashCharge||0)+p[2];a.resource=a.ashCharge;break;
        case '1505':techniqueHit(a,p[0]);addBanger(a,p[1]);break;
        case '1506':
          elationHit(a,params(a.id,'03')[2]/all.length,all,'Техника · Премиальная коробочка',p[0],{kind:'technique'});break;
        case '1507':
          reduceToughness(a,all[0],20);techniqueDebuff(a,all,'tauntUntil',1);a.mortTechniqueUntil=a.turn+p[1];break;
        case '1508':a.gems=Math.min(params(a.id,'04')[5],a.gems+p[0]);a.resource=a.gems;break;
        case '1509':techniqueHit(a,p[1]);enthusiasm(p[2]);break;
        case '1512':
          a.distance=Math.max(0,a.distance-10000*p[2]);mood(a,p[0],a);
          techniqueBuff(a,party,{damage:p[1]},2);break;
        case '1511':ahaTurn(p[0]);break;
        case '1514':bite(p[1],'Техника');energy(a,p[2],'technique');techniqueHit(a,p[3]);break;
        case '1513':techniqueHit(a,p[0]);waveFervor(a,p[1]);addBanger(a,p[2]);break;
        case '8001':
          for(const ally of party)heal(ally,stat(ally).hp*p[0],a);break;
        case '8003':
          giveShield(a,'trailShield',{amount:(stat(a).def*p[0]+p[1])*shieldScale(a),expires:a.turn+p[2],source:a.id});break;
        case '8005':techniqueBuff(a,party,{breakEffect:p[0]},p[1]);break;
        case '8007':
          for(const d of dummies)d.distance+=10000*p[1];
          techniqueHit(a,p[2],all,{element:'Ice'});break;
        case '8009':{
          const outcome=step.outcome==='roll'?choose('trailblazer-technique',[.6,.4]):step.outcome??0;
          const bonus=p[outcome===1?0:2];
          techniqueBuff(a,party,{elation:bonus},p[4]);
          if(scenario.audit)record(a,'Результат техники Радости',0,'technique-result',null,{outcome,bonus});
          break;
        }
        default:throw Error('Нет обработчика техники '+a.id);
      }
      const dahliaStep=scenario.prebattle?.find(step=>step.id==='1321');
      if(dahliaStep)for(const [key,hits] of Object.entries(a.breakHits||{})){
        const index=Number(key);
        if(hits.broken>0)
          creditBreak(a,index,breakBase*hits.broken/10*.6*breakMultiplier(a,index),
            'Георгина · суперпробитие начала боя','superbreak');
      }
      a.attackTargets=null;a.breakHits={};activeActor=null;
    }
    function orderedTechniques(){
      return [...(scenario.prebattle||[])].sort((a,b)=>techniqueRules.priority(a.id)-techniqueRules.priority(b.id));
    }
    function applyOpeningTechniques(){
      if(!scenario.prebattle?.length&&!scenario.entryId&&!scenario.enemyInitiates)return;
      const steps=orderedTechniques(),{cost,uses,budget,attack}=preparation(ids,scenario);
      const initiator=scenario.enemyInitiates?null:find(attack||scenario.entryId)||core;
      if(scenario.audit)record(initiator,'Подготовка к бою',0,'preparation',null,
        {cost,uses,budget,remaining:budget-cost,initiator:initiator?.id??null,entryType:attack?'technique':initiator?'normal':'enemy'});
      for(const step of steps){
        // Ward only counters when Yunli herself initiates or is attacked.
        const wrongInitiator=step.id==='1221'&&initiator&&initiator.id!==step.id;
        const requiresAttack=['1102','1207','1314','1404','1405','1501','1504'].includes(step.id);
        if(wrongInitiator||(!initiator&&requiresAttack)){
          if(scenario.audit)record(find(step.id),'Условие техники не выполнено',0,'technique-skipped');
          continue;
        }
        techniqueEffect(step);
      }
      if(initiator&&!attack&&allTargets().length){
        beginAction(initiator);initiator.actionKind='technique';
        reduceToughness(initiator,allTargets()[0],20);
        record(initiator,'Начало боя обычной атакой',0,'entry');
        initiator.attackTargets=null;initiator.breakHits={};activeActor=null;
      }
      const march=find('1224');
      if(march&&uses)marchGain(march,Math.min(params('1224','07',0)[0],uses));
      settleHP();
    }
    // Nested actions may interrupt another actor (or the same actor). Restore
    // the interrupted bookkeeping after the complete handler, including hooks.
    const finishNormalTurn=finishTurn;
    finishTurn=function(actor){
      settleFinal();
      if(actor.novaExtraAction){
        actor.novaExtraAction=false;
        if(scenario.audit)record(actor,'Поддержка · конец дополнительного хода',0,'extra-turn-end',null,{normalTurns:actor.normal,turnCounter:actor.turn,distance:actor.distance});
      }
      return finishNormalTurn(actor);
    };
    runUlts=isolatedAction(runUlts);
    aventFollow=queuedFollowup('aventFollow',aventFollow,a=>(a.blindBet||0)>=7&&allTargets().length>0);
    sixthAfterAttack=isolatedAction(sixthAfterAttack);
    cerydraAction=isolatedAction(cerydraAction);
    feixiaoFollow=triggeredAction('feixiaoFollow',feixiaoFollow);
    ratioFollow=triggeredAction('ratioFollow',ratioFollow);
    kafkaFollow=triggeredAction('kafkaFollow',kafkaFollow,a=>a.s.novaflare?a.kafkaCharges>0:a.fuaReady);
    hertaFollow=queuedFollowup('hertaFollow',hertaFollow,a=>!a.hertaActing&&a.hertaSpins>0&&allTargets().length>0);
    bladeFollow=queuedFollowup('bladeFollow',bladeFollow,a=>a.bladeCharges>=bladeChargeCap(a)&&allTargets().length>0);
    jadeFollow=queuedFollowup('jadeFollow',jadeFollow,a=>(a.jadeCharges||0)>=8&&allTargets().length>0);
    mozeFollow=triggeredAction('mozeFollow',mozeFollow);
    marchFollow=triggeredAction('marchFollow',marchFollow);
    ashFollow=triggeredAction('ashFollow',ashFollow,(a,enhanced)=>!a.ashActing&&(enhanced||a.ashCharge>0));
    yunliCounter=isolatedAction(yunliCounter);
    fuyuanTurn=isolatedAction(fuyuanTurn);
    novaAssist=isolatedAction(novaAssist);
    const settleMemoryReactions=settleMemories;
    settleMemories=function(){
      const m=memo('1409');
      if(m?.active&&!m.acting&&(m.hurt?.size||0))
        queueTriggered('icaRecovery',m.owner,()=>{beginAction(m.unit);settleMemoryReactions();},{
          unique:true,executor:m.unit,available:()=>m.active&&(m.hurt?.size||0)>0,unavailableReason:'not-ready'
        });
    };
    // Standing dummies stay at 100% HP. Optional toughness is restored on their turn;
    // take turns for DoT/debuff durations, and never attack or die.
    function entryStage(stage){if(scenario.audit)record(null,'Начало боя · '+stage,0,'entry-phase',null,{stage,orderingBasis:'staged-model-policy'});}
    rosterEnemyEntry(dummies);
    if(waves)waveStart();
    else if(boss)record(null,'Гепард · начало фазы 1',0,'phase-start');
    entryStage('passive-resources');
    const rinAtEntry=find('1508');if(rinAtEntry)rinAtEntry.gems=params('1508','04')[0];
    for(const a of actors)coneEnergy(a,'entry');
    if(find('1303'))for(const actor of actors)if(actor.id!=='1303')buff(actor,'1303','ruanSpeed',{speedPct:params('1303','04')[0]},100000);
    if(find('1403')){energy(find('1403'),30,'entry');find('1403').tribSeen=new Set();}
    if(find('1410')){find('1410').hysiUntil=3;gainSP(1,'entry',find('1410'));}
    if(find('1308'))dummies[0].knots=5;
    if(find('1307'))blackSwanEntry(find('1307'));
    const novaWolf=find('1006');
    if(novaWolf?.s.novaflare){energy(novaWolf,20,'entry');if(novaWolf.s.eidolon>=2)for(const enemy of dummies)enemy.swE2=true;}
    if(find('1401')){for(const i of allTargets())interpret(i);interpret(randomTarget(),25);}
    if(find('1304'))aventShield(find('1304'));
    if(find('1314'))find('1314').pawn=dummies.length;
    const huohuo=find('1217');
    if(huohuo?.s.novaflare){energy(huohuo,30,'entry');huohuoProvision(huohuo,2);}
    else if(huohuo){huohuo.divineUntil=1;huohuo.divineCleanses=6;}
    const kafka=find('1005');
    if(kafka?.s.novaflare)kafka.resource=kafka.kafkaCharges=params(kafka.id,'04')[4];
    const welt=find('1004');
    if(welt?.s.novaflare)energy(welt,30,'entry');
    for(const [id,amount] of [['1213',15],['1218',15],['1313',25]])if(find(id))energy(find(id),amount,'entry');
    const isCompanion=actor=>actor.id==='1510'||companions.has(actor.id);
    if(G)for(const actor of actors)if(G.has(actor,'327'))
      actor.eq.trailblazePair=isCompanion(actor)&&actors.some(ally=>ally!==actor&&isCompanion(ally));
    if(G)for(const actor of actors){const s=stat(actor);actor.currentHP=s.hp;actor.eq.startSpeed=actor.s.speed+actor.s.baseSpeed*(actor.eq.p.SpeedAddedRatio||0);actor.eq.startCritDamage=s.critDamage;if(G.has(actor,'101',4))gainSP(1,'equipment',actor);}
    if(find('1104'))find('1104').gepardATK=stat(find('1104')).def*.35;
    if(find('1208'))find('1208').reversals=1;
    if(find('1302')){const argenti=find('1302');if(argenti.s.eidolon>=4)argenti.apotheosis=2;energy(argenti,2*dummies.length,'entry');}
    if(find('1001')?.s.eidolon>=2){const march=find('1001'),target=[...actors].sort((a,b)=>a.currentHP/stat(a).hp-b.currentHP/stat(b).hp)[0];giveShield(target,'marchShield',{amount:(stat(march).def*.24+320)*shieldScale(march),expires:target.turn+3,source:march.id});record(march,'Март 7 E2 · начальный щит');}



    if(find('1103'))energy(find('1103'),15,'entry');if(find('1204'))energy(find('1204'),15,'entry');
    if(find('1310'))energyFloor(find('1310'),120);if(find('1111')){const luka=find('1111');luka.will=1;if(luka.s.eidolon>=4)luka.lukaE4=1;}if(find('1003'))find('1003').himekoCharges=1;if(find('1321')){const a=find('1321');a.partner=core===a?focusFor(a).id:core.id;energy(a,35,'entry');dahliaBless(1);}
    if(find('1014')){const a=find('1014');energyFloor(a,216);a.manaBurst=true;resonance(a,1);}if(find('1015')){find('1015').archerCharge=1;find('1015').resource=1;}if(find('1404')){const a=find('1404'),extra=Math.min(4000,Math.max(0,stat(a).hp-4000));a.mydeiCrit=extra*.00012;a.mydeiHeal=extra*.000075;}if(find('1223')?.s.eidolon>=1)energy(find('1223'),20,'entry');
    if(find('1404')?.s.eidolon>=6){const a=find('1404');a.vendettaHP=stat(a).hp*.5;a.vendetta=true;addHP(a,a.vendettaHP);record(a,'Мидей E6 · Кровная месть в начале боя');}
    if(find('8005')?.s.eidolon>=2)buff(find('8005'),'8005','hmcE2',{energyRegen:.25},3);
    if(find('1402'))energyFloor(find('1402'),175);if(find('1408')){find('1408').resource=find('1408').s.eidolon>=6?7:1;find('1408').phainonAtkStacks=1;}if(find('8001'))energy(find('8001'),15,'entry');if(find('8003')?.s.eidolon>=4)find('8003').magma=4;if(find('1312')){find('1312').mishaHits=3;find('1312').resource=3;}
    sixthInit();finalInit();
    if(find('1101'))for(const ally of actors)buff(ally,'1101','bronyaOpeningDefense',{def:.2},2);
    if(find('1315')?.s.eidolon>=1)find('1315').pocket=1;
    if(find('1317')?.s.eidolon>=6)find('1317').rappaCharges=5;
    if(find('1401')?.s.eidolon>=2)find('1401').inspiration=1;
    if(find('1206')?.s.eidolon>=6)sushangSpeed(find('1206'));

    const ratio=find('1305');if(ratio?.s.eidolon>=1)ratio.ratioStacks=4;
    const gallagher=find('1301');if(gallagher?.s.eidolon>=1){gallagher.s.effectRes+=.5;energy(gallagher,20,'entry');}
    if(ellen)bite(3,'Вход в бой');
    if(astra?.s.eidolon>=6)syncopate(10);
    if(aeon){aeon.energy=0;aeon.resource=aeon.s.eidolon>=1?5:0;}
    // Entry SPD/AV events are resolved left-to-right. Sparkle NF E1 cannot
    // enable Vonwacq below its entry threshold (user-confirmed 2026-11-19).
    // Other owner-internal priorities still require individual verification.
    entryStage('speed-thresholds');
    for(const actor of actors){
      if(scenario.audit)record(actor,'Вход в бой · эффекты скорости и продвижения',0,'entry-effects',null,{position:actors.indexOf(actor)+1});
      if(G?.has(actor,'308')&&stat(actor).speed>=120-1e-9){
        actor.distance=timeline.advance(actor.distance,.4);
        if(scenario.audit)record(actor,'Живой Вонвак · продвижение 40%',0,'advance');
      }
      if(actor.id==='1306'&&actor.s.novaflare&&actor.s.eidolon>=1)buff(actor,actor.id,'sparkleNovaSpeed',{speedPct:.15},2);
      if(actor.id==='1508')buff(actor,actor.id,'rinSpeed',{speedPct:.2},3);
      if(actor.id==='1207'&&actor.s.eidolon>=1)for(const ally of actors)buff(ally,actor.id,'yukongE1',{speedPct:.1},2);
      const ratio=({'1314':.5,'1309':.25,'1210':.25,'1414':.4,'1223':.3,'1224':.25,'8007':.3,'1511':.3})[actor.id];
      if(ratio){actor.distance=timeline.advance(actor.distance,ratio);if(scenario.audit)record(actor,'Вход в бой · продвижение '+Math.round(ratio*100)+'%',0,'advance');}
      // These entry-only thresholds must not see later lineup events. Their
      // existing within-owner kit-before-threshold policy is preserved.
      if(G?.has(actor,'330')&&stat(actor).speed>=145-1e-9&&!subspaceBreakEffect){
        subspaceBreakEffect=.18;
        if(scenario.audit)record(actor,'Подпространственный центр · эффект пробития команды +18%',0,'buff');
      }
      if(G?.has(actor,'329')&&elation(actor)>=.4-1e-9){
        actor.distance=timeline.advance(actor.distance,.4);
        if(scenario.audit)record(actor,'Миг радости бога · продвижение действия на 40%',0,'advance');
      }
    }
    entryStage('hp-finalization');
    // Entry passives can increase max HP after the old initial fill. Start
    // at the requested fraction of final max HP before technique costs.
    for(const actor of actors)actor.currentHP=stat(actor).hp*((scenario.startingHP?.[actor.id]??100)/100);
    if(boss)record(null,'Гепард · фаза 1 · призваны стражи',0,'phase',null,{targets:[0,1,2]});
    for(const actor of actors)refreshPunklorde(actor);
    entryStage('techniques');
    applyOpeningTechniques();
    entryStage('initial-statuses');
    for(const status of scenario.initialDebuffs||[]){
      const actor=find(status.id);
      if(!actor)throw Error('Начальное ослабление назначено персонажу вне команды.');
      actor.debuffs??=[];
      actor.debuffs.push({...status,expires:actor.turn+status.turns});
      if(status.kind==='imprisonment'||status.kind==='entangle')actor.distance+=10000*(status.delay??(status.kind==='imprisonment'?.3:.2));
      record(actor,'Начальное ослабление · '+status.kind,0,'debuff');
    }
    entryReady=true;entryStage('reaction-window');
    const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();
    function captureBefore(time){
      while(sampleIndex<checkpoints.length&&checkpoints[sampleIndex].av<time-1e-8){
        checkpoints[sampleIndex++].total=actors.reduce((sum,a)=>sum+a.total,0);
      }
    }
    while(now<=horizon+1e-9&&(!boss||boss.result==='timeout')){
      if(!boss&&actors.every(a=>a.defeated))break;
      settleFinal();
      if(boss){settleEncounter();if(boss.result!=='timeout')break;}
      const seele=find('1102');
      if(seele?.seeleExtraPending&&!seele.defeated&&!form.active){
        if(steps++>=10000)timeline.limit('events',10000);
        eventSerial++;
        seeleExtraTurn(seele);
        continue;
      }
      if(extraTurns.length&&!form.active){if(steps++>=10000)timeline.limit('events',10000);eventSerial++;takeExtraTurn(extraTurns.shift());continue;}
      // Keep one winner: an earlier candidate must never leave a stale flag.
      const ff=find('1310'),robin=find('1309'),ag=find('1402'),mb=find('1507'),summer=find('1512');
      const candidates=actors.map(actor=>({kind:'actor',actor,delta:form.active||actor.departed||actor.defeated||(actor.id==='1309'&&actor.concertoUntil>now)||(actor.id==='1512'&&actor.fever)?Infinity:actor.distance/stat(actor).speed}));
      const schedule=(kind,delta,extra={})=>candidates.push({kind,delta,...extra});
      const sharkActive=present(ellen)&&!controlled(ellen)&&!form.active;
      if(sharkActive)schedule('sharkboo',sharkDistance/params(ellen.id,'04')[0]);
      schedule('lord',lord&&present(find('1204'))&&!controlled(find('1204'))&&!form.active?lord.distance/(60+10*(lord.hits-3)):Infinity);
      schedule('numby',numby&&present(find('1112'))&&!form.active?numby.distance/80:Infinity);
      schedule('fuyuan',fuyuan?.actions>0&&present(find('1222'))&&!form.active?fuyuan.distance/90:Infinity);
      schedule('dragon',dragon?.active&&present(find('1414'))&&!form.active?dragon.distance/165:Infinity);
      schedule('combust',ff?.combustionUntil>now&&!form.active?ff.combustionUntil-now:Infinity);
      schedule('concert',robin?.concertoUntil>now&&!form.active?robin.concertoUntil-now:Infinity);
      for(const m of memories)if(activeMemory(m)&&memoSpeed(m)>0)schedule('memory',m.distance/memoSpeed(m),{memory:m});
      schedule('supreme',ag?.supremeUntil>now&&!form.active?ag.supremeUntil-now:Infinity);
      schedule('form',form.active?form.distance/phainonSpeed(find('1408')):Infinity);
      schedule('aha',elationActors.length&&!form.active?aha.distance/ahaSpeed():Infinity);
      schedule('rage',mb?.rageUntil>now&&!form.active?mb.rageUntil-now:Infinity);
      schedule('summer',summer?.fever&&!form.active?summer.summerDistance/140:Infinity);
      const dummySpeed=targetSpeed;
      for(const index of allTargets())schedule('dummy',dummies[index].distance/dummySpeed(index),{index});
      const selected=timeline.select(candidates);
      if(!selected)break;
      const delta=selected.delta,next=selected.actor,memoryNext=selected.memory,dummyIndex=selected.index;
      const dummyNext=selected.kind==='dummy',summerNext=selected.kind==='summer',ahaNext=selected.kind==='aha',rageNext=selected.kind==='rage',formNext=selected.kind==='form',supremeNext=selected.kind==='supreme',combustNext=selected.kind==='combust',concertNext=selected.kind==='concert',dragonNext=selected.kind==='dragon',fuyuanNext=selected.kind==='fuyuan',numbyNext=selected.kind==='numby',lordNext=selected.kind==='lord';
      captureBefore(now+delta);
      if(now+delta>horizon+1e-8)break;
      if(steps++>=10000)timeline.limit('events',10000);
      if(form.active){form.distance=Math.max(0,form.distance-delta*phainonSpeed(find('1408')));for(const a of actors){if(a.concertoUntil>now)a.concertoUntil+=delta;if(a.combustionUntil>now)a.combustionUntil+=delta;if(a.supremeUntil>now)a.supremeUntil+=delta;if(a.rageUntil>now)a.rageUntil+=delta;}}else for(const m of memories)if(activeMemory(m)&&memoSpeed(m)>0)m.distance=Math.max(0,m.distance-delta*memoSpeed(m));
      if(sharkActive)sharkDistance=Math.max(0,sharkDistance-delta*params(ellen.id,'04')[0]);
      if(!form.active&&summer?.fever)summer.summerDistance=Math.max(0,summer.summerDistance-delta*140);
      if(!form.active&&elationActors.length)aha.distance=Math.max(0,aha.distance-delta*ahaSpeed());
      if(!form.active&&dragon?.active)dragon.distance=Math.max(0,dragon.distance-delta*165);
      if(!form.active&&fuyuan?.actions>0)fuyuan.distance=Math.max(0,fuyuan.distance-delta*90);
      for(const actor of actors)if(!form.active&&!actor.departed&&!(actor.id==='1309'&&actor.concertoUntil>now)&&!(actor.id==='1512'&&actor.fever))actor.distance=Math.max(0,actor.distance-delta*stat(actor).speed);if(lord&&!form.active)lord.distance=Math.max(0,lord.distance-delta*(60+10*(lord.hits-3)));if(numby&&!form.active)numby.distance=Math.max(0,numby.distance-delta*80);for(let i=0;i<dummies.length;i++)dummies[i].distance=Math.max(0,dummies[i].distance-delta*dummySpeed(i));now+=delta;
      if(memory15&&now>nextCycle+1e-8){
        do{nextCycle+=100;}while(now>nextCycle+1e-8);
        exposeWave();
      }
      eventSerial++;
      if(scenario.audit)record(selected.actor||selected.memory?.owner||null,'Очередь · '+selected.kind,0,'scheduled',null,{scheduledKind:selected.kind,selectedDelta:delta,queueIndex:selected.index??null});
      if(dummyNext){
        activeActor=null;enemySerial++;enemyPhase=true;enemyIndex=dummyIndex;
        enemyTurn(dummyIndex);
        enemyPhase=false;enemyIndex=-1;runUlts();
      }
      else if(summerNext){summerTick(summer);runUlts();}
      else if(ahaNext){aha.distance=10000;ahaTurn();runUlts();}
      else if(rageNext){mb.rageUntil=0;energyFloor(mb,data.characters[mb.id].max_sp*.75);record(mb,'Безмерная ярость · окончание');runUlts();}
      else if(formNext)phainonTurn();
      else if(supremeNext){const m=memo('1402');m.active=false;m.owner.memoryActive=false;m.stacks=Math.min(1,m.stacks);ag.supremeUntil=0;energy(ag,20);record(ag,'Высшая форма · Швея исчезает');runUlts();}
      else if(memoryNext){memoryTurn(memoryNext);runUlts();}
      else if(combustNext){ff.combustionUntil=0;record(ff,'Полное сгорание · окончание');runUlts();}
      else if(concertNext){robin.concertoUntil=0;robin.distance=0;record(robin,'Концерт · окончание');runUlts();}
      else if(dragonNext){dragonTurn();runUlts();}
      else if(fuyuanNext){fuyuanTurn();runUlts();}
      else if(selected.kind==='sharkboo'){sharkDistance=10000;sharkAttack();runUlts();}
      else if(numbyNext)numbyTurn();
      else if(lordNext)lordTurn();
      else playTurn(next);
      if(boss)settleEncounter();
      const y=find('1221');if(!form.active&&!y?.defeated&&y?.parry&&y.parryAt<eventSerial&&(!boss||boss.result==='timeout')){queueTriggered('yunliTimeout',y,()=>{if(y.parry)yunliCounter(y,false,randomTarget());},{unique:true});runUlts();}
    }

    captureBefore(Infinity);
    const total=actors.reduce((sum,a)=>sum+a.total,0);
    return {...(waves&&keepLog?{enemyResults:encounterLog.map(({wave,reason,d})=>({wave,reason,...describeEnemy(d),hp:d.hp,damage:d.maxHP-d.hp-(d.debtLoss||0),...(aeon?{elationDebt:d.elationDebt||0,debtLoss:d.debtLoss||0}:{}),breaks:d.breaks}))}:{}),enemyProfiles:dummies.map(d=>({...(waves?describeEnemy(d):{}),resistances:{...d.resistances},defenseBonus:scenario.enemyDefenseBonus||0,mitigation:scenario.enemyMitigation||0})),hitCoverage:{unverifiedToughness:[...packetWarnings]},ids:[...ids],...(boss?{encounter:{result:boss.result,...(waves?{wavesCleared:boss.cleared,waveCount:waves.length,defeated:boss.defeated,stageId:memory15?30001151:null}:{}),phasesCleared:waves?0:boss.cleared,finishAV:boss.result==='timeout'?horizon:now,survivors:actors.filter(a=>!a.defeated).length}}:{}),aha:elationActors.length?{turns:aha.count,punchline:aha.punchline}:null,...(checkpoints.length?{checkpoints}:{}),total,per100AV:total/horizon*100,horizon,damageByTarget,initialStats,memories:memories.map(m=>({owner:m.owner.id,name:m.name,active:m.active,hp:m.unit.currentHP,maxHP:m.baseHP?memoStat(m).hp:0,speed:m.baseHP?memoSpeed(m):0,turns:m.turn})),toughness:dummies.map(d=>({current:d.toughness,max:d.maxToughness,exo:d.exo,breaks:d.breaks})),breakdown:actors.map(a=>({id:a.id,defeated:!!a.defeated,mooncocoon:!!a.moonUntil,damage:a.total,memoDamage:a.memoDamage||0,breakDamage:a.breakDamage||0,superDamage:a.superDamage||0,breaks:a.breakCount||0,turns:a.normal,ults:a.ults,followups:a.followups,energy:a.energy,resource:a.resource,currentHP:Math.min(a.currentHP,stat(a).hp),maxHP:stat(a).hp,shield:Math.max(0,...activeShields(a).map(key=>a[key].amount)),recorded:a.bank||0,ode:a.ode||null,godmode:!!a.godmode,mood:a.mood||0,assistUses:a.assistUses||0,banger:banger(a),elation:elation(a),special:a.gems??a.enthusiasm??0})),events,finalSP:sp,maxSP};
  }
  function compareResults(a,b){
    if(a.encounter&&b.encounter){const wins=row=>row.encounter.wins??Number(row.encounter.result==='victory');const difference=wins(b)-wins(a);if(difference)return difference;if(wins(a)&&wins(a)===(a.encounter.count??1))return (a.encounter.meanFinishAV??a.encounter.finishAV)-(b.encounter.meanFinishAV??b.encounter.finishAV)||b.total-a.total;}
    return b.total-a.total;
  }
  function createRotationSearch(ids,profiles,scenario,data,actor){
    if(!ids.includes(actor))throw Error('Выбери участника состава для подбора ротации.');
    const openings=[undefined,['basic','basic'],['basic','skill'],['skill','basic'],['skill','skill']];
    const enemies=canonical(actor)==='1002'&&['gepard','waves','memory15'].includes(scenario.encounter)?[undefined,'weakest']:[undefined];
    const candidates=[];
    for(const opening of openings)
      for(const reserve of [undefined,1,2])
        for(const ultimate of [undefined,'buff'])
          for(const ally of [undefined,...ids.filter(id=>id!==actor)])
            for(const enemy of enemies)candidates.push({actor,opening,reserve,ultimate,ally,enemy});
    const top=[];
    let checked=0;
    const baseline=evaluate(ids,profiles,{...scenario,rotation:undefined},data);
    return {total:candidates.length,step(batch=1){
      for(let i=0;i<batch&&checked<candidates.length;i++){
        const rotation=candidates[checked++];
        const row={...evaluate(ids,profiles,{...scenario,rotation},data),rotation};
        top.push(row);
        top.sort(compareResults);
        if(top.length>5)top.pop();
      }
      return {total:candidates.length,checked,done:checked===candidates.length,top,baseline};
    }};
  }
  function combinations(values,k){if(!Number.isInteger(k)||k<0||k>values.length)return [];const result=[];function visit(start,current){if(current.length===k){result.push(current);return;}for(let i=start;i<=values.length-(k-current.length);i++)visit(i+1,[...current,values[i]]);}visit(0,[]);return result;}
  function createSearch(core,pool,profiles,scenario,data,candidates={}){
    if(!compatible(core))throw Error('Выбери один Путь Первопроходца и одну форму Март 7.');
    validateScenario(scenario);if(!Array.isArray(core)||core.length<1||core.length>4||new Set(core).size!==core.length)throw Error('Зафиксируй от 1 до 4 разных персонажей в коре.');
    if(!Array.isArray(pool)||new Set(pool).size!==pool.length)throw Error('В пуле есть повторяющиеся персонажи.');
    for(const id of [...core,...pool])if(!models[id])throw Error('Персонаж пока не поддержан симулятором: '+(data.characters[id]?.name||id));
    const available=(pool.length?pool:Object.keys(models).filter(id=>!aliases[id])).filter(id=>!core.includes(id)).sort(),choices=combinations(available,4-core.length).filter(choice=>compatible([...core,...choice])&&(!scenario.requireSustain||[...core,...choice].some(id=>models[id].role==='sustain')));if(!choices.length)throw Error(scenario.requireSustain?'Нет допустимой команды со састейном. Добавь састейна в пул или кор и оставь ему место.':'В пуле недостаточно персонажей для команды из четырёх.');
    const options={};
    for(const id of [...new Set([...core,...available])]){
      const variants=candidates[id]||[];
      options[id]=variants.length?variants:[{profile:profiles[id]||defaults(id,data)}];
      for(const variant of options[id])validateStats(variant.profile);
    }
    if(scenario.prebattle?.length||scenario.entryId||scenario.techniquePoints!==undefined){
      let lastError;
      const valid=choices.filter(choice=>{
        const team=[...core,...choice];
        try{preparation(team,forTeam(team,scenario));return true;}
        catch(error){lastError=error;return false;}
      });
      if(!valid.length)throw lastError;
      choices.length=0;for(const choice of valid)choices.push(choice);
    }
    const battleCount=ids=>ids.reduce((count,id)=>count*options[id].length,1);
    const total=choices.reduce((sum,choice)=>sum+battleCount([...core,...choice]),0);
    if(total>250000)throw Error('Больше 250 000 боёв. Сузь пул персонажей или список кандидатов.');
    let checked=0,rosterIndex=0,variantIndex=0,best=null,bestFocus=null;
    const top=[],focusTop=[];
    const focusDamage=row=>row.breakdown[0].damage;
    const byFocus=(a,b)=>focusDamage(b)-focusDamage(a)||compareResults(a,b);
    return {total,step(batch=2){
      for(let i=0;i<batch&&checked<total;i++){
        const ids=[...core,...choices[rosterIndex]];
        let cursor=variantIndex;
        const battleProfiles={},builds={};
        for(const id of ids){
          const variants=options[id];
          const variant=variants[cursor%variants.length];
          cursor=Math.floor(cursor/variants.length);
          battleProfiles[id]=variant.profile;
          if(variant.id)builds[id]=variant.id;
        }
        const result=evaluate(ids,battleProfiles,{...forTeam(ids,scenario),focus:core[0]},data);
        const row={...result,builds,profiles:battleProfiles};
        if(!best||compareResults(row,best)<0)best=row;
        if(!bestFocus||byFocus(row,bestFocus)<0)bestFocus=row;
        checked++;
        variantIndex++;
        if(variantIndex===battleCount(ids)){
          top.push(best);
          top.sort(compareResults);
          if(top.length>10)top.pop();
          focusTop.push(bestFocus);
          focusTop.sort(byFocus);
          if(focusTop.length>10)focusTop.pop();
          bestFocus=null;
          rosterIndex++;
          variantIndex=0;
          best=null;
        }
      }
      return {total,checked,rosters:choices.length,done:checked===total,top,focusTop};
    }};
  }
  const eidolonModels=new Set(['1514','1515','1511','1308','1220','1309','1313','1218','1204','1213',
    '1009','1202','1303','1217','1304','1208','1225','1301','1106','1305',
    '1101','1306','1006','1104','1105','1211','1203','1003','1107','1112',
    '1002','1103','1109','1210','1108','1111','1206','1207','1215','1102',
    '1001','1004','1005','1008','1013','1205','1209','1212','1302','1310',
    '1014','1015','1110','1201','1214','1221','1222','1223','1224','1312',
    '1307','1314','1315','1317','1401','1403','1405','1406','1410','1412',
    '1321','1402','1404','1407','1408','1409','1413','1414','1415','8005',
    '1501','1502','1503','1504','1505','1506','1507','1508','1509','1510',
    '1512','1513','8001','8003','8007','8009'].filter(id=>models[id]));
  root.HSR_TEAM={apotheosisRules,techniqueRules,preparation,forTeam,companionRules,copyRules,encounters,resourceRules,incomingRules,statusRules,damageRules,breakRules,models,aliases,techniqueType,validatePrebattle,novaflareModels,catalogNovaflare,eidolonModels,canonical,defaults,timeline,packetPlans,packetRules,validateStats,validateScenario,battleIdentity,validateBattleRequest,simulate,evaluate,compareBattles,createFarmSearch,combinations,createSearch,compatible,battleInput,replayBattle,compareResults,createRotationSearch};
})(typeof window==='undefined'?globalThis:window);

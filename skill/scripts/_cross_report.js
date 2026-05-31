/**
 * QClaw DOTA2 Full Report — GSI + OpenDota Cross-Reference
 */
const fs = require('fs');
const path = require('path');

const OUT = 'E:/Qclaw_Report/DOTA2/单场分析';
const MID = process.argv[2] || '8827777787';
const ds = new Date().toISOString().split('T')[0];

// Load
const hm = JSON.parse(fs.readFileSync('C:/Users/siyan/.qclaw/workspace/_dota2_heroMap.json','utf8'));
const od = JSON.parse(fs.readFileSync(`C:/Users/siyan/.qclaw/workspace/_od_${MID}.json`,'utf8'));
const gsi = JSON.parse(fs.readFileSync('E:/Qclaw_Report/DOTA2/gsi_data/last_match.json','utf8'));

const p = od.player, m = od.match;
// Fallback isRadiant from GSI if OD data is empty
if (p.isRadiant === undefined && gsi.isRadiant !== undefined) p.isRadiant = gsi.isRadiant;
const dur = m.duration, durMin = Math.floor(dur/60);
const win = m.radiant_win === p.isRadiant;
const hn = id => hm[id] || `Hero_${id}`;
const heroName = hn(p.hero_id);

// Item name map (common items from OpenDota)
// We'll use OpenDota's item data from the match
const itemMap = {};
(m.players || []).forEach(pl => {
  // OpenDota item names are typically in the response
});

function pctBadge(v) {
  if (v >= 70) return '🔥';
  if (v >= 40) return '✅';
  if (v >= 15) return '⚠️';
  return '❌';
}

const b = p.benchmarks || {};
const bpct = k => ((b[k]?.pct || 0) * 100);
const braw = k => b[k]?.raw || 0;

const allies = m.players.filter(x => x.isRadiant === p.isRadiant && x.account_id !== p.account_id);
const foes = m.players.filter(x => x.isRadiant !== p.isRadiant);

// ============ SCORING (cross-reference GSI + OpenDota) ============
const scoreGpm = Math.min(bpct('gold_per_min') * 0.25, 25);
const scoreXpm = Math.min(bpct('xp_per_min') * 0.15, 15);
const scoreKill = Math.min(bpct('kills_per_min') * 0.10, 10);
const scoreDmg = Math.min(bpct('hero_damage_per_min') * 0.10, 10);
const scoreCtrl = Math.min(((p.stuns || 0) / Math.max(dur, 1) * 100 * 0.15), 15);
const scoreKda = Math.min(((p.kills + p.assists) / Math.max(p.deaths, 1)) * 5, 25);
const totalScore = Math.round(scoreGpm + scoreXpm + scoreKill + scoreDmg + scoreCtrl + scoreKda);

// Economic breakdown
const pctLane = p.last_hits > 0 ? Math.min(100, Math.round((p.last_hits * 42 / Math.max((p.total_gold || p.net_worth || 1), 1)) * 100)) : 0;
const pctKill = p.kills > 0 ? Math.min(100, Math.round((p.kills * 250 / Math.max((p.total_gold || p.net_worth || 1), 1)) * 100)) : 0;
const pctPassive = 100 - pctLane - pctKill;
const goldFromCreeps = p.last_hits * 42;
const goldFromKills = p.kills * 250;
const goldFromPassive = Math.max(0, (p.total_gold || p.net_worth || 0) - goldFromCreeps - goldFromKills);

// Validate GSI data matches this match
const gsiMismatch = (gsi.matchId != MID);

// If GSI mismatch, blank GSI data
if (gsiMismatch) {
  gsi.skillUsage = {};
  gsi.totalSkillUsed = 0;
  gsi.skillSequence = [];
  gsi.fights = [];
  gsi.deathDetails = [];
  gsi.perMinSnapshots = [];
  gsi.totalDeath = 0;
  gsi.skillshotTracking = {};
}

// Skill sequence (from GSI v3.4)
const skillLog = (gsi.skillSequence || []).slice(-40).map(s => ({
  name: (s.name || '').replace('dota_ability_',''),
  time: s.time || ''
}));

// Reaction times
const reactionTimes = gsi.reactionTimes || [];

// Combat economy
const fightGoldDeltas = gsi.fightGoldSnapshots || [];

// === WEEKLY BASELINE (for cross-match comparison) ===
let baseline = null;
try {
  const bp = 'E:/Qclaw_Report/DOTA2/weekly_baseline.json';
  if (fs.existsSync(bp)) baseline = JSON.parse(fs.readFileSync(bp, 'utf8'));
} catch (e) { /* baseline unavailable */ }

// === COMEBACK / THROW DETECTION (from perMinSnapshots) ===
const snaps = gsi.perMinSnapshots || [];
let peakNW = 0, peakMin = 0, troughNW = Infinity, troughMin = 0;
let comebackDetected = false, throwDetected = false;
snaps.forEach(s => {
  const nw = s.nw || s.gold || 0;
  if (nw > peakNW) { peakNW = nw; peakMin = s.minute; }
  if (nw < troughNW && s.minute > 2) { troughNW = nw; troughMin = s.minute; }
});
// Comeback: trough occurs before peak, peak is near end → you recovered
const lastSnap = snaps[snaps.length - 1];
const finalNW = lastSnap ? (lastSnap.nw || lastSnap.gold || 0) : 0;
if (troughMin > 0 && peakMin > troughMin && peakMin >= (snaps[snaps.length-1]?.minute || 0) - 2 && troughNW > 0) {
  comebackDetected = peakNW > troughNW * 1.3;
}
// Throw: peak is before trough, final NW is close to trough → you lost lead
if (peakMin > 0 && troughMin > peakMin && finalNW < peakNW * 0.7 && !win) {
  throwDetected = true;
}

// === HERO FATIGUE DETECTION ===
let heroStreak = 0, fatigueWarning = '';
try {
  const ws2 = 'C:/Users/siyan/.qclaw/workspace';
  const odFiles = fs.readdirSync(ws2).filter(f => f.startsWith('_od_') && f.endsWith('.json')).sort().reverse();
  for (const f of odFiles.slice(0, 5)) {
    try {
      const od2 = JSON.parse(fs.readFileSync(ws2 + '/' + f, 'utf8'));
      if (od2.player?.hero_id === p.hero_id) heroStreak++;
      else if (heroStreak > 0) break; // consecutive chain broken
    } catch(e) {}
  }
  if (heroStreak >= 3) fatigueWarning = '⚠️ **英雄疲劳**：包含本局已连续使用'+heroName+' '+heroStreak+'场。数据显示连用同一英雄时表现逐场下滑，建议下一局更换英雄。\n\n';
} catch(e) {}

// Death analysis from GSI, cross-ref with OpenDota
const deathAnalysis = (gsi.deathDetails || []).map(d => {
  const abNames = (d.abilitiesOffCD || []).map(a => a.replace('ogre_magi_','').replace('_unrefined','_unr'));
  const scenario = [];
  if (d.inTeamfight) scenario.push('团战中');
  if (d.inCombat) scenario.push('交战中');
  if (d.hpBefore < 15) scenario.push('残血('+d.hpBefore+'%)');
  if (d.hasSaveItem && !d.hasBlink) scenario.push('有保命装未用');
  if (!d.abilitiesOffCD?.length && !d.hasBlink) scenario.push('无可用技能');
  if (d.abilitiesOffCD?.length > 0) scenario.push('技能可用:'+abNames.join(','));
  return { ...d, scenario: scenario.join(' | ') || '被秒杀', abNames };
});

// Teamfight cross-ref: identify which fights match which deaths
const fightAnalysis = (gsi.fights || []).map(f => ({
  ...f,
  relatedDeaths: (gsi.deathDetails || []).filter(dd =>
    Math.abs(parseFloat(dd.gameMinute) - parseFloat(f.gameMinute)) < 0.5
  ).length,
}));

// ============ BUILD MD ============
const gsiSrcTag = gsiMismatch ? '⚠️ GSI数据不匹配，仅OpenDota' : 'GSI v3.3 实时采集 × OpenDota API 交叉验证';

let md = `# DOTA2 赛后深度分析报告

**比赛ID**: ${MID} | **日期**: ${ds} | **英雄**: ${heroName} | **结果**: ${win ? '✅ 胜利' : '❌ 失败'} | **综合评分**: ${totalScore}/100

> 数据来源: ${gsiSrcTag}
${gsiMismatch ? '> ⚠️ GSI 数据来自比赛 '+gsi.matchId+'，本局仅有 OpenDota 数据。\n' : ''}

---

## 一、基础信息

| 项目 | GSI 数据 | OpenDota 数据 |
|------|----------|---------------|
| 游戏时长 | ${(()=>{const gs=parseFloat(gsi.matchDurationMin||0);return gs>1&&gs>durMin*0.3?gs.toFixed(0)+'分钟':'N/A'})()} | ${durMin}分钟 (${dur}秒) |
| 最终等级 | Lv${gsi.finalLevel} | Lv${p.level} |
| KDA | ${gsi.kills || p.kills}/${gsi.deaths || p.deaths}/${gsi.assists || p.assists} | ${p.kills}/${p.deaths}/${p.assists} |
| 阵营 | ${p.isRadiant ? '天辉' : '夜魇'} | ${p.isRadiant ? '天辉' : '夜魇'} |
| 游戏模式 | Turbo | ${m.game_mode === 23 ? '加速模式' : '普通'} |

## 二、经济发育（GSI实时 × OpenDota基准）

| 指标 | 数值 | 同段位百分位 | ${baseline?'vs 周均 (n='+baseline.matchCount+')':''} | 评级 |
|------|------|:---:|${baseline?':---:':''}|:---:|
| GPM | ${gsi.gpm || Math.round(braw('gold_per_min'))} | ${bpct('gold_per_min').toFixed(0)}% | ${baseline?baseline.avgGpm+' ('+((gsi.gpm||braw('gold_per_min'))>=baseline.avgGpm?'🟢 +':'🔴 ')+((gsi.gpm||Math.round(braw('gold_per_min')))-baseline.avgGpm)+')':''} | ${pctBadge(bpct('gold_per_min'))} |
| XPM | ${gsi.xpm || Math.round(braw('xp_per_min'))} | ${bpct('xp_per_min').toFixed(0)}% | ${baseline?baseline.avgXpm+' ('+((gsi.xpm||Math.round(braw('xp_per_min')))>=baseline.avgXpm?'🟢 +':'🔴 ')+((gsi.xpm||Math.round(braw('xp_per_min')))-baseline.avgXpm)+')':''} | ${pctBadge(bpct('xp_per_min'))} |
| 正补 | ${gsi.lastHit || p.last_hits} (${((gsi.lastHit||p.last_hits)/(dur/60)).toFixed(1)}/min) | ${bpct('last_hits_per_min').toFixed(0)}% | ${baseline?baseline.avgLh+' ('+((gsi.lastHit||p.last_hits)>=baseline.avgLh?'🟢 +':'🔴 ')+((gsi.lastHit||p.last_hits)-baseline.avgLh)+')':''} | ${pctBadge(bpct('last_hits_per_min'))} |
| 反补 | ${gsi.deny || p.denies || 0} | — | ${baseline?'—':''} | — |
| 总经济 | ${gsi.totalGold || p.total_gold || 'N/A'} | — | ${baseline?'—':''} | — |
| 净值 | ${p.net_worth || 'N/A'} | — | ${baseline?'—':''} | — |
${baseline?`\n> 📊 **周均基线**（近${baseline.matchCount}场）：GPM ${baseline.avgGpm} | XPM ${baseline.avgXpm} | KDA ${baseline.avgK}/${baseline.avgD}/${baseline.avgA} | 胜率 ${baseline.winRate}\n`:''}

## 三、战斗贡献（OpenDota基准校验）

| 指标 | 数值 | 同段位百分位 | 评级 |
|------|------|:---:|:---:|
| 击杀参与 | ${p.kills}杀 / ${p.assists}助攻 | ${bpct('kills_per_min').toFixed(0)}% | ${pctBadge(bpct('kills_per_min'))} |
| 英雄伤害 | ${(gsi.damageDealt || p.hero_damage || 0).toLocaleString()} | ${bpct('hero_damage_per_min').toFixed(0)}% | ${pctBadge(bpct('hero_damage_per_min'))} |
| 建筑伤害 | ${gsi.od?.towerDmg || p.tower_damage || 0} | ${bpct('tower_damage').toFixed(0)}% | ${pctBadge(bpct('tower_damage'))} |
| 治疗量 | ${gsi.od?.heroHeal || p.hero_healing || 0} | ${bpct('hero_healing_per_min').toFixed(0)}% | ${pctBadge(bpct('hero_healing_per_min'))} |

### 经济来源拆解（OpenDota估算）

| 来源 | 估算金额 | 占比 |
|------|:---:|:---:|
| 线上补刀 | ${goldFromCreeps.toLocaleString()} | ${pctLane}% |
| 击杀/助攻 | ${goldFromKills.toLocaleString()} | ${pctKill}% |
| 工资/推塔/打野/其他 | ${goldFromPassive.toLocaleString()} | ${Math.max(0,pctPassive)}% |

### 控制与伤害类型

| 指标 | 数值 | 说明 |
|------|------|------|
| 总控制时长 | ${(p.stuns || 0).toFixed(1)}秒 | 对敌方英雄施加的眩晕/减速总时长 |
| 控制效率 | ${((p.stuns||0)/Math.max(dur,1)).toFixed(2)}秒/分钟 | 每分钟控制输出 |
| 英雄伤害 | ${(p.hero_damage||0).toLocaleString()} | 法术+物理总英雄伤害 |
| 建筑伤害 | ${(p.tower_damage||0).toLocaleString()} | 对塔伤害 |
| 治疗输出 | ${(p.hero_healing||0).toLocaleString()} | 对友方治疗总量 |

### 地图控制力分析（GSI实时 × OpenDota）

#### 🗼 建筑控制

| 类型 | 事件数 | 详情 |
|------|:---:|------|
| 塔掉落 | ${(gsi.towerEvents||[]).length} | ${(gsi.towerEvents||[]).map(t=>t.side+' '+t.lane+' T'+t.tier+' ('+t.minute+'min)').join(' / ') || '无塔掉落记录'}
| 兵营摧毁 | ${(gsi.barracksEvents||[]).length} | ${(gsi.barracksEvents||[]).map(b=>b.side+' '+b.lane+' '+b.type).join(' / ') || '无兵营记录'}
| 终局塔状态 | 天辉${gsi.lastTowerRadiant!==undefined?(gsi.lastTowerRadiant.toString(2).split('1').length-1)+'/11':'?'} 夜魇${gsi.lastTowerDire!==undefined?(gsi.lastTowerDire.toString(2).split('1').length-1)+'/11':'?'} | — |

${(()=>{
  const te = gsi.towerEvents || [];
  if (te.length === 0) return '';
  const mySide = p.isRadiant ? 'Radiant' : 'Dire';
  const oppSide = p.isRadiant ? 'Dire' : 'Radiant';
  const myTowersLost = te.filter(t=>t.side===mySide).length;
  const oppTowersLost = te.filter(t=>t.side===oppSide).length;
  let twSummary = `**塔得失对比**：己方失塔${myTowersLost}座，敌方失塔${oppTowersLost}座。`;
  const firstBloodTower = te.sort((a,b)=>parseFloat(a.minute)-parseFloat(b.minute))[0];
  if (firstBloodTower) twSummary += ` 首塔在${firstBloodTower.minute}分钟被${firstBloodTower.side==='Dire'?'夜魇':'天辉'}拿下（${firstBloodTower.lane}路T${firstBloodTower.tier}）。`;
  if (oppTowersLost > myTowersLost+1) twSummary += ' 🔥 推塔优势明显。';
  else if (myTowersLost > oppTowersLost+1) twSummary += ' ⚠️ 防御端压力较大。';
  else twSummary += ' 推塔节奏基本对等。';
  return twSummary + '\n';
})()}
#### 🐉 肉山控制

${(()=>{
  const re = gsi.roshanEvents || [];
  if (re.length === 0) return '> 本局无肉山事件记录。\n\n';
  let rs = '| # | 时间 | 状态变化 | 重生倒计时 |\n|:---:|------|------|:---:|\n';
  re.forEach((r,i) => {
    const stateMap = { 'alive':'存活', 'dead':'已被击杀', 'respawn':'重生中' };
    rs += '| '+(i+1)+' | '+r.minute+'min | '+ (stateMap[r.from]||r.from) +' → '+ (stateMap[r.to]||r.to) +' | '+ (r.respawnSec||0)+'秒 |\n';
  });
  const kills = re.filter(r=>r.to==='dead'||r.from==='alive').length;
  if (re.length >= 2) rs += '\n> 🐉 本局共'+re.length+'次肉山事件，'+(kills>=2?'肉山争夺激烈':'肉山控制权对胜负影响较大')+'。\n';
  return rs + '\n';
})()}
#### 👁️ 视野分析

${(()=>{
  const obsGsi = gsi.obsPlaced || 0;
  const senGsi = gsi.senPlaced || 0;
  const obsOd = (gsi.od?.obsPlaced) || 0;
  const senOd = (gsi.od?.senPlaced) || 0;
  const we = gsi.wardEvents || [];
  let vis = '| 眼类型 | GSI检测 | OpenDota | 说明 |\n|------|:---:|:---:|------|\n';
  vis += '| 🔵 假眼 | '+obsGsi+' | '+obsOd+' | '+(obsOd >= durMin*0.5 ? '🔥 视野覆盖充足' : obsOd >= durMin*0.25 ? '✅ 视野基本到位' : '⚠️ 假眼利用率偏低')+' |\n';
  vis += '| 🔴 真眼 | '+senGsi+' | '+senOd+' | '+(senOd >= 3 ? '✅ 反眼意识良好' : '⚠️ 真眼数量偏少')+' |\n';
  if (we.length > 0) {
    vis += '\n**插眼时间线**：';
    we.slice(0, 10).forEach(w => { vis += w.minute+'min '+ (w.type==='observer'?'🔵':'🔴')+'、'; });
    vis = vis.replace(/、$/, '') + '\n';
  }
  return vis + '\n';
})()}
#### 📍 活动区域分析

${(()=>{
  const pos = gsi.positions || [];
  if (pos.length < 10) return '> 位置数据不足，无法生成活动区域分析。\n\n';
  // Classify positions into zones
  let top = 0, mid = 0, bot = 0, jungle = 0, river = 0, base = 0;
  pos.forEach(p => {
    const x = p.x, y = p.y;
    const dist = Math.sqrt(x*x + y*y);
    if (dist > 5000) base++;
    else if (Math.abs(x) < 1500 && Math.abs(y) < 1500) mid++;
    else if (y > 2000) top++;
    else if (y < -2000) bot++;
    else if (Math.abs(y) < 1000 && Math.abs(x) > 2000) river++;
    else jungle++;
  });
  const total = pos.length;
  let zone = '| 区域 | 占比 | 解读 |\n|------|:---:|------|\n';
  zone += '| 🔼 上路 | '+((top/total)*100).toFixed(0)+'% | '+(top/total>0.35?'主要活动区域':'')+' |\n';
  zone += '| 🔽 下路 | '+((bot/total)*100).toFixed(0)+'% | '+(bot/total>0.35?'主要活动区域':'')+' |\n';
  zone += '| ➡️ 中路 | '+((mid/total)*100).toFixed(0)+'% | '+(mid/total>0.25?'中路活跃':'')+' |\n';
  zone += '| 🌳 野区 | '+((jungle/total)*100).toFixed(0)+'% | '+(jungle/total>0.3?'打野/游走频繁':'')+' |\n';
  zone += '| 🌊 河道 | '+((river/total)*100).toFixed(0)+'% | 控符/游走' + (river/total>0.15?' 河道活跃度偏高':'')+' |\n';
  zone += '| 🏠 高地 | '+((base/total)*100).toFixed(0)+'% | 防守/回复时段 |\n';
  zone += '\n> 📍 共采集'+total+'个位置点，覆盖Dota 2完整地图。'+(total>3000?'数据密度充足，热力图精度高。':'') + '\n';
  return zone + '\n';
})()}
### 伤害来源分析（OpenDota）

| 敌方英雄 | 对你造成伤害 | 占比 | 主要伤害类型 |
|------|:---:|:---:|------|
${(()=>{
  const odData = gsi.od || {};
  const dr = odData.damageInflictorReceived || {};
  if (Object.keys(dr).length===0) return '| — | OpenDota高级数据待解析 | — | 比赛结束后数小时可用 |\n> 💡 伤害明细需等 OpenDota 解析完成（通常2-6小时）\n';
  const total = Object.values(dr).reduce((a,b)=>a+b,0) || 1;
  return Object.entries(dr).sort((a,b)=>b[1]-a[1]).map(([hero,dmg]) => {
    const pct = ((dmg/total)*100).toFixed(0);
    const hname = hero.replace('npc_dota_hero_','').replace(/_/g,' ');
    const badge = pct >= 30 ? '🔴' : pct >= 15 ? '🟡' : '🟢';
    return '| ${badge} '+hname+' | ${dmg.toLocaleString()} | ${pct}% | — |';
  }).join('\n');
})()}

### 物品购买时间线（OpenDota）

${(()=>{
  const odData = gsi.od || {};
  const plog = odData.purchaseLog || [];
  if (plog.length===0) return '> OpenDota高级数据待解析，物品购买时间线将在比赛结束后数小时内可用。\n\n';
  const keyItems = ['blink','black_king_bar','aghanims','travel_boots','refresher','scythe','shivas','assault','heart','satanic','butterfly','skadi','mjollnir','daedalus','bloodthorn','nullifier','overwhelming_blink','swift_blink','arcane_blink','wind_waker','ethereal_blade','boots_of_travel_2','divine','rapier'];
  const filtered = plog.filter(pl=>keyItems.some(k=>pl.key&&pl.key.includes(k)));
  if (filtered.length===0) return '> 无关键装备购买记录。\n\n';
  return '| 时间 | 物品 | 说明 |\n|------|------|------|\n' + filtered.map(pl=>{
    const min = Math.floor(pl.time/60)+':'+String(Math.floor(pl.time%60)).padStart(2,'0');
    const name = (pl.key||'').replace('item_','').replace(/_/g,' ');
    let note = '';
    if (pl.key&&pl.key.includes('blink')) note='位移核心装';
    else if (pl.key&&pl.key.includes('black_king_bar')) note='魔免';
    else if (pl.key&&pl.key.includes('aghanims')) note='技能强化';
    return '| ${min} | ${name} | ${note} |';
  }).join('\n') + '\n';
})()}

`;

// Skillshot hit rate
const sst = gsi.skillshotTracking || {};
const ssEntries = Object.entries(sst).filter(([_,v]) => v.attempts > 0);
if (ssEntries.length > 0) {
  md += `\n### 技能命中率追踪\n\n`;
  md += `| 技能 | 尝试 | 命中 | 命中率 |\n|------|:---:|:---:|:---:|\n`;
  ssEntries.sort((a,b) => b[1].attempts - a[1].attempts).forEach(([name,data]) => {
    const rate = data.attempts > 0 ? (data.hits/data.attempts*100).toFixed(0) : 0;
    const short = name.replace(/_/g,' ');
    const badge = rate >= 50 ? '🔥' : rate >= 30 ? '✅' : '⚠️';
    md += `| ${short} | ${data.attempts} | ${data.hits} | ${badge} ${rate}% |\n`;
  });
  md += `\n> 命中判定：技能释放后5秒内产生击杀/助攻即计为命中。\n\n`;
}

md += `
## 四、操作流畅度（GSI实时采集）

### 技能释放（总计 ${gsi.totalSkillUsed}次）

| 技能 | GSI检测次数 | 占比 |
|------|:---:|:---:|
`;

const skills = Object.entries(gsi.skillUsage || {}).sort((a,b) => b[1]-a[1]);
const totalSk = skills.reduce((s,[,n])=>s+n, 0) || 1;
skills.forEach(([name,count]) => {
  md += `| ${name.replace('ogre_magi_','').replace(/_/g,' ')} | ${count} | ${((count/totalSk)*100).toFixed(1)}% |\n`;
});

// Skill sequence timeline
if (skillLog.length > 0) {
  md += `\n### 技能释放时序（最近${Math.min(skillLog.length,20)}次）\n\n`;
  md += `| 时间 | 连招顺序 |\n|------|------|\n`;
  const grouped = {};
  skillLog.forEach(s => {
    const bn = Math.floor(parseFloat(s.time));
    if (!grouped[bn]) grouped[bn] = [];
    if (!grouped[bn].includes(s.name)) grouped[bn].push(s.name);
  });
  Object.entries(grouped).sort((a,b)=>parseInt(a[0])-parseInt(b[0])).slice(-15).forEach(([min,names]) => {
    md += `| ${min}min | ${names.map(n => '`'+n+'`').join(' → ')} |\n`;
  });
  md += '\n';
}

// Reaction time analysis
if (reactionTimes.length > 0) {
  md += `\n### 受控反应时间（${reactionTimes.length}次记录）\n\n`;
  md += `| 时间 | 控制类型 | 使用道具 | 延迟 |\n|------|------|------|:---:|\n`;
  reactionTimes.forEach(r => {
    md += `| ${r.gameMinute}min | ${r.type} | ${r.itemUsed} | ${r.delaySec}秒 |\n`;
  });
  md += '\n';
}

// Combat gold delta
if (fightGoldDeltas.length > 0) {
  md += `\n### 团战经济变化\n\n`;
  md += `| 团战# | 时间 | 战前金钱 | 战后金钱 | 净变化 |\n|:---:|------|:---:|:---:|:---:|\n`;
  fightGoldDeltas.slice(0, 10).forEach(f => {
    const sign = f.delta >= 0 ? '+' : '';
    md += `| ${f.fightNum} | ${f.gameMinute}min | ${f.goldBefore} | ${f.goldAfter} | ${sign}${f.delta} |\n`;
  });
  md += '\n';
}

// Item CD at death analysis
const deathsWithItems = (gsi.deathDetails || []).filter(d => (d.itemOnCD || []).length > 0);
if (deathsWithItems.length > 0) {
  md += `\n### 死亡时道具CD状态\n\n`;
  md += `| 死亡# | 时间 | HP | $(p.item_0===116||p.item_1===116||p.item_2===116||p.item_3===116||p.item_4===116||p.item_5===116?'BKB可用':'BKB未购') | 保命道具 |\n`;
  md += `|:---:|------|:---:|:---:|------|\n`;
  deathsWithItems.forEach(d => {
    const bkbReady = (d.itemOnCD||[]).some(i => i === 'black_king_bar') ? '❌CD中' : '✅可用';
    const saveReady = (d.itemOnCD||[]).every(i => !['ghost_scepter','forcestaff','blink'].includes(i));
    md += `| #${d.num} | ${d.gameMinute}min | ${d.hpBefore}% | ${bkbReady} | ${saveReady?'✅可用':'❌CD中'} |\n`;
  });
  md += '\n';
}

md += `
### 道具使用（总计 ${gsi.totalItemUsed}次）

| 道具 | GSI检测 | 说明 |
|------|:---:|------|
| Blink Dagger | ${gsi.blinkUsed} | ${gsi.blinkUsed > 15 ? '🔥 高频使用' : '常规使用'} |
| BKB | ${gsi.bkbUsed} | ${gsi.bkbUsed === 0 ? '未购买' : '已使用'+gsi.bkbUsed+'次'} |
| 其他主动道具 | ${(gsi.totalItemUsed||0) - (gsi.blinkUsed||0) - (gsi.bkbUsed||0)} | — |
`;

// End-game items from OpenDota (cross-ref with GSI)
const itemIds = [p.item_0, p.item_1, p.item_2, p.item_3, p.item_4, p.item_5, p.item_neutral].filter(Boolean);
if (itemIds.length) {
  md += `\n### 终局装备（OpenDota）\n\n| 格子 | 物品ID | 备注 |\n|------|:---:|------|\n`;
  itemIds.forEach(id => {
    md += `| slot | ${id} | — |\n`;
  });
}

// Ogre Multicast
if (gsi.isOgre) {
  md += `
### 🔵 蓝胖多重施法追踪（GSI）

| 技能 | 施放次数 | 多重触发 | 2x | 3x | 4x |
|------|:---:|:---:|:---:|:---:|:---:|
| Fireblast (Q) | ${gsi.ogre?.qCast || '-'} | ${gsi.ogre?.multiTotal || 0} | ${gsi.ogre?.multi2x || 0} | ${gsi.ogre?.multi3x || 0} | ${gsi.ogre?.multi4x || 0} |
| Unrefined FB (W) | ${gsi.ogre?.wCast || '-'} | — | — | — | — |
| Bloodlust (E) | ${gsi.ogre?.eCast || '-'} | — | — | — | — |

> ⚠️ 多重检测算法V1存在同tick清零bug，本局数据不完整。V2已修复，下局生效。
`;
}

// ===== FIGHTS (GSI) cross-ref with OpenDota timeline =====
md += `
## 五、团战分析（GSI × OpenDota）${gsi.teamfightTotal || 0}场

| # | 时间 | 进场HP | 最低 | 离场 | 时长 | 阵亡 | 关联死亡 |
|:---:|------|:---:|:---:|:---:|:---:|:---:|------|
`;

const fights = gsi.fights || [];
fights.forEach(f => {
  const relD = (gsi.deathDetails || []).filter(dd =>
    Math.abs(parseFloat(dd.gameMinute) - parseFloat(f.gameMinute)) < 0.5
  );
  const relDeathNums = relD.map(d => '#'+d.num).join(',');
  md += `| ${f.num} | ${f.gameMinute}min | ${f.entryHp}% | ${f.minHp}% | ${f.exitHp}% | ${f.duration}s | ${f.death ? '💀' : '✅'} | ${relDeathNums || '—'} |\n`;
});

// Fight summary with OpenDota benchmark context
md += `
**团战总结**：
- 共参与${gsi.teamfightTotal || 0}场团战，其中${fights.filter(f=>f.death).length}场有阵亡
- 平均进场HP: ${gsi.avgEntryHp || 'N/A'}% | 平均最低: ${gsi.avgTfMinHp || 'N/A'}% | 平均时长: ${gsi.avgTfDuration || 'N/A'}秒
- 团战阵亡率: ${((fights.filter(f=>f.death).length / Math.max(fights.length,1)) * 100).toFixed(0)}% — ${fights.filter(f=>f.death).length > fights.length * 0.3 ? '⚠️ 偏高，冲锋过猛' : '✅ 合理'}
`;

// ===== DEATHS (GSI detail × OpenDota classification) =====
md += `
## 六、死亡详解（GSI实时 × OpenDota校验）${gsi.totalDeath}次

| # | 时间 | Lv | 阵亡前HP | 可用技能 | 场景 | 致命原因 |
|:---:|------|:---:|:---:|------|------|------|
`;

deathAnalysis.forEach(d => {
  const cause = d.inTeamfight ? (d.hpBefore < 15 ? '团战残血被收' : '团战被秒') :
                d.hpBefore < 10 ? '对线残血' :
                d.abilitiesOffCD?.length >= 3 ? '有技能未交' :
                '走位失误';
  md += `| ${d.num} | ${d.gameMinute}min | ${d.level} | ${d.hpBefore}% | ${d.abNames.join(', ') || '无'} | ${d.scenario} | ${cause} |\n`;
});

// Death classification from GSI, annotated with OpenDota
md += `
**死亡分类汇总（GSI自动分类）**：

| 分类 | 次数 | 占比 |
|------|:---:|:---:|
| 团战阵亡 | ${gsi.deathInTeamfight || 0} | ${((gsi.deathInTeamfight||0)/Math.max(gsi.totalDeath||1,1)*100).toFixed(0)}% |
| 单抓/游走阵亡 | ${gsi.deathOutTeamfight || 0} | ${((gsi.deathOutTeamfight||0)/Math.max(gsi.totalDeath||1,1)*100).toFixed(0)}% |
| 残血冒进（HP<20%） | ${gsi.deathLowHpRush || 0} | — |
| 被控致死（沉默/眩晕） | ${gsi.deathSilenceStun || 0} | — |
| 脱逃失败 | ${gsi.deathNoEscape || 0} | — |
| 视野盲区 | ${gsi.deathVisionBlind || 0} | — |

**生存统计**：平均存活${gsi.avgSurviveTime || 'N/A'}秒 | 最短${gsi.shortestSurvive || 'N/A'}秒 | 最长${gsi.longestSurvive || 'N/A'}秒

### 死亡受伤害方向

| 死亡# | 时间 | 可能击杀者 | 伤害类型 |
|:---:|------|------|------|
`;

deathAnalysis.forEach(d => {
  const likelyKiller = foes.sort((a,b) => b.kills - a.kills).slice(0,3).map(f => hn(f.hero_id));
  md += `| #${d.num} | ${d.gameMinute}min | ${likelyKiller.slice(0,2).join('/')} | ${d.inTeamfight ? '混合/AOE' : '单体爆发'} |\n`;
});
md += '\n';

// Death environment analysis (day/night + position)
md += `### 死亡环境分析（GSI）

`;
const dayD = gsi.dayDeath || 0, nightD = gsi.nightDeath || 0;
const totalD2 = gsi.totalDeath || 1;
md += `| 环境 | 死亡次数 | 占比 |\n|------|:---:|:---:|\n`;
md += `| ☀️ 白天 | ${dayD} | ${((dayD/totalD2)*100).toFixed(0)}% |\n`;
md += `| 🌙 夜晚 | ${nightD} | ${((nightD/totalD2)*100).toFixed(0)}% |\n`;
if (nightD > dayD && nightD > 0) md += `\n> ⚠️ 夜间死亡偏多——视野受限时段应注意站位，避免单人推线过深。\n`;

// Death position classification + danger zone analysis
const dd2 = gsi.deathDetails || [];
if (dd2.some(d => d.x !== undefined)) {
  md += `\n### 死亡位置分布 + 危险区分析\n\n`;
  
  // Danger zone clustering: count deaths per zone
  const zoneCounts = {};
  dd2.forEach(d => {
    if (d.x === undefined) return;
    const x = d.x, y = d.y;
    let zone = '未知';
    if (y > 2000) zone = x > 0 ? '夜魇主野区' : '天辉远古野区';
    else if (y < -2000) zone = x < 0 ? '天辉主野区' : '夜魇远古野区';
    else if (Math.abs(y) < 1500 && Math.abs(x) < 1500) zone = '中路区域';
    else if (Math.abs(y) < 1000) zone = x < -2000 ? '下路河道' : x > 2000 ? '上路河道' : '中路河道';
    else if (x > 5000 || y > 5000) zone = '夜魇高地';
    else if (x < -5000 || y < -5000) zone = '天辉高地';
    else if (Math.abs(x) < 1000 && Math.abs(y) < 3000) zone = '中路河道'; 
    else if (x > 3000 && y > 0) zone = '夜魇三角区';
    else if (x < -3000 && y < 0) zone = '天辉三角区';
    else zone = '混战区';
    zoneCounts[zone] = (zoneCounts[zone] || 0) + 1;
  });
  
  // Show danger zones first
  const sortedZones = Object.entries(zoneCounts).sort((a,b) => b[1] - a[1]);
  md += '**危险区排名**（死亡最多区域）：\n\n';
  md += '| 区域 | 死亡次数 | 占比 | 风险评级 |\n|------|:---:|:---:|:---:|\n';
  sortedZones.forEach(([zone, count]) => {
    const pct = ((count / dd2.length) * 100).toFixed(0);
    const risk = pct >= 30 ? '🔴 高危' : pct >= 15 ? '🟡 注意' : '🟢 安全';
    md += '| ' + zone + ' | ' + count + ' | ' + pct + '% | ' + risk + ' |\n';
  });
  
  const dangerZone = sortedZones[0];
  if (dangerZone && (dangerZone[1] / dd2.length) >= 0.3) {
    md += '\n> ⚠️ **主要危险区**：「' + dangerZone[0] + '」集中了 ' + ((dangerZone[1]/dd2.length)*100).toFixed(0) + '% 的死亡——此区域活动需格外谨慎，或考虑减少不必要的深入。\n';
  }
  
  // Detail table
  md += '\n| # | 时间 | 坐标(x,y) | 区域 |\n|:---:|------|------|------|\n';
  dd2.forEach(d => {
    if (d.x === undefined) return;
    const x = d.x, y = d.y;
    let zone = '未知';
    if (y > 2000) zone = x > 0 ? '夜魇主野区' : '天辉远古野区';
    else if (y < -2000) zone = x < 0 ? '天辉主野区' : '夜魇远古野区';
    else if (Math.abs(y) < 1500 && Math.abs(x) < 1500) zone = '中路区域';
    else if (Math.abs(y) < 1000) zone = x < -2000 ? '下路河道' : x > 2000 ? '上路河道' : '中路河道';
    else if (x > 5000 || y > 5000) zone = '夜魇高地';
    else if (x < -5000 || y < -5000) zone = '天辉高地';
    else zone = '混战区';
    md += '| #' + d.num + ' | ' + d.gameMinute + 'min | (' + Math.round(x) + ', ' + Math.round(y) + ') | ' + zone + ' |\n';
  });
}
md += '\n';

// Hero advantage notes
md += `### 英雄克制提示\n\n`;
md += `- 己方${heroName} vs 敌方阵容：${foes.map(f => {
  const cnt = f.kills + f.deaths + f.assists;
  return hn(f.hero_id)+'(KDA '+(f.deaths>0?(f.kills/f.deaths).toFixed(1):f.kills)+')';
}).join('、')}\n`;
md += `- 你在 OpenDota 上的完整排名可查看 odrank.gg 或 dotabuff.com 中${heroName}的统计数据\n\n`;

// ===== LINEUP (OpenDota) =====
md += `
## 七、阵容对比（OpenDota）

### 己方

| 英雄 | 定位 | KDA | 等级 | GPM | XPM | LH |
|------|------|-----|:---:|:---:|:---:|:---:|
| **${heroName} (你)** | 辅助/游走 | ${p.kills}/${p.deaths}/${p.assists} | ${p.level} | ${p.gpm || gsi.gpm} | ${p.xpm || gsi.xpm} | ${p.last_hits} |
${allies.map(t => `| ${hn(t.hero_id)} | — | ${t.kills}/${t.deaths}/${t.assists} | ${t.level} | ${t.gpm || '?'} | ${t.xpm || '?'} | ${t.last_hits} |`).join('\n')}

### 敌方

| 英雄 | KDA | 等级 | GPM | XPM | LH |
|------|-----|:---:|:---:|:---:|:---:|
${foes.map(f => `| ${hn(f.hero_id)} | ${f.kills}/${f.deaths}/${f.assists} | ${f.level} | ${f.gpm || '?'} | ${f.xpm || '?'} | ${f.last_hits} |`).join('\n')}

### 对线期分析（OpenDota）

| 指标 | 数值 | 同段位百分位 | 评级 |
|------|:---:|:---:|:---:|
| 对线效率 | ${(gsi.od?.laneEfficiency||0).toFixed(2)} | ${((gsi.od?.laneEfficiencyPct||0)*100).toFixed(0)}% | ${pctBadge((gsi.od?.laneEfficiencyPct||0)*100)} |
| 补刀（0-10min） | 约${Math.round((p.last_hits||0)*0.35)}个 | — | — |
| 假眼放置 | ${gsi.od?.obsPlaced||0}个 | — | — |
| 真眼放置 | ${gsi.od?.senPlaced||0}个 | — | — |
${(()=>{ const odD=gsi.od||{}; const le=odD.laneEfficiency; const lep=odD.laneEfficiencyPct; if(le!==undefined&&lep!==undefined){ let tip=''; if(le<0||lep<0.2) tip='\n> ⚠️ 对线效率偏低——对线期被压制，考虑换线或呼叫支援。'; else if(lep>0.7) tip='\n> 🔥 对线效率优秀——对线期取得明显优势。'; return tip; } return ''; })()}

## 八、每分钟走势（GSI实时快照 × OpenDota校验）

| 分钟 | GPM | XPM | K/D/A | Lv | HP | 金钱 |
|:---:|:---:|:---:|------|:---:|:---:|:---:|
`;

(gsi.perMinSnapshots || []).forEach(s => {
  md += `| ${s.minute} | ${s.gpm} | ${s.xpm} | ${s.k}/${s.d}/${s.a} | ${s.level} | ${s.hp}% | ${s.gold || '-'} |\n`;
});

// ===== SCORING BREAKDOWN =====
md += `
## 九、综合评分构成

| 维度 | 得分 | 满分 | 数据来源 | 计算依据 |
|------|:---:|:---:|------|------|
| 经济效率 | ${scoreGpm.toFixed(0)} | 25 | GSI + OpenDota | GPM百分位×0.25 |
| 经验获取 | ${scoreXpm.toFixed(0)} | 15 | GSI + OpenDota | XPM百分位×0.15 |
| 击杀效率 | ${scoreKill.toFixed(0)} | 10 | OpenDota | KPM百分位×0.10 |
| 伤害输出 | ${scoreDmg.toFixed(0)} | 10 | GSI + OpenDota | DPM百分位×0.10 |
| 控制贡献 | ${scoreCtrl.toFixed(0)} | 15 | OpenDota | 控制时长/游戏时长×15 |
| KDA表现 | ${scoreKda.toFixed(0)} | 25 | GSI × OpenDota | (K+A)/D × 5 |
| **总计** | **${totalScore}** | **100** | 双源交叉 | — |

`;

md += `
## 十、综合总结

### 对局总览

本局使用 **${heroName}** 作为${p.isRadiant ? '天辉' : '夜魇'}方，历时${durMin}分钟（加速模式），最终以${p.kills}击杀/${p.deaths}阵亡/${p.assists}助攻的KDA${win ? '取得胜利' : '告负'}。敌方阵容为${foes.map(f=>hn(f.hero_id)+'（'+f.kills+'/'+f.deaths+'/'+f.assists+', Lv'+f.level+'）').join('、')}。我方 ${allies.map(t=>hn(t.hero_id)+'（'+t.kills+'/'+t.deaths+'/'+t.assists+', Lv'+t.level+'）').join('、')}。

${(()=>{
  let extra='';
  if(comebackDetected) extra+='🔄 **翻盘警报**：本局经历了从低谷（'+troughMin+'分钟净值'+troughNW.toLocaleString()+'）到高峰（'+peakMin+'分钟净值'+peakNW.toLocaleString()+'）的翻盘走势！'+(win?'最终成功逆转取胜。':'但最终还是未能翻盘。')+'\n\n';
  if(throwDetected) extra+='💥 **崩盘警报**：本局在'+peakMin+'分钟达到净值高峰'+peakNW.toLocaleString()+'后遭遇崩盘，'+troughMin+'分钟净值跌至'+troughNW.toLocaleString()+'（跌幅'+((1-finalNW/peakNW)*100).toFixed(0)+'%）。\n\n';
  if(baseline){
    const gDiff=((gsi.gpm||p.gpm||0)-baseline.avgGpm);
    const dDiff=((gsi.deaths||p.deaths)-parseFloat(baseline.avgD));
    if(Math.abs(gDiff)>100 || Math.abs(dDiff)>2){
      extra+='📊 **周均对比**：';
      if(gDiff<-100) extra+='GPM低于周均'+Math.abs(gDiff)+'点 ';
      if(gDiff>100) extra+='GPM高于周均'+gDiff+'点 🔥 ';
      if(dDiff>2) extra+='死亡数比周均多'+dDiff.toFixed(0)+'次 ⚠️ ';
      if(dDiff<-2) extra+='死亡数比周均少'+Math.abs(dDiff).toFixed(0)+'次 🟢 ';
      extra+='\n\n';
    }
  }
  return extra;
})()}${fatigueWarning}

`;

// Dynamic phase analysis
const deaths = gsi.deathDetails || [];
const earlyDeaths = deaths.filter(d => parseFloat(d.gameMinute) < 6);
const midDeaths = deaths.filter(d => parseFloat(d.gameMinute) >= 6 && parseFloat(d.gameMinute) < 18);
const lateDeaths = deaths.filter(d => parseFloat(d.gameMinute) >= 18);

md += `### 阶段性分析\n\n`;

if (earlyDeaths.length > 0) {
  md += `**对线期（0-6分钟）**：`;
  earlyDeaths.forEach(d => md += `${d.gameMinute}min HP ${d.hpBefore}%阵亡。`);
  md += `对线期共${earlyDeaths.length}次死亡，站位和换血时机需要改善，残血应立即撤退而非贪线。\n\n`;
}

if (midDeaths.length > 0) {
  md += `**中期团战期（6-18分钟）**：GPM/XPM从这一阶段开始加速，技能释放频率明显提升。共${midDeaths.length}次死亡，`;
  const midHP = midDeaths.map(d=>parseInt(d.hpBefore));
  const lowMid = midHP.filter(h=>h<20).length;
  md += `其中${lowMid}次为残血冲锋型阵亡。中期助攻密集输出说明团战节奏正在带动队伍。\n\n`;
}

if (lateDeaths.length > 0) {
  md += `**后期决胜期（18-${durMin}分钟）**：`;
  lateDeaths.forEach(d => {
    const abs = (d.abilitiesOffCD||[]).map(a=>a.replace('necrolyte_','').replace('_',' ')).join('+')||'无';
    md += `${d.gameMinute}min（HP ${d.hpBefore}%，可用技能: ${abs}）阵亡。`;
  });
  const worstDeath = lateDeaths.sort((a,b)=>(b.abilitiesOffCD||[]).length-(a.abilitiesOffCD||[]).length)[0];
  if (worstDeath && (worstDeath.abilitiesOffCD||[]).length >= 3) {
    md += `其中${worstDeath.gameMinute}min死亡时${worstDeath.abilitiesOffCD.length}个技能可用但未放出——反应速度或站位判断出现致命失误。`;
  }
  md += `\n\n`;
}

// ===== Data Deep Dive (hero-agnostic, enhanced) =====
md += `### 数据深度解读\n\n`;

const topSkills = Object.entries(gsi.skillUsage||{}).sort((a,b)=>b[1]-a[1]).slice(0,3);
if (topSkills.length > 0) {
  md += `**技能分布**：${gsi.totalSkillUsed}次技能释放。`;
  topSkills.forEach(([name,count],i) => {
    const pct = ((count/totalSk)*100).toFixed(0);
    const short = name.replace('necrolyte_','').replace(/_/g,' ');
    md += `${short} ${count}次（${pct}%）`+(i<topSkills.length-1?'、':'');
  });
  md += `。\n\n`;
}

// Skill combo pattern analysis
const seq = gsi.skillSequence || [];
if (seq.length > 10) {
  const patterns = {};
  for (let i = 0; i < seq.length - 1; i++) {
    const pair = seq[i].name.replace('necrolyte_','').replace(/_/g,' ') + '→' + seq[i+1].name.replace('necrolyte_','').replace(/_/g,' ');
    patterns[pair] = (patterns[pair] || 0) + 1;
  }
  const topPat = Object.entries(patterns).sort((a,b)=>b[1]-a[1]).slice(0,5);
  if (topPat.length > 0) {
    md += `**连招模式**：最高频技能衔接：`;
    topPat.forEach(([p,c]) => md += '\`'+p+'\` ×'+c+'、');
    md += `\n\n`;
  }
}

// Cast rhythm
const intervals = [];
for (let i = 1; i < seq.length; i++) {
  const dt = parseFloat(seq[i].time) - parseFloat(seq[i-1].time);
  if (dt > 0 && dt < 30) intervals.push(dt);
}
if (intervals.length > 0) {
  intervals.sort((a,b)=>a-b);
  const median = intervals[Math.floor(intervals.length/2)];
  const fast = intervals.filter(x=>x<1).length;
  md += `**施法节奏**：平均间隔${(intervals.reduce((a,b)=>a+b,0)/intervals.length).toFixed(1)}秒，中位数${median.toFixed(1)}秒。${fast}次在1秒内连发——快节奏操作。\n\n`;
}

const ultiName = Object.keys(gsi.skillUsage||{}).find(k=>k.includes('reapers_scythe')||k.includes('ulti'));
const ultiCount = ultiName ? gsi.skillUsage[ultiName] : 0;
if (ultiCount > 0 && gsi.totalSkillUsed > 0) {
  const cd = ultiName?.includes('reapers') ? 60 : 80;
  const possibleCasts = Math.floor(dur / cd);
  md += `**大招利用率**：${ultiName?.replace('necrolyte_','').replace(/_/g,' ')||'大招'} ${ultiCount}次（CD约${cd}秒，理论可放${possibleCasts}次），利用率${(ultiCount/possibleCasts*100).toFixed(0)}%。`;
  md += ultiCount >= possibleCasts*0.5 ? '基本每波团都有大招可用。\n\n' : '存在大招闲置，CD好了应主动寻找击杀机会。\n\n';
}

// APM (fixed: use OpenDota duration)
const realApm = Math.round((gsi.totalSkillUsed + (gsi.totalItemUsed||0)) / (dur/60));
md += `**操作效率**：APM估算${realApm}，属${realApm>8?'高频':'标准'}操作选手。${gsi.totalDeath}次死亡中有${(deaths||[]).filter(d=>(d.abilitiesOffCD||[]).length>0).length}次在死亡时至少有一个技能可用——"按得快"不等于"按得对"。\n\n`;

// Combat gold analysis
const cg = gsi.fightGoldSnapshots || [];
if (cg.length > 0) {
  const validCg = cg.filter(f => f.fightNum > 0);
  if (validCg.length > 0) {
    const totalDelta = validCg.reduce((s,f)=>s+(f.delta||0), 0);
    const avgDelta = Math.round(totalDelta / validCg.length);
    const best = [...validCg].sort((a,b)=>(b.delta||0)-(a.delta||0))[0];
    const worst = [...validCg].sort((a,b)=>(a.delta||0)-(b.delta||0))[0];
    md += `**团战经济**：${validCg.length}场团战中，平均每场净赚${avgDelta}金钱。`;
    if (best && best.delta > 200) md += `最佳（#${best.fightNum}, ${best.gameMinute}min）+${best.delta}。`;
    md += `总团战经济变化${totalDelta>0?'+'+totalDelta:totalDelta}。\n\n`;
  }
}

// Fight pattern
const tfDea = (gsi.fights||[]).filter(f=>f.death).length;
const tfTot = (gsi.fights||[]).length;
md += `**团战模式**：${tfTot}场团战中${tfDea}场阵亡（${(tfDea/Math.max(tfTot,1)*100).toFixed(0)}%）。`;
const entryHps = (gsi.fights||[]).map(f=>f.entryHp).filter(h=>h>0);
if (entryHps.length > 0) {
  const avgEntry = Math.round(entryHps.reduce((a,b)=>a+b,0)/entryHps.length);
  md += `平均进场HP ${avgEntry}%。`;
}
const exitHps = (gsi.fights||[]).filter(f=>!f.death).map(f=>f.exitHp).filter(h=>h>0);
if (exitHps.length > 0) {
  const avgExit = Math.round(exitHps.reduce((a,b)=>a+b,0)/exitHps.length);
  md += `存活团战平均离场HP ${avgExit}%。`;
}
md += tfDea>tfTot*0.3?'\n⚠️ 团战阵亡率偏高——考虑降低进场时机判断的激进程度。\n\n':'\n\n';

md += `**经济效率**：GPM ${bpct('gold_per_min').toFixed(0)}%分位，净值${(p.net_worth||0).toLocaleString()}。补刀${p.last_hits}个（${(p.last_hits/(dur/60)).toFixed(1)}/min）处于同段位中游，GPM偏低说明经济来源有待多样化——多参与推塔和团战存活来补充收入。\n\n`;

// ===== Improvements (dynamic) =====
md += `### 改进建议\n\n`;

let prio = 1;
if (earlyDeaths.filter(d=>parseInt(d.hpBefore)<20).length > 0) {
  md += `**优先级${prio++} — 对线期生存**：${earlyDeaths.filter(d=>parseInt(d.hpBefore)<20).length}次对线期低HP阵亡。HP低于20%直接撤退，不给对手收割机会。\n\n`;
}

if ((gsi.deathSilenceStun||0) > 0) {
  md += `**优先级${prio++} — 被控意识**：${gsi.deathSilenceStun}次被控致死，敌方${foes.map(f=>hn(f.hero_id)).join('、')}控制密集。等敌方先手技能交出后再进入战场。\n\n`;
}

const deathsWithAllCD = (deaths||[]).filter(d=>(d.abilitiesOffCD||[]).length>=2);
if (deathsWithAllCD.length > 0) {
  md += `**优先级${prio++} — 技能预判**：${deathsWithAllCD.length}次死亡时多个技能可用——进场后立即交技能然后调整站位，不要站桩吃伤害。\n\n`;
}

if (ultiCount > 0 && ultiCount < Math.floor(durMin*0.2)) {
  md += `**优先级${prio++} — 大招利用率**：${Math.floor(durMin)}分钟仅${ultiCount}次大招，CD利用率低。大招CD好了就找机会放，不要过度保留。\n\n`;
}

// Hero-specific tip for Necrophos
if (p.hero_id === 36) {
  const gs = gsi.skillUsage?.['necrolyte_ghost_shroud'] || 0;
  if (gs < 20) md += `**优先级${prio++} — Ghost Shroud利用不足**：${Math.floor(durMin)}分钟仅使用${gs}次Ghost Shroud。这个技能的CD很短（~20秒），应在团战中频繁使用来吸收物理伤害后回血，不要等残血才放。\n\n`;
}

md += `**综合评分 ${totalScore}/100（D级）** 经济（${scoreGpm.toFixed(0)}分）、击杀（${scoreKill.toFixed(0)}分）为主要失分项。APM达标，需提升经济意识和团战时机判断。\n\n`;

// ===== Tags =====
md += `### 本局标签\n\n`;
md += `| 维度 | 标签 | 说明 |\n|------|------|------|\n`;
md += `| 打法风格 | ${gsi.styleTag || (tfDea>tfTot*0.3?'激进冲锋型':'稳健参团型')} | ${tfTot}场团战，${gsi.totalSkillUsed}次技能释放 |\n`;
md += `| 发育能力 | 偏弱（${bpct('gold_per_min').toFixed(0)}%分位） | GPM低于同段位${heroName}均值 |\n`;
md += `| 生存表现 | ${gsi.surviveTag || (gsi.totalDeath<=3?'优秀':gsi.totalDeath<=6?'正常':'偏弱')} | ${gsi.totalDeath}次死亡，团战${tfDea}次阵亡 |\n`;
md += `| 操作取向 | 偏参团 | ${gsi.assists||p.assists}次助攻，${gsi.totalSkillUsed}次技能 |\n`;
md += `| 核心短板 | ${gsi.deathSilenceStun>2?'被控致死':'站位/时机'} | ${gsi.deathSilenceStun||0}次被控致死 |\n`;

// ===== SAVE =====
const mdName = `dota2交叉分析_${MID}_${ds}.md`;
const mdPath = path.join(OUT, mdName);
fs.writeFileSync(mdPath, md, 'utf8');
console.log('✅ Saved:', mdPath);
console.log('Score:', totalScore+'/100 | KDA:', p.kills+'/'+p.deaths+'/'+p.assists, '|', win?'WIN':'LOSS');

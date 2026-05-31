/**
 * DOTA2 实时查询脚本
 * 用法: node dota2_live_query.js [report|state|history]
 * 
 * 当你在玩 Dota 2 时，这个脚本可以读取 GSI 服务器中的实时数据并输出分析。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const HOST = 'localhost';
const PORT = 39122;

function fetchJSON(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://${HOST}:${PORT}${urlPath}`, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { resolve(data); }
      });
    }).on('error', reject);
  });
}

function fetchText(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://${HOST}:${PORT}${urlPath}`, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

async function main() {
  const mode = process.argv[2] || 'report';

  if (mode === 'report') {
    const text = await fetchText('/report');
    console.log(text);
  } else if (mode === 'state') {
    const state = await fetchJSON('/state');
    console.log(JSON.stringify(state, null, 2));
  } else if (mode === 'history') {
    const history = await fetchJSON('/history');
    console.log(JSON.stringify(history.slice(-10), null, 2)); // last 10 entries
  } else if (mode === 'watch') {
    // Continuous monitoring - refresh every 3 seconds
    console.log('🔍 实时监控中... (Ctrl+C 退出)\n');
    setInterval(async () => {
      try {
        const text = await fetchText('/report');
        console.clear();
        console.log(text);
      } catch (e) {
        console.log('⏳ 等待数据...');
      }
    }, 3000);
  } else if (mode === 'summary') {
    const state = await fetchJSON('/state');
    if (!state.current || !state.current.player) {
      console.log('⏳ 暂无游戏数据');
      return;
    }
    const p = state.current.player;
    const d = state.current.derived;
    const h = state.current.hero;
    const items = state.current.items || {};
    const itemNames = Object.values(items).map(i => i.name).join(', ');

    console.log('══════════════════════');
    console.log(`🎮 ${p.hero} Lv${h.level}  ${h.alive ? '❤️' : '💀'}`);
    console.log(`⏱️  ${d.game_time_min}min  |  ${p.team_name}`);
    console.log(`⚔️  ${p.kills}/${p.deaths}/${p.assists}  (KDA: ${d.kda_ratio})`);
    console.log(`💰 GPM:${p.gpm}  XPM:${p.xpm}  NW:${p.net_worth}`);
    console.log(`🔪 LH:${p.last_hits} (${d.lh_per_min}/min)  连杀:${p.kill_streak}`);
    console.log(`💥 英雄伤害:${(p.hero_damage||0).toLocaleString()}  推塔:${(p.tower_damage||0).toLocaleString()}`);
    if (itemNames) console.log(`🎒 ${itemNames}`);
    console.log('══════════════════════');
  } else if (mode === 'fights') {
    const f = await fetchJSON('/fights');
    if (!f.fights || f.fights.length === 0) { console.log('暂无团战数据'); return; }
    console.log('=== 团战明细 (GSI v2.1) ===');
    f.fights.forEach((ff, i) => {
      console.log('#' + (i+1) + ' [' + ff.gameMinute + 'min] ' + ff.fight_seconds + 's | HP:' + ff.entry_hp_pct + '%->' + ff.exit_hp_pct + '% | 最低:' + ff.min_hp_pct + '%' + (ff.fight_death ? ' | 阵亡' : ''));
    });
    if (f.averages) {
      console.log('---');
      console.log('总团战:' + f.averages.total_fights + ' | 阵亡:' + f.averages.fight_deaths);
      console.log('进场HP:' + f.averages.avg_entry_hp_pct + '% | 离场:' + f.averages.avg_exit_hp_pct + '% | 最低:' + f.averages.avg_min_hp_pct + '% | 均长:' + f.averages.avg_fight_seconds + 's');
    }
  } else if (mode === 'combat') {
    const state = await fetchJSON('/state');
    if (!state.game) { console.log('暂无游戏数据'); return; }
    console.log('团战: ' + state.game.combatSessions + '次');
    console.log('阵亡: ' + state.game.deaths + ' (可避免: ' + state.game.avoidableDeaths + ')');
    console.log('BKB: ' + state.game.bkbUses + '次 | Blink: ' + (state.game.blinkUses || 0) + '次');
    console.log('技能种类: ' + state.game.skillsUsed);
  } else if (mode === 'eco') {
    const eco = await fetchJSON('/economy');
    if (!eco || eco.length === 0) { console.log('⏳ 暂无经济数据'); return; }
    console.log('分钟  GPM   XPM   K/D/A   LH    NW');
    eco.forEach(s => console.log(
      String(s.minute).padStart(3)+'  '+
      String(s.gpm||'?').padStart(4)+'  '+
      String(s.xpm||'?').padStart(4)+'  '+
      s.k+'/'+s.d+'/'+s.a+'   '+
      String(s.lh).padStart(3)+'   '+
      (s.nw||0).toLocaleString()
    ));
  } else if (mode === 'events') {
    const ev = await fetchJSON('/events');
    if (!ev || ev.length === 0) { console.log('⏳ 暂无事件'); return; }
    ev.slice(-30).forEach(e => {
      const t = (e.gameTime/60).toFixed(1);
      if (e.type === 'DEATH') console.log(`💀 [${t}min] 阵亡 ${e.data.avoidable?'⚠️可避免! '+e.data.missedItem:''}`);
      else if (e.type === 'KILL') console.log(`⚔️  [${t}min] 击杀 #${e.data.total}`);
      else if (e.type === 'SKILL_USED') console.log(`🎯 [${t}min] ${e.data.skill}`);
      else if (e.type === 'ULT_USED') console.log(`💥 [${t}min] 大招: ${e.data.skill}`);
      else if (e.type === 'BKB_USED') console.log(`🛡️  [${t}min] BKB 使用 #${e.data.useNumber}`);
      else if (e.type === 'ITEM_USED') console.log(`🎒 [${t}min] ${e.data.item}`);
      else if (e.type === 'ITEM_EQUIPPED') console.log(`🛒 [${t}min] 购买 ${e.data.item}`);
      else if (e.type === 'COMBAT_START') console.log(`⚔️  [${t}min] 进入战斗`);
      else if (e.type === 'COMBAT_END') console.log(`🏃 [${t}min] 脱离战斗 (最低HP:${e.data.minHp}%)`);
      else if (e.type === 'SKILL_NO_RESULT') console.log(`❌ [${t}min] ${e.data.skill} 空放`);
      else console.log(`[${t}min] ${e.type}: ${JSON.stringify(e.data).substring(0,80)}`);
    });
    console.log('...共 ' + ev.length + ' 条事件');
  } else {
    console.log('用法: node dota2_live_query.js [report|state|economy|events|fights|combat|watch|summary]');
    console.log('  report  - 完整实时报告');
    console.log('  fights  - 团战明细 (进场HP/离场HP/最低HP/阵亡)');
    console.log('  combat  - 团战/死亡/道具统计');
    console.log('  eco     - 每分钟经济曲线');
    console.log('  events  - 实时事件流');
    console.log('  watch   - 持续监控');
  }
}

main().catch(e => {
  if (e.code === 'ECONNREFUSED') {
    console.log('❌ GSI 服务器未启动！');
    console.log('   请先运行: E:\\Qclaw_Report\\DOTA2\\启动GSI服务.bat');
  } else {
    console.error('❌ 错误:', e.message);
  }
  process.exit(1);
});

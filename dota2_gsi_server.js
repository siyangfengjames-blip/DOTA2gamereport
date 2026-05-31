/**
 * QClaw DOTA2 GSI v3.5 — 赛后数据分析专用
 * 按规范：1s采样 | 内存存储 | 对局结束落地 | 自动拉OpenDota | 双模板输出
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

// ===== CRASH LOGGING =====
const LOG_DIR = path.join(__dirname, 'gsi_data');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
function crashLog(msg, err) {
  const ts = new Date().toISOString();
  const line = `[${ts}] ${msg}\n${err?.stack || err?.message || err || ''}\n---\n`;
  try { fs.appendFileSync(path.join(LOG_DIR, 'crash.log'), line, 'utf8'); } catch(e) {}
  console.error('💥 CRASH:', msg, err?.message || err);
}
process.on('uncaughtException', (err) => {
  crashLog('UNCAUGHT EXCEPTION', err);
  // Don't exit - try to survive
});
process.on('unhandledRejection', (reason) => {
  crashLog('UNHANDLED REJECTION', reason);
});

// Chart generation (lazy load)
let QuickChart = null;
try { QuickChart = require('quickchart-js'); } catch(e) { console.log('quickchart-js not available, charts disabled'); }

const PORT = 39122;
const DATA_DIR = path.join(__dirname, 'gsi_data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// ===== HERO MAP =====
let heroMap = {};
try {
  const hmPath = 'C:/Users/siyan/.qclaw/workspace/_dota2_heroMap.json';
  if (fs.existsSync(hmPath)) heroMap = JSON.parse(fs.readFileSync(hmPath, 'utf8'));
} catch (e) {}

function hName(id) { return heroMap[id] || `Hero_${id}`; }

// ===== GAME STATE (memory only during game) =====
let game = null;
let prevState = null;
let eventLog = [];
let startTime = 0;
const serverStartTime = Date.now();

function initGame(matchId) {
  game = {
    matchId,
    startTime: Date.now(),
    hero: null, heroId: null,
    // === 基础 ===
    kills: 0, deaths: 0, assists: 0, finalLevel: 0,
    laneRole: 'unknown', opponentHero: 'unknown',
    // === 技能 ===
    skillUsage: {}, totalSkillUsed: 0, ultiUsed: 0,
    emptySkill: 0, emptyUlti: 0,
    comboSuccess: 0, comboFail: 0,
    // === 道具 ===
    totalItemUsed: 0, bkbUsed: 0, blinkUsed: 0,
    blinkError: 0, deathNoBKB: 0,
    lastBlinkTime: 0,
    // === 经济 ===
    lastHits: 0, denies: 0, totalGold: 0, totalExp: 0,
    gpm: 0, xpm: 0,
    // === 团战 ===
    inCombat: false, combatStart: 0, combatEntryHp: 0,
    fights: [], currentFightHpHistory: [],
    combatSessions: 0,
    // === 死亡 ===
    totalDeaths: 0, deathDetails: [],
    surviveDurations: [], lastDeathTime: 0, lastRespawnTime: 0,
    deathInTeamfight: 0, deathOutTeamfight: 0,
    deathLowHpRush: 0, deathNoEscape: 0,
    deathSilenceStun: 0, deathVisionBlind: 0,
    // === 运营 ===
    positions: [], // [{time, x, y}]
    // === 反应时间 ===
    lastStunTime: 0, lastSilenceTime: 0,
    reactionTimes: [], // [{type:'stun'|'silence',start,end,delay,item}]
    currentStuns: 0, currentSilence: false,
    // === 团战经济 ===
    fightGoldSnapshots: [], // [{fightNum, goldBefore, goldAfter, delta}]
    // === 技能时序 ===
    skillSequence: [], // [{time, name, slot}]
    // === 技能命中率追踪 ===
    skillshotTracking: {}, // {skillName: {attempts, hits}}
    lastSkillshot: null, // {time, name}
    // === 地图目标追踪 ===
    towerEvents: [], // [{time, side, lane, tier, killer}]
    barracksEvents: [], // [{time, side, lane, type}]
    roshanEvents: [], // [{time, state, killerTeam}]
    lastTowerRadiant: 2047, lastTowerDire: 2047,
    lastBarracksRadiant: 63, lastBarracksDire: 63,
    lastRoshanState: 'alive',
    // === 视野 ===
    obsPlaced: 0, senPlaced: 0, wardEvents: [],
    // === 昼夜 ===
    isDaytime: true, nightDeath: 0, dayDeath: 0,
    // === 每分钟快照 ===
    perMinSnapshots: [],
    // === 蓝胖专属 ===
    ogreQCast: 0, ogreWCast: 0, ogreECast: 0,
    ogreMulti2x: 0, ogreMulti3x: 0, ogreMulti4x: 0,
    ogreMultiTotal: 0,
    ogrePendingWindow: null, // 多重施法检测窗口
  };
  eventLog = [];
  prevState = null;
  startTime = Date.now();
  console.log(`\n🎮 新比赛 ${matchId}\n`);
}

// ===== EVENT LOGGING =====
function logEv(type, data) {
  const e = { time: Date.now(), gameTime: game?.combatStart || 0, type, data };
  eventLog.push(e);
  if (eventLog.length > 10000) eventLog.shift();
  return e;
}

// ===== COMBAT DETECTION (simplified: HP-based, no enemy tracking from GSI) =====
function detectCombat(curr, prev) {
  if (!game || !curr.hero || !prev || !prev.hero) return;
  const h = curr.hero, ph = prev.hero;
  const gt = curr.map?.clock_time || 0;
  const hpDelta = Math.abs((h.healthPercent || 0) - (ph.healthPercent || 0));

  // Combat start: HP drop > 10% in 1 tick
  if (hpDelta > 10 && !game.inCombat) {
    game.inCombat = true;
    game.combatStart = gt;
    game.combatEntryHp = ph.healthPercent;
    game.currentFightHpHistory = [{ time: gt, hp: ph.healthPercent }];
    game.combatSessions++;
    // === GOLD SNAPSHOT at combat start ===
    game._combatGoldStart = curr.player?.gold || 0;
    game._combatNWStart = curr.player?.net_worth || 0;
    if (game.combatSessions === 1) console.log('🔧 首次团战检测 | hpDelta:', hpDelta.toFixed(1), '| entry:', game.combatEntryHp);
  }

  // Track HP during combat
  if (game.inCombat) {
    game.currentFightHpHistory.push({ time: gt, hp: h.healthPercent });
  }

  // Combat end: no HP drop for 5 seconds
  if (game.inCombat && gt - game.combatStart > 5) {
    const history = game.currentFightHpHistory;
    const recentDrops = history.filter(d => gt - d.time < 5 && d.hp < h.healthPercent);
    if (recentDrops.length === 0) {
      const hps = history.map(d => d.hp);
      const fight = {
        num: game.fights.length + 1,
        entryHp: game.combatEntryHp,
        exitHp: h.healthPercent,
        minHp: Math.min(...hps),
        avgHp: Math.round(hps.reduce((a, b) => a + b, 0) / hps.length),
        duration: gt - game.combatStart,
        death: !h.alive,
        gameMinute: (gt / 60).toFixed(1),
      };
      game.fights.push(fight);
      logEv('FIGHT_END', fight);

      // === COMBAT GOLD DELTA ===
      const goldAfter = curr.player?.gold || 0;
      const nwAfter = curr.player?.net_worth || 0;
      game.fightGoldSnapshots.push({
        fightNum: game.fights.length,
        goldBefore: game._combatGoldStart || 0,
        goldAfter,
        delta: goldAfter - (game._combatGoldStart || 0),
        nwDelta: nwAfter - (game._combatNWStart || 0),
        gameMinute: (gt/60).toFixed(1)
      });
      game.inCombat = false;
      game.currentFightHpHistory = [];
    }
  }
}

// ===== DETECT EVENTS =====
function detectEvents(curr) {
  if (!game) return;
  game._deCalls = (game._deCalls || 0) + 1;
  if (!prevState || !curr.player || !prevState.player || !curr.hero || !prevState.hero) return;

  const p = curr.player, pp = prevState.player;
  const h = curr.hero, ph = prevState.hero;
  const gt = curr.map?.clock_time || 0;

  // Update final level
  game.finalLevel = Math.max(game.finalLevel, h.level || 0);

  // === POSITION CAPTURE (every tick) ===
  if (curr.hero?.xpos !== undefined) {
    game.positions.push({
      time: gt,
      minute: (gt / 60).toFixed(1),
      x: curr.hero.xpos,
      y: curr.hero.ypos
    });
    if (game.positions.length > 5000) game.positions.splice(0, 2000);
  }

  // === MAP OBJECTIVE TRACKING (towers, barracks, roshan) ===
  if (curr.map && prevState.map) {
    // Towers
    const tr = curr.map.tower_state_radiant, pr = prevState.map.tower_state_radiant;
    const td = curr.map.tower_state_dire, pd = prevState.map.tower_state_dire;
    if (tr !== undefined && pr !== undefined && tr < pr) {
      const lost = pr ^ tr; // bits that changed
      for (let i = 0, mask = 1; i < 11; i++, mask <<= 1) {
        if (lost & mask) {
          const lane = i < 4 ? 'top' : i < 8 ? 'mid' : 'bot';
          const tier = (i % 4) + 1;
          game.towerEvents.push({ time: gt, minute: (gt/60).toFixed(1), side: 'Radiant', lane, tier });
          logEv('TOWER_LOST', { side: 'Radiant', lane, tier, time: gt });
        }
      }
    }
    if (td !== undefined && pd !== undefined && td < pd) {
      const lost = pd ^ td;
      for (let i = 0, mask = 1; i < 11; i++, mask <<= 1) {
        if (lost & mask) {
          const lane = i < 4 ? 'top' : i < 8 ? 'mid' : 'bot';
          const tier = (i % 4) + 1;
          game.towerEvents.push({ time: gt, minute: (gt/60).toFixed(1), side: 'Dire', lane, tier });
          logEv('TOWER_LOST', { side: 'Dire', lane, tier, time: gt });
        }
      }
    }
    game.lastTowerRadiant = tr; game.lastTowerDire = td;

    // Barracks
    const br = curr.map.barracks_state_radiant, prb = prevState.map.barracks_state_radiant;
    const bd = curr.map.barracks_state_dire, pbd = prevState.map.barracks_state_dire;
    if (br !== undefined && prb !== undefined && br < prb) {
      const lost = prb ^ br;
      for (let i = 0, mask = 1; i < 6; i++, mask <<= 1) {
        if (lost & mask) {
          const lane = i < 2 ? 'top' : i < 4 ? 'mid' : 'bot';
          const type = (i % 2) === 0 ? 'melee' : 'ranged';
          game.barracksEvents.push({ time: gt, minute: (gt/60).toFixed(1), side: 'Radiant', lane, type });
          logEv('BARRACKS_LOST', { side: 'Radiant', lane, type, time: gt });
        }
      }
    }
    if (bd !== undefined && pbd !== undefined && bd < pbd) {
      const lost = pbd ^ bd;
      for (let i = 0, mask = 1; i < 6; i++, mask <<= 1) {
        if (lost & mask) {
          const lane = i < 2 ? 'top' : i < 4 ? 'mid' : 'bot';
          const type = (i % 2) === 0 ? 'melee' : 'ranged';
          game.barracksEvents.push({ time: gt, minute: (gt/60).toFixed(1), side: 'Dire', lane, type });
          logEv('BARRACKS_LOST', { side: 'Dire', lane, type, time: gt });
        }
      }
    }
    game.lastBarracksRadiant = br; game.lastBarracksDire = bd;

    // Roshan
    const rs = curr.map.roshan_state, prs = prevState.map.roshan_state;
    if (rs && prs && rs !== prs) {
      game.roshanEvents.push({
        time: gt, minute: (gt/60).toFixed(1),
        from: prs, to: rs,
        respawnSec: curr.map.roshan_state_end_seconds || 0
      });
      logEv('ROSHAN', { from: prs, to: rs, time: gt });
    }
    game.lastRoshanState = rs || game.lastRoshanState;

    // Day/Night tracking
    if (curr.map.daytime !== undefined && prevState.map.daytime !== undefined) {
      game.isDaytime = curr.map.daytime;
    }
  }

  // === STUN / SILENCE TRACKING (for reaction time) ===
  const curStuns = (curr.hero?.stunned || 0) + (curr.hero?.hexed || 0);
  const wasStunned = (prevState.hero?.stunned || 0) + (prevState.hero?.hexed || 0);
  const curSilenced = !!(curr.hero?.silenced);
  const wasSilenced = !!(prevState.hero?.silenced);

  // Stun started
  if (curStuns > 0 && wasStunned === 0) {
    game.lastStunTime = gt;
    game.currentStuns = curStuns;
  }
  // Silence started
  if (curSilenced && !wasSilenced) {
    game.lastSilenceTime = gt;
    game.currentSilence = true;
  }

  // === KILL ===
  if (p.kills > pp.kills) {
    game.kills += (p.kills - pp.kills);
    logEv('KILL', { kills: p.kills, gameTime: gt });
    // Skillshot hit detection → kill within 5s of skillshot cast
    if (game.lastSkillshot && gt - game.lastSkillshot.time < 5) {
      const ss = game.skillshotTracking[game.lastSkillshot.name];
      if (ss) ss.hits = (ss.hits || 0) + 1;
    }
  }

  // === ASSIST ===
  if (p.assists > pp.assists) {
    game.assists += (p.assists - pp.assists);
    logEv('ASSIST', { assists: p.assists, gameTime: gt });
    if (game.lastSkillshot && gt - game.lastSkillshot.time < 5) {
      const ss = game.skillshotTracking[game.lastSkillshot.name];
      if (ss) ss.hits = (ss.hits || 0) + 1;
    }
  }

  // === DEATH ===
  if (ph.alive && !h.alive) {
    game.deaths++;
    game.totalDeaths++;
    // Day/Night death tracking
    if (game.isDaytime) { game.dayDeath++; } else { game.nightDeath++; }
    const deathTime = gt;
    const surviveSince = game.lastRespawnTime > 0 ? deathTime - game.lastRespawnTime : deathTime;
    game.surviveDurations.push(surviveSince);
    if (game.lastDeathTime > 0) game.lastRespawnTime = deathTime;

    const detail = {
      num: game.totalDeaths,
      gameTime: deathTime,
      gameMinute: (deathTime / 60).toFixed(1),
      level: h.level,
      hpBefore: ph.healthPercent,
      kdaBefore: `${pp.kills}/${pp.deaths}/${pp.assists}`,
      x: curr.hero?.xpos, y: curr.hero?.ypos,
      daytime: game.isDaytime,
      items: {},
      abilitiesOffCD: [],
      hasBKB: false, hasBlink: false, hasSaveItem: false,
      inCombat: game.inCombat,
    };

    // Items
    if (curr.items) {
      for (const [slot, item] of Object.entries(curr.items)) {
        if (item?.name && item.name !== 'empty') {
          const iname = item.name.replace('item_', '');
          detail.items[slot] = { name: iname, cd: item.cooldown || 0, canCast: item.can_cast !== false };
          if (item.can_cast !== false) {
            if (iname === 'black_king_bar') detail.hasBKB = true;
            if (iname === 'blink') detail.hasBlink = true;
            if (['glimmer_cape', 'force_staff', 'cyclone', 'wind_waker', 'ghost'].includes(iname)) detail.hasSaveItem = true;
          }
        }
      }
    }

    // Abilities off CD
    if (curr.abilities) {
      for (const [slot, ab] of Object.entries(curr.abilities)) {
        if (ab?.name && ab.can_cast !== false && !ab.passive && !ab.name.includes('plus_')) {
          detail.abilitiesOffCD.push(ab.name.replace('dota_ability_', ''));
        }
      }
    }

    // === DEATH CATEGORIZATION (spec §7) ===
    detail.inTeamfight = game.inCombat;
    if (game.inCombat) game.deathInTeamfight++;
    else game.deathOutTeamfight++;

    // Low HP rush: HP < 30% and was attacking (detected via previous skill/item usage within 5s)
    const recentActions = eventLog.filter(e => e.gameTime > deathTime - 5 && e.gameTime < deathTime);
    const wasActing = recentActions.some(e => ['SKILL_USED', 'ITEM_USED', 'ULT_USED'].includes(e.type));
    if (ph.healthPercent < 30 && wasActing) game.deathLowHpRush++;

    // No escape: had save item or blink available
    if (detail.hasSaveItem || detail.hasBlink) game.deathNoEscape++;

    // Had BKB available
    if (detail.hasBKB) game.deathNoBKB++;

    // Silence/Stun: check if abilities on CD > 2 (implying recently used/failed to cast)
    const coreAbilitiesOffCD = detail.abilitiesOffCD.filter(a => !a.includes('plus_'));
    if (coreAbilitiesOffCD.length <= 1 && detail.abilitiesOffCD.length <= 2) {
      // Most abilities were on CD when dying → likely chain-CCed
      game.deathSilenceStun++;
    }

    // Vision blind: died in combat with no wards (approximate)
    if (!game.inCombat && ph.healthPercent > 50 && detail.hasBlink === false) {
      game.deathVisionBlind++;
    }

    game.deathDetails.push(detail);
    logEv('DEATH', detail);
    game.lastDeathTime = deathTime;
  }

  // === SKILL USAGE ===
  if (curr.abilities && prevState.abilities) {
    let diag = '';
    for (const [slot, ab] of Object.entries(curr.abilities)) {
      const pab = prevState.abilities[slot];
      if (ab?.name && !ab.passive && pab && pab.cooldown === 0 && ab.cooldown > 0) {
        const name = ab.name.replace('dota_ability_', '');
        const isUlt = slot === '5';
        logEv(isUlt ? 'ULT_USED' : 'SKILL_USED', { skill: name, cd: ab.cooldown, gameTime: gt });
        game.totalSkillUsed++;
        if (isUlt) game.ultiUsed++;
        if (!game.skillUsage[name]) game.skillUsage[name] = 0;
        game.skillUsage[name]++;
        if (game.totalSkillUsed === 1) console.log('🔧 首次技能检测:', name, '| cd:', ab.cooldown, '| prev:', pab.cooldown);

        // === SKILL SEQUENCE (for combo analysis) ===
        game.skillSequence.push({ time: (gt/60).toFixed(1), name, slot });
        if (game.skillSequence.length > 200) game.skillSequence.splice(0, 50);

        // === SKILLSHOT TRACKING ===
        const skillshots = [
          'pudge_meat_hook', 'mirana_arrow', 'nevermore_shadowraze',
          'invoker_sun_strike', 'ancient_apparition_ice_blast',
          'earthshaker_fissure', 'lina_light_strike_array',
          'leshrac_split_earth', 'kunkka_torrent', 'jakiro_ice_path',
          'rattletrap_hookshot', 'tinker_heat_seeking_missile'
        ];
        if (skillshots.includes(name)) {
          if (!game.skillshotTracking[name]) game.skillshotTracking[name] = { attempts: 0, hits: 0 };
          game.skillshotTracking[name].attempts++;
          game.lastSkillshot = { time: gt, name };
        }

        // Empty skill detection: used but no kill/assist within 8s
        // (Will be checked retroactively)

        // === OGRE MAGI MULTICAST v2: consecutive cast tracking ===
        if (game.heroId === 84) {
          if (['ogre_magi_fireblast', 'ogre_magi_unrefined_fireblast'].includes(name)) {
            if (name === 'ogre_magi_fireblast') game.ogreQCast++;
            if (name === 'ogre_magi_unrefined_fireblast') game.ogreWCast++;
            // Track multicast: same skill cast within 1.5s
            if (!game._lastSkillCast) game._lastSkillCast = {};
            const lastT = game._lastSkillCast[name];
            if (lastT && gt - lastT < 1.5) {
              if (!game._mChain || game._mChain.skill !== name || gt - game._mChain.lastT > 0.5) {
                // New multicast chain
                if (game._mChain && game._mChain.count >= 2) {
                  logEv('MULTICAST', { skill: game._mChain.skill, multiplier: game._mChain.count, gameTime: gt });
                  game.ogreMultiTotal++;
                  if (game._mChain.count === 2) game.ogreMulti2x++;
                  else if (game._mChain.count === 3) game.ogreMulti3x++;
                  else game.ogreMulti4x++;
                }
                game._mChain = { skill: name, count: 2, lastT: gt };
              } else {
                game._mChain.count++;
                game._mChain.lastT = gt;
              }
            } else {
              // End previous chain if any
              if (game._mChain && game._mChain.count >= 2) {
                logEv('MULTICAST', { skill: game._mChain.skill, multiplier: game._mChain.count, gameTime: gt });
                game.ogreMultiTotal++;
                if (game._mChain.count === 2) game.ogreMulti2x++;
                else if (game._mChain.count === 3) game.ogreMulti3x++;
                else game.ogreMulti4x++;
              }
              game._mChain = null;
            }
            game._lastSkillCast[name] = gt;
          }
          if (name === 'ogre_magi_bloodlust') game.ogreECast++;
        }
      }
    }
  }

  // === ITEM USAGE ===
  if (curr.items && prevState.items) {
    for (const [slot, item] of Object.entries(curr.items)) {
      const pitem = prevState.items[slot];
      if (item?.name && item.name !== 'empty' && pitem && pitem.cooldown === 0 && item.cooldown > 0) {
        const iname = item.name.replace('item_', '');
        logEv('ITEM_USED', { item: iname, cd: item.cooldown, gameTime: gt });
        game.totalItemUsed++;
        if (game.totalItemUsed === 1) console.log('🔧 首次道具检测:', iname, '| cd:', item.cooldown);

        if (iname === 'black_king_bar') game.bkbUsed++;
        if (iname === 'blink') {
          game.blinkUsed++;
          game.lastBlinkTime = gt;
          if (game.deathDetails.length > 0) {
            const lastDeath = game.deathDetails[game.deathDetails.length - 1];
            if (gt - lastDeath.gameTime < 2) game.blinkError++;
          }
        }

        // === REACTION TIME: using item while stunned/silenced ===
        if ((game.currentStuns > 0 || game.currentSilence) && 
            ['black_king_bar','manta','lotus_orb','satanic','wind_waker','cyclone','euls'].includes(iname)) {
          const reactStart = game.currentStuns > 0 ? game.lastStunTime : game.lastSilenceTime;
          const delay = gt - reactStart;
          game.reactionTimes.push({
            type: game.currentStuns > 0 ? 'stun' : 'silence',
            startSec: reactStart,
            itemUsed: iname,
            delaySec: delay.toFixed(2),
            gameMinute: (gt/60).toFixed(1)
          });
          if (game.reactionTimes.length > 50) game.reactionTimes.splice(0, 10);
        }

        // Clear stun state after item use (player is now responsive)
        if (iname === 'black_king_bar' || iname === 'manta') {
          game.currentStuns = 0;
          game.currentSilence = false;
        }
      }
    }
  }

  // === PER-MINUTE SNAPSHOT ===
  const prevSnap = game.perMinSnapshots[game.perMinSnapshots.length - 1];
  const currentMin = Math.floor(gt / 60);
  if (!prevSnap || prevSnap.minute < currentMin) {
    game.perMinSnapshots.push({
      minute: currentMin, gameTime: gt,
      gpm: p.gpm || 0, xpm: p.xpm || 0,
      k: p.kills, d: p.deaths, a: p.assists,
      lh: p.last_hits || 0,
      gold: p.gold || 0, nw: p.net_worth || 0,
      hp: h.healthPercent, mp: h.manaPercent,
      level: h.level,
    });
    if (game.perMinSnapshots.length > 120) game.perMinSnapshots.shift();
    // Periodic save for crash recovery
    if (game.perMinSnapshots.length % 5 === 0) {
      try { fs.writeFileSync(path.join(DATA_DIR, 'economy_partial.json'), JSON.stringify(game.perMinSnapshots)); } catch(e) {}
    }
  }

  // === WARD TRACKING (detect placements via cooldown changes) ===
  if (curr.map && prevState.map) {
    const curWardCd = curr.map.ward_purchase_cooldown || 0;
    const prevWardCd = prevState.map.ward_purchase_cooldown || 0;
    // Ward was just placed → cooldown went from 0 to >0
    if (prevWardCd === 0 && curWardCd > 0) {
      const isObserver = curWardCd > 120; // Observer ward CD ~135s, Sentry ~60s
      if (isObserver) {
        game.obsPlaced = (game.obsPlaced || 0) + 1;
        game.wardEvents.push({ time: gt, minute: (gt/60).toFixed(1), type: 'observer', x: curr.hero?.xpos, y: curr.hero?.ypos });
      } else {
        game.senPlaced = (game.senPlaced || 0) + 1;
        game.wardEvents.push({ time: gt, minute: (gt/60).toFixed(1), type: 'sentry', x: curr.hero?.xpos, y: curr.hero?.ypos });
      }
    }
  }
}

// ===== GSI DATA PROCESSING =====
function processGSI(data) {
  try {
  const player = data.player ? {
    steamid: data.player.steamid,
    kills: data.player.kills || 0, deaths: data.player.deaths || 0, assists: data.player.assists || 0,
    last_hits: data.player.last_hits || 0, denies: data.player.denies || 0,
    gold: data.player.gold || 0, gpm: data.player.gpm || 0, xpm: data.player.xpm || 0,
    net_worth: data.player.net_worth || 0,
    hero_damage: data.player.hero_damage || 0, tower_damage: data.player.tower_damage || 0,
    hero_healing: data.player.hero_healing || 0,
    team_name: data.player.team_name,
    isRadiant: data.player.team_name === 'radiant',
    respawn_seconds: data.player.respawn_seconds || 0,
    pos_x: data.player.position?.x, pos_y: data.player.position?.y,
  } : null;

  const hero = data.hero ? {
    id: data.hero.id, name: hName(data.hero.id),
    level: data.hero.level || 0, alive: data.hero.alive === true || data.hero.alive === 1,
    health: data.hero.health || 0, max_health: data.hero.max_health || 1,
    healthPercent: Math.round((data.hero.health || 0) / Math.max(data.hero.max_health || 1, 1) * 100),
    mana: data.hero.mana || 0, max_mana: data.hero.max_mana || 1,
    manaPercent: Math.round((data.hero.mana || 0) / Math.max(data.hero.max_mana || 1, 1) * 100),
    xpos: data.hero.xpos, ypos: data.hero.ypos,
  } : null;

  const map = data.map ? {
    matchid: data.map.matchid, clock_time: data.map.clock_time || 0,
    paused: data.map.paused, radiant_score: data.map.radiant_score, dire_score: data.map.dire_score,
    game_state: data.map.game_state, win_team: data.map.win_team,
    daytime: data.map.daytime,
    tower_state_radiant: data.map.tower_state_radiant,
    tower_state_dire: data.map.tower_state_dire,
    barracks_state_radiant: data.map.barracks_state_radiant,
    barracks_state_dire: data.map.barracks_state_dire,
    roshan_state: data.map.roshan_state,
    roshan_state_end_seconds: data.map.roshan_state_end_seconds,
    ward_purchase_cooldown: data.map.ward_purchase_cooldown,
  } : null;

  // Init game on new match
  if (map?.matchid && (!game || game.matchId !== map.matchid)) {
    initGame(map.matchid);
  }

  // Auto-detect match end: GSI resets to zero after game
  // More robust: also save continuously so data is never lost
  if (game && player && map) {
    const allZeroReset = player.kills === 0 && player.deaths === 0 && player.assists === 0 && player.last_hits === 0 && (map.clock_time || 0) === 0;
    if (allZeroReset && prevState?.map && prevState.map.clock_time > 60) {
      console.log('\n🏁 检测到对局结束(清零检测)...\n');
      finalizeMatch().catch(e => crashLog('finalizeMatch', e));
    } else if (!allZeroReset || (map.clock_time || 0) > 0) {
      // Save current state continuously as backup
      try {
        const backup = {
          matchId: game.matchId, hero: game.hero,
          kills: player.kills, deaths: player.deaths, assists: player.assists,
          totalSkillUsed: game.totalSkillUsed, totalItemUsed: game.totalItemUsed,
          bkbUsed: game.bkbUsed, blinkUsed: game.blinkUsed,
          combatSessions: game.combatSessions, totalDeaths: game.totalDeaths,
          deathInTeamfight: game.deathInTeamfight, deathOutTeamfight: game.deathOutTeamfight,
          deathLowHpRush: game.deathLowHpRush, deathNoEscape: game.deathNoEscape,
          deathNoBKB: game.deathNoBKB, deathSilenceStun: game.deathSilenceStun, deathVisionBlind: game.deathVisionBlind,
          gameTime: map.clock_time,
          isRadiant: player.isRadiant,
          player: player,
          perMinSnapshots: game.perMinSnapshots || [],
          skillUsage: game.skillUsage || {},
          towerEvents: game.towerEvents || [],
          barracksEvents: game.barracksEvents || [],
          roshanEvents: game.roshanEvents || [],
          dayDeath: game.dayDeath, nightDeath: game.nightDeath,
          win_team: map.win_team,
          obsPlaced: game.obsPlaced || 0, senPlaced: game.senPlaced || 0, wardEvents: game.wardEvents || [],
        };
        fs.writeFileSync(path.join(DATA_DIR, 'backup_state.json'), JSON.stringify(backup, null, 2));
      } catch(e) {}
    }
  }

  // Update hero info
  if (hero && game) {
    game.heroId = hero.id;
    game.hero = hero.name;
  }

  // Parse items
  const items = {};
  if (data.items) {
    for (const [slot, item] of Object.entries(data.items)) {
      if (item?.name && item.name !== 'empty') {
        items[slot] = { name: item.name, cooldown: Math.round(item.cooldown || 0), can_cast: item.can_cast !== false, passive: item.passive || false };
      }
    }
  }

  // Parse abilities
  const abilities = {};
  if (data.abilities) {
    for (const [slot, ab] of Object.entries(data.abilities)) {
      if (ab?.name) {
        abilities[slot] = { name: ab.name, level: ab.level || 0, can_cast: ab.can_cast !== false, cooldown: Math.round(ab.cooldown || 0), passive: ab.passive || false };
      }
    }
  }

  const currState = { timestamp: Date.now(), player, hero, map, items, abilities };

  // Save raw payload for debugging
  if (game) game._lastRaw = { 
    player: player ? {kills:player.kills,deaths:player.deaths,assists:player.assists} : null, 
    hero: hero ? {id:hero.id,name:hero.name,alive:hero.alive} : null, 
    mapTime: map?.clock_time,
    abCount: abilities ? Object.keys(abilities).length : 0, 
    abSample: abilities ? JSON.stringify(abilities).substring(0, 500) : 'N/A',
    itemCount: items ? Object.keys(items).length : 0,
  };

  // Detect combat & events
  detectCombat(currState, prevState);
  // First tick: sync GSI player data to game counters
  if (game && player && !prevState && (player.kills + player.deaths + player.assists) > 0) {
    game.kills = player.kills; game.deaths = player.deaths; game.assists = player.assists;
  }
  detectEvents(currState);

  prevState = currState;
  } catch(e) { crashLog('processGSI', e); }
}

// ===== AUTO-FETCH OPENDOTA ON MATCH END (with Veee auto-start) =====
const { execSync } = require('child_process');
const VEEE_PATH = 'E:\\VEEEE\\Veee.exe';
const VEEE_PROXY = '127.0.0.1:15236';
let veedAutoStarted = false;
let veeeNeededManual = false;

function isVeeeRunning() {
  try {
    const result = execSync('powershell -NoProfile -Command "Get-Process -Name Veee -ErrorAction SilentlyContinue | Measure-Object | Select-Object -ExpandProperty Count"', { encoding: 'utf8', timeout: 3000 }).trim();
    return parseInt(result) > 0;
  } catch (e) { return false; }
}

function isVeeeProxyReady() {
  return new Promise((resolve) => {
    const net = require('net');
    const s = net.createConnection({ host: '127.0.0.1', port: 15236 }, () => { s.end(); resolve(true); });
    s.on('error', () => resolve(false));
    setTimeout(() => { s.destroy(); resolve(false); }, 2000);
  });
}

function startVeee() {
  if (veedAutoStarted) return false; // Only try once per session
  try {
    console.log('🚀 自动启动 Veee...');
    execSync(`start "" "${VEEE_PATH}"`, { timeout: 5000, windowsHide: true });
    veedAutoStarted = true;
    return true;
  } catch (e) {
    console.log('❌ Veee 启动失败:', e.message);
    return false;
  }
}

function fetchOpenDota(matchId, retries = 3) {
  return new Promise(async (resolve) => {
    // Try direct first, then auto-start Veee, then ask user
    const tryFetch = async (attempt, useProxy) => {
      if (useProxy) {
        // Check if proxy is ready, auto-start Veee if needed
        if (!isVeeeRunning()) {
          if (startVeee()) {
            console.log('⏳ 等待 Veee 就绪 (8秒)...');
            await new Promise(r => setTimeout(r, 8000));
          } else {
            console.log('⚠️ Veee 无法自动启动，请手动打开后重试');
            veeeNeededManual = true;
            resolve(null);
            return;
          }
        }
        const proxyReady = await isVeeeProxyReady();
        if (!proxyReady) {
          console.log('⚠️ Veee 代理未就绪（可能其他设备在线），需手动处理');
          veeeNeededManual = true;
          resolve(null);
          return;
        }
        // Use PowerShell + system proxy
        const psCmd = `[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; try { $r = Invoke-WebRequest -Uri 'https://api.opendota.com/api/matches/${matchId}' -UseBasicParsing -TimeoutSec 15 -Headers @{'User-Agent'='QClaw-v3'}; $r.Content } catch { 'ERROR:' + $_.Exception.Message }`;
        try {
          const result = execSync(`powershell -NoProfile -Command "${psCmd}"`, {
            encoding: 'utf8', maxBuffer: 5 * 1024 * 1024, timeout: 20000
          }).trim();
          if (result && !result.startsWith('ERROR:')) {
            try { resolve(JSON.parse(result)); }
            catch (e) {
              if (attempt < retries) setTimeout(() => tryFetch(attempt + 1, true), 3000);
              else resolve(null);
            }
          } else {
            if (attempt < retries) setTimeout(() => tryFetch(attempt + 1, true), 3000);
            else resolve(null);
          }
        } catch (e) {
          if (attempt < retries) setTimeout(() => tryFetch(attempt + 1, true), 3000);
          else resolve(null);
        }
      } else {
        // Direct HTTPS connection
        const req = https.get(`https://api.opendota.com/api/matches/${matchId}`, { headers: { 'User-Agent': 'QClaw-v3' }, timeout: 10000 }, res => {
          let d = '';
          res.on('data', c => d += c);
          res.on('end', () => {
            try { resolve(JSON.parse(d)); }
            catch (e) { tryFetch(1, true); }
          });
        });
        req.on('error', () => tryFetch(1, true));
        req.on('timeout', () => { req.destroy(); tryFetch(1, true); });
      }
    };
    tryFetch(1, false);
  });
}

async function finalizeMatch() {
  // Try backup if game state is empty
  if (!game || !game.matchId) {
    const bf = path.join(DATA_DIR, 'backup_state.json');
    if (fs.existsSync(bf)) {
      try {
        const b = JSON.parse(fs.readFileSync(bf, 'utf8'));
        if (b.matchId) {
          game = { ...b, startTime: Date.now() - (b.gameTime || 0) * 1000, fights: [], deathDetails: [], positions: [], surviveDurations: [], towerEvents: [], roshanEvents: [], barracksEvents: [], dayDeath: 0, nightDeath: 0 };
          console.log('📦 从备份恢复:', b.matchId, b.hero, b.kills+'/'+b.deaths+'/'+b.assists);
        }
      } catch(e) { console.log('备份恢复失败:', e.message); }
    }
  }
  if (!game || !game.matchId) return null;
  const g = game;
  const gt = prevState?.map?.clock_time || 0;
  const gm = Math.max(gt / 60, 0.1);

  // Calculate derived stats
  const surviveTimes = g.surviveDurations || [];
  const avgSurvive = surviveTimes.length > 0 ? Math.round(surviveTimes.reduce((a, b) => a + b, 0) / surviveTimes.length) : 0;
  const shortestSurvive = surviveTimes.length > 0 ? Math.round(Math.min(...surviveTimes)) : 0;
  const longestSurvive = surviveTimes.length > 0 ? Math.round(Math.max(...surviveTimes)) : 0;

  // Fights
  const totalFights = g.fights.length;
  const avgEntryHp = totalFights > 0 ? Math.round(g.fights.reduce((a, f) => a + f.entryHp, 0) / totalFights) : 0;
  const avgExitHp = totalFights > 0 ? Math.round(g.fights.reduce((a, f) => a + f.exitHp, 0) / totalFights) : 0;
  const avgMinHp = totalFights > 0 ? Math.round(g.fights.reduce((a, f) => a + f.minHp, 0) / totalFights) : 0;
  const avgFightDur = totalFights > 0 ? Math.round(g.fights.reduce((a, f) => a + f.duration, 0) / totalFights) : 0;
  const fightDeaths = g.fights.filter(f => f.death).length;

  // Tags
  const styleTag = avgEntryHp >= 70 ? '打法稳健' : (avgEntryHp < 50 && totalFights > 3 ? '打法激进' : '打法均衡');
  const growTag = (prevState?.player?.gpm || 0) >= 600 ? '发育优秀' : ((prevState?.player?.gpm || 0) >= 400 ? '发育正常' : '发育偏弱');
  // Teamfight participation: can't compute from GSI alone (no team data), use deaths in fights
  const surviveTag = avgSurvive > 90 ? '生存能力优秀' : (avgSurvive >= 60 ? '生存能力正常' : '生存能力偏弱');
  const operateTag = '偏参团'; // Simplified

  // Death summary text
  let deathText = `本局共阵亡 ${g.totalDeaths} 次。`;
  if (g.deathInTeamfight > 0) deathText += `团战内阵亡 ${g.deathInTeamfight} 次，`;
  if (g.deathOutTeamfight > 0) deathText += `非团战被抓 ${g.deathOutTeamfight} 次，`;
  if (g.deathLowHpRush > 0) deathText += `残血冒进 ${g.deathLowHpRush} 次，`;
  if (g.deathNoEscape > 0) deathText += `有逃生未撤离 ${g.deathNoEscape} 次，`;
  if (g.deathNoBKB > 0) deathText += `有BKB未开 ${g.deathNoBKB} 次，`;
  if (g.deathSilenceStun > 0) deathText += `被控链致死 ${g.deathSilenceStun} 次，`;
  if (g.deathVisionBlind > 0) deathText += `无视野伏击 ${g.deathVisionBlind} 次。`;
  if (g.totalDeaths === 0) deathText = '本局零死亡，生存表现完美。';

  // Wait 2s then fetch OpenDota
  console.log(`\n⏳ ${g.matchId} 结束，2秒后拉取OpenDota数据...`);
  await new Promise(r => setTimeout(r, 2000));
  const od = await fetchOpenDota(g.matchId);
  if (veeeNeededManual) {
    console.log('⚠️ Veee 代理未就绪（可能其他设备在线）。GSI本地数据+报告照常，可稍后手动重拉API。');
  }
  console.log(od ? '✅ OpenDota 数据获取成功' : '⚠️ OpenDota 暂不可用，使用GSI本地数据');

  // Extract OpenDota data
  let odData = null;
  if (od) {
    const you = od.players?.find(p => p.account_id === 256897745);
    if (you) {
      odData = {
        kills: you.kills, deaths: you.deaths, assists: you.assists,
        gpm: you.gold_per_min, xpm: you.xp_per_min,
        lh: you.last_hits, denies: you.denies,
        level: you.level, netWorth: you.net_worth,
        heroDmg: you.hero_damage, towerDmg: you.tower_damage,
        heroHeal: you.hero_healing,
        kda: you.kda, totalGold: you.total_gold, totalXp: you.total_xp,
        benchmarks: you.benchmarks,
        laneRole: you.lane_role,
        partySize: you.party_size,
        // Damage breakdown
        damageInflictor: you.damage_inflictor || {},
        damageInflictorReceived: you.damage_inflictor_received || {},
        // Vision
        obsPlaced: you.obs_placed || 0,
        senPlaced: you.sen_placed || 0,
        obsLog: you.obs_log || [],
        senLog: you.sen_log || [],
        // Laning
        laneEfficiency: you.lane_efficiency,
        laneEfficiencyPct: you.lane_efficiency_pct,
        // Purchase
        purchaseLog: you.purchase_log || [],
        stuns: you.stuns,
      };
      // Objectives
      odData.objectives = od.objectives || [];
      // Teamfights
      odData.teamfights = od.teamfights || [];
      // Try to find lane opponent
      const oppSlot = you.player_slot < 128 ? you.player_slot + 128 : you.player_slot - 128;
      const opp = od.players?.find(p => p.player_slot === oppSlot);
      odData.win = od.radiant_win;
  odData.playerRadiant = you.isRadiant;
  if (opp) odData.opponentHero = hName(opp.hero_id);
    }
  }

  // Build result
  const result = {
    matchId: g.matchId,
    matchDuration: gt,
    matchDurationMin: gm.toFixed(1),
    gameMode: 'Turbo',
    hero: g.hero,
    opponentHero: odData?.opponentHero || 'unknown',
    isRadiant: odData?.playerRadiant ?? (player?.isRadiant ?? null),
    finalLevel: g.finalLevel,
    laneRole: odData?.laneRole || 'unknown',
    // OpenDota
    od: odData,
    // Operations
    totalSkillUsed: g.totalSkillUsed, ultiUsed: g.ultiUsed,
    emptySkill: g.emptySkill, emptyUlti: g.emptyUlti,
    totalItemUsed: g.totalItemUsed, bkbUsed: g.bkbUsed, blinkUsed: g.blinkUsed,
    blinkError: g.blinkError, deathNoBKB: g.deathNoBKB,
    // Economy
    gpm: odData?.gpm || (prevState?.player?.gpm || 0),
    xpm: odData?.xpm || (prevState?.player?.xpm || 0),
    apm: Math.round(g.totalSkillUsed / gm),
    lastHit: odData?.lh || (prevState?.player?.last_hits || 0),
    deny: odData?.denies || 0,
    totalGold: odData?.totalGold || 0, totalExp: odData?.totalXp || 0,
    damageDealt: odData?.heroDmg || 0, damageTaken: 0,
    // Teamfights
    teamfightTotal: totalFights,
    avgTfDuration: avgFightDur,
    avgEntryHp, avgExitHp, avgTfMinHp: avgMinHp,
    tfDeath: fightDeaths,
    aggressivePos: 0, // Cannot detect from GSI alone
    // Death
    totalDeath: g.totalDeaths,
    avgSurviveTime: avgSurvive,
    shortestSurvive, longestSurvive,
    deathInTeamfight: g.deathInTeamfight,
    deathOutTeamfight: g.deathOutTeamfight,
    deathLowHpRush: g.deathLowHpRush,
    deathNoEscape: g.deathNoEscape,
    deathSilenceStun: g.deathSilenceStun,
    deathVisionBlind: g.deathVisionBlind,
    deathDetails: g.deathDetails,
    // Operations
    lineTime: 0, farmTime: 0, teamfightTime: 0, roamTime: 0, // GSI cannot track
    runeTake: 0, roshanJoin: 0, towerAttack: 0, towerDefend: 0,
    pushAggressive: 0, defendPassive: 0, resourceUtilRate: 0,
    // Tags
    styleTag, growTag, surviveTag, operateTag,
    deathSummaryText: deathText,
    // Skill breakdown
    skillUsage: g.skillUsage,
    // Per-min
    perMinSnapshots: g.perMinSnapshots,
    // Fights detail
    fights: g.fights,
    // NEW: Skill sequence, reaction times, combat economy
    skillSequence: g.skillSequence || [],
    reactionTimes: g.reactionTimes || [],
    fightGoldSnapshots: g.fightGoldSnapshots || [],
    positions: g.positions || [],
    skillshotTracking: g.skillshotTracking || {},
    // Map objectives
    towerEvents: g.towerEvents || [],
    barracksEvents: g.barracksEvents || [],
    roshanEvents: g.roshanEvents || [],
    lastTowerRadiant: g.lastTowerRadiant, lastTowerDire: g.lastTowerDire,
    // Day/Night
    dayDeath: g.dayDeath, nightDeath: g.nightDeath,
    // Wards/Vision
    obsPlaced: g.obsPlaced || 0, senPlaced: g.senPlaced || 0,
    wardEvents: g.wardEvents || [],
    // Map control score (towers remaining + barracks + roshan)
    mapControl: {
      towersRadiantRemaining: g.lastTowerRadiant !== undefined ? (g.lastTowerRadiant.toString(2).split('1').length - 1) : 11,
      towersDireRemaining: g.lastTowerDire !== undefined ? (g.lastTowerDire.toString(2).split('1').length - 1) : 11,
      towerEvents: g.towerEvents.length,
      barracksDestroyed: g.barracksEvents.length,
      roshanEvents: g.roshanEvents.length,
    },
    // Ogre
    isOgre: g.heroId === 84,
    ogre: g.heroId === 84 ? {
      multiTotal: g.ogreMultiTotal, multi2x: g.ogreMulti2x, multi3x: g.ogreMulti3x, multi4x: g.ogreMulti4x,
      qCast: g.ogreQCast, wCast: g.ogreWCast, eCast: g.ogreECast,
      ultiLevel: g.perMinSnapshots.length > 0 ? g.perMinSnapshots[g.perMinSnapshots.length - 1].level : 0,
    } : null,
  };

  // Save to disk
  fs.writeFileSync(path.join(DATA_DIR, `match_${g.matchId}.json`), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(DATA_DIR, 'last_match.json'), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(DATA_DIR, 'events.json'), JSON.stringify(eventLog, null, 2));

  // Generate charts
  if (QuickChart) {
    try {
      await generateCharts(result);
      console.log('📊 图表已生成');
    } catch(e) { console.log('图表生成失败:', e.message); }
  }

  console.log(`\n✅ 对局 ${g.matchId} 数据已保存`);
  return result;
}

// ===== REPORT GENERATORS =====
function genDetailReport(data) {
  const d = data;
  let r = '';
  r += `=============================================\n`;
  r += ` DOTA2 赛后详细数据报告\n`;
  r += `对局ID：${d.matchId}\n`;
  r += `对局时长：${d.matchDuration} 秒\n`;
  r += `游戏模式：${d.gameMode} | 分路：${d.laneRole}\n`;
  r += `使用英雄：${d.hero} | 对位英雄：${d.opponentHero}\n`;
  r += `最终等级：${d.finalLevel} | 战绩：${d.od?.kills || d.totalDeath}/${d.od?.deaths || d.totalDeath}/${d.od?.assists || 0}\n`;
  r += `=============================================\n`;
  r += `【一、全局操作数据】\n`;
  r += `平均APM：${d.apm}\n`;
  r += `总操作次数：${d.totalSkillUsed + d.totalItemUsed}\n`;
  r += `累计被控时长：⚠️ GSI不提供is_stun/is_silence数据\n`;
  r += `团战参战率：⚠️ GSI无法获取敌方数据，无法计算\n`;
  r += `\n【二、技能使用统计】\n`;
  r += `技能总释放次数：${d.totalSkillUsed}\n`;
  r += `大招释放次数：${d.ultiUsed}\n`;
  r += `空技能次数：⚠️ 无法精确检测\n`;
  r += `连招成功：⚠️ 需录像回放 | 连招中断：⚠️ 需录像回放\n`;
  r += `\n【三、主动道具统计】\n`;
  r += `主动道具总使用次数：${d.totalItemUsed}\n`;
  r += `BKB使用：${d.bkbUsed} 次\n`;
  r += `跳刀使用：${d.blinkUsed} 次 | 跳刀失误：${d.blinkError} 次\n`;
  r += `有BKB未开启阵亡：${d.deathNoBKB} 次\n`;
  r += `\n【四、经济与发育】\n`;
  r += `每分钟经济(GPM)：${d.gpm}\n`;
  r += `每分钟经验(XPM)：${d.xpm}\n`;
  r += `正补：${d.lastHit} | 反补：${d.deny}\n`;
  r += `累计总经济：${(d.totalGold || 0).toLocaleString()}\n`;
  if (d.od) { r += `总输出伤害：${(d.damageDealt || 0).toLocaleString()} | 总承伤：${(d.damageTaken || 0).toLocaleString()}\n`; }
  r += `\n【五、团战核心数据】\n`;
  r += `参与团战总场次：${d.teamfightTotal}\n`;
  r += `场均团战时长：${d.avgTfDuration} 秒\n`;
  r += `进场血量均值：${d.avgEntryHp}%\n`;
  r += `离场血量均值：${d.avgExitHp}%\n`;
  r += `团战最低血量均值：${d.avgTfMinHp}%\n`;
  r += `团战阵亡次数：${d.tfDeath}\n`;
  r += `激进站位次数：⚠️ GSI无法获取敌方位置\n`;
  r += `\n【六、死亡专项分析】\n`;
  r += `本局总死亡次数：${d.totalDeath}\n`;
  r += `平均单次存活时长：${d.avgSurviveTime} 秒\n`;
  r += `最短存活时长：${d.shortestSurvive} 秒 | 最长存活时长：${d.longestSurvive} 秒\n`;
  r += `团战内死亡：${d.deathInTeamfight} 次 | 非团战被抓死亡：${d.deathOutTeamfight} 次\n`;
  r += `\n死亡原因细分：\n`;
  r += `残血冒进攻亡：${d.deathLowHpRush} 次\n`;
  r += `有逃生道具未撤离：${d.deathNoEscape} 次\n`;
  r += `被控链致死：${d.deathSilenceStun} 次\n`;
  r += `无视野伏击阵亡：${d.deathVisionBlind} 次\n`;
  r += `\n【七、游戏运营分析】\n`;
  r += `⚠️ GSI无法获取：带线/刷野/参团/游走时长 | 神符 | 肉山 | 推塔/守塔\n`;
  r += `⚠️ 此类数据需要Dota 2 replay解析或官方API开放\n`;
  r += `=============================================\n`;

  // Ogre addon
  if (d.isOgre && d.ogre) {
    r += `\n【八、蓝胖多重施法统计】\n`;
    r += `大招等级：Lv${d.ogre.ultiLevel}\n`;
    r += `Q 施法：${d.ogre.qCast} 次 → 估算多重：${d.ogre.multiTotal} 次\n`;
    r += `W 施法：${d.ogre.wCast} 次\n`;
    r += `E 施法：${d.ogre.eCast} 次\n`;
    r += `多重分布：×2：${d.ogre.multi2x} / ×3：${d.ogre.multi3x} / ×4：${d.ogre.multi4x}\n`;
    r += `=============================================\n`;
  }

  return r;
}

function genSummaryReport(data) {
  const d = data;
  const totalScore = Math.min(100, Math.round(
    (d.gpm >= 600 ? 25 : d.gpm >= 400 ? 15 : 5) +
    (d.avgEntryHp >= 60 ? 20 : 10) +
    (d.totalDeath <= 3 ? 25 : d.totalDeath <= 6 ? 15 : 5) +
    (d.totalSkillUsed > 50 ? 20 : 10) +
    (d.bkbUsed > 0 || d.blinkUsed > 0 ? 10 : 5)
  ));

  let r = '';
  r += `=============================================\n`;
  r += ` 综合总结 & 对局评级\n`;
  r += `英雄：${d.hero} 综合评分：${totalScore}/100\n`;
  r += `=============================================\n`;
  r += `【整体表现】\n`;
  r += `本局风格：${d.styleTag}\n`;
  r += `发育水平：${d.growTag}\n`;
  r += `团战参与度：⚠️ 无法精确计算（需敌方数据）\n`;
  r += `生存能力：${d.surviveTag}\n`;
  r += `运营节奏：${d.operateTag}\n`;
  r += `\n【优势亮点】\n`;
  if (d.totalDeath === 0) r += `· 本局零死亡，生存表现完美\n`;
  if (d.gpm >= 600) r += `· 经济发育优秀，GPM高于平均水平\n`;
  if (d.totalSkillUsed > 80) r += `· 技能释放活跃，操作密度高\n`;
  if (d.bkbUsed > 0) r += `· 主动使用保命道具，道具运用意识良好\n`;
  if (d.ogre?.multiTotal > 10) r += `· 蓝胖多重施法触发频繁，运气与操作并存\n`;
  r += `\n【主要失误】\n`;
  if (d.deathNoBKB > 0) r += `· BKB可用但未开启阵亡 ${d.deathNoBKB} 次\n`;
  if (d.blinkError > 0) r += `· 跳刀失误 ${d.blinkError} 次\n`;
  if (d.deathLowHpRush > 0) r += `· 残血冒进攻亡 ${d.deathLowHpRush} 次\n`;
  if (d.deathNoEscape > 0) r += `· 有逃生道具未撤离 ${d.deathNoEscape} 次\n`;
  r += `\n【死亡问题总结】\n${d.deathSummaryText}\n`;
  r += `\n【运营节奏点评】\n`;
  r += `⚠️ 运营时长分布需要录像回放解析，当前GSI无法获取带线/刷野/游走数据。\n`;
  r += `根据技能释放频率推断：${d.totalSkillUsed > 60 ? '参团活跃型' : '偏发育保守型'}打法。\n`;
  r += `\n【优化建议】\n`;
  if (d.deathNoBKB > 0) r += `· 购买BKB后养成阵前先开的肌肉记忆\n`;
  if (d.deathNoEscape > 0) r += `· 保命装备（推推/微光/吹风）绑定快捷键，遇险即用\n`;
  if (d.deathLowHpRush > 0) r += `· HP＜30%时避免主动进攻，优先撤回安全位置\n`;
  if (d.totalSkillUsed < 40) r += `· 提升技能释放频率，Turbo模式下目标≥60次\n`;
  if (d.lastHit < 30) r += `· 加强补刀基本功练习\n`;
  r += `=============================================\n`;
  return r;
}

// ===== CHART GENERATION =====
async function generateCharts(data) {
  if (!QuickChart) return;
  const d = data;
  const snaps = d.perMinSnapshots || [];
  const labels = snaps.map(s => String(s.minute));
  const gpmData = snaps.map(s => s.gpm || 0);
  const xpmData = snaps.map(s => s.xpm || 0);
  const lvlData = snaps.map(s => s.level || 0);
  const skillNames = Object.keys(d.skillUsage || {});
  const skillData = skillNames.map(k => d.skillUsage[k] || 0);
  const deathCats = [
    { name: '残血冒进', val: d.deathLowHpRush || 0, color: '#f85149' },
    { name: '逃生未撤', val: d.deathNoEscape || 0, color: '#d2991d' },
    { name: 'BKB未开', val: d.deathNoBKB || 0, color: '#bc8cff' },
    { name: '被控致死', val: d.deathSilenceStun || 0, color: '#58a6ff' },
    { name: '无视野', val: d.deathVisionBlind || 0, color: '#3fb950' },
  ].filter(c => c.val > 0);
  const dcNames = deathCats.map(c => c.name);
  const dcVals = deathCats.map(c => c.val);
  const dcColors = deathCats.map(c => c.color);
  const fightLabels = (d.fights || []).map(f => '#' + f.num);
  const entryHps = (d.fights || []).map(f => f.entryHp);
  const exitHps = (d.fights || []).map(f => f.exitHp);

  const chartDefs = [];
  // 1) Economy
  chartDefs.push({ name: 'chart_economy.png', cfg: {
    type: 'line',
    data: { labels: labels,
      datasets: [
        { label: 'GPM', data: gpmData, borderColor: '#58a6ff', borderWidth: 2, fill: false, tension: 0.3 },
        { label: '等级', data: lvlData, borderColor: '#d2991d', borderWidth: 2, fill: false, tension: 0.3, yAxisID: 'y1' }
      ]
    },
    options: {
      scales: {
        x: { ticks: { color: '#8b949e' }, grid: { color: '#21262d' } },
        y: { beginAtZero: true, ticks: { color: '#8b949e' }, grid: { color: '#21262d' } },
        y1: { position: 'right', beginAtZero: true, max: 30, ticks: { color: '#d2991d' }, grid: { display: false } }
      },
      plugins: {
        legend: { labels: { color: '#c9d1d9' } },
        title: { display: true, text: '经济走势 & 等级', color: '#c9d1d9', font: { size: 16 } }
      }
    }
  }});
  // 2) Skills
  chartDefs.push({ name: 'chart_skills.png', cfg: {
    type: 'bar',
    data: { labels: skillNames, datasets: [{ label: '使用次数', data: skillData, backgroundColor: ['#58a6ff','#3fb950','#d2991d','#f85149','#bc8cff','#8b949e','#ff7b72'] }] },
    options: {
      scales: { x: { ticks: { color: '#8b949e' }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: '#8b949e' }, grid: { color: '#21262d' } } },
      plugins: { legend: { display: false }, title: { display: true, text: '技能使用统计', color: '#c9d1d9', font: { size: 16 } } }
    }
  }});
  // 3) Deaths
  chartDefs.push({ name: 'chart_deaths.png', cfg: {
    type: 'doughnut',
    data: { labels: dcNames, datasets: [{ data: dcVals, backgroundColor: dcColors }] },
    options: { plugins: { legend: { labels: { color: '#c9d1d9' }, position: 'bottom' }, title: { display: true, text: '死亡原因分布 (' + d.totalDeath + '次)', color: '#c9d1d9', font: { size: 16 } } } }
  }});
  // 4) Fights
  chartDefs.push({ name: 'chart_fights.png', cfg: {
    type: 'bar',
    data: { labels: fightLabels, datasets: [
      { label: '进场HP%', data: entryHps, backgroundColor: '#3fb950' },
      { label: '离场HP%', data: exitHps, backgroundColor: '#f85149' }
    ]},
    options: {
      scales: { x: { ticks: { color: '#8b949e' }, grid: { display: false } }, y: { beginAtZero: true, max: 100, ticks: { color: '#8b949e' }, grid: { color: '#21262d' } } },
      plugins: { legend: { labels: { color: '#c9d1d9' } }, title: { display: true, text: '团战HP变化', color: '#c9d1d9', font: { size: 16 } } }
    }
  }});
  // 5) Radar
  chartDefs.push({ name: 'chart_radar.png', cfg: {
    type: 'radar',
    data: { labels: ['操作','技能','发育','生存','道具','节奏'],
      datasets: [{ label: d.hero || '本局',
        data: [
          Math.min(10, Math.round(d.totalSkillUsed / 10)),
          Math.min(10, 5 + Math.round((d.ultiUsed || 0) / 3)),
          Math.min(10, Math.round(d.gpm / 100)),
          Math.min(10, 10 - Math.min(d.totalDeath, 9)),
          Math.min(10, Math.round((d.bkbUsed + d.blinkUsed) * 2)),
          Math.min(10, Math.round(d.totalSkillUsed / 15))
        ], borderColor: '#58a6ff', backgroundColor: 'rgba(88,166,255,0.2)', pointBackgroundColor: '#58a6ff' }
      ]},
    options: {
      scales: { r: { beginAtZero: true, max: 10, ticks: { display: false, stepSize: 2 }, pointLabels: { color: '#c9d1d9' }, grid: { color: '#30363d' } } },
      plugins: { legend: { display: false }, title: { display: true, text: '综合能力', color: '#c9d1d9', font: { size: 16 } } }
    }
  }});
  // 6) Position Heatmap + Death overlay (scatter: blue positions + red deaths)
  const positions = d.positions || [];
  const deathDetails = d.deathDetails || [];
  if (positions.length > 50) {
    const sample = positions.length > 300 ? positions.filter((_,i) => i % Math.floor(positions.length / 200) === 0) : positions;
    const datasets = [{
      label: '活动轨迹',
      data: sample.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      backgroundColor: 'rgba(88,166,255,0.25)',
      borderColor: 'rgba(88,166,255,0.4)',
      pointRadius: 2, pointHoverRadius: 4
    }];
    // Add death positions as red overlay
    const deathPositions = deathDetails.filter(d => d.x !== undefined);
    if (deathPositions.length > 0) {
      datasets.push({
        label: '💀 死亡位置 (' + deathPositions.length + '次)',
        data: deathPositions.map(d => ({ x: Math.round(d.x), y: Math.round(d.y) })),
        backgroundColor: 'rgba(248,81,73,0.7)',
        borderColor: 'rgba(248,81,73,1)',
        pointRadius: 6, pointHoverRadius: 8, pointStyle: 'cross'
      });
    }
    chartDefs.push({ name: 'chart_heatmap.png', cfg: {
      type: 'scatter',
      data: { datasets },
      options: {
        scales: {
          x: { title: { display: true, text: 'X坐标', color: '#8b949e' }, ticks: { color: '#8b949e' }, grid: { color: '#21262d' } },
          y: { title: { display: true, text: 'Y坐标', color: '#8b949e' }, ticks: { color: '#8b949e' }, grid: { color: '#21262d' } }
        },
        plugins: {
          legend: { labels: { color: '#c9d1d9', usePointStyle: true } },
          title: { display: true, text: '活动轨迹 + 死亡位置 (' + positions.length + '点, ' + deathDetails.length + '死)', color: '#c9d1d9', font: { size: 16 } }
        }
      }
    }});
  }
  // 7) Tower timeline
  const towerEvents = d.towerEvents || [];
  if (towerEvents.length > 0) {
    const twLabels = towerEvents.map(t => t.side[0] + t.lane[0] + 'T' + t.tier);
    const twTimes = towerEvents.map(t => parseFloat(t.minute));
    const twBg = towerEvents.map(t => t.side === 'Radiant' ? '#3fb950' : '#f85149');
    chartDefs.push({ name: 'chart_towers.png', cfg: {
      type: 'bar',
      data: { labels: twLabels, datasets: [{
        label: '掉落时间(分)', data: twTimes, backgroundColor: twBg
      }]},
      options: {
        indexAxis: 'y',
        scales: { x: { beginAtZero: true, title: { display: true, text: '游戏分钟', color: '#8b949e' }, ticks: { color: '#8b949e' }, grid: { color: '#21262d' } }, y: { ticks: { color: '#8b949e' }, grid: { display: false } } },
        plugins: { legend: { display: false }, title: { display: true, text: '塔掉落时间线 (' + towerEvents.length + '座)', color: '#c9d1d9', font: { size: 16 } } }
      }
    }});
  }

  for (const ch of chartDefs) {
    await new Promise((resolve) => {
      const qc = new QuickChart();
      qc.setWidth(900).setHeight(450).setBackgroundColor('#0d1117');
      qc.setConfig(ch.cfg);
      https.get(qc.getUrl(), res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          fs.writeFileSync(path.join(DATA_DIR, ch.name), Buffer.concat(chunks));
          resolve();
        });
      }).on('error', () => resolve());
    });
  }
}

// ===== HTTP SERVER =====
const server = http.createServer((req, res) => {
  try {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // POST / — GSI data
  if (req.method === 'POST' && (req.url === '/' || req.url === '/gsi')) {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        lastGSITime = Date.now();
        processGSI(data);
        res.writeHead(200); res.end('OK');
      } catch (e) { console.error('GSI err:', e.message); res.writeHead(200); res.end('OK'); }
    });
    return;
  }

  // GET /finalize — force match finalization (responds immediately)
  if (req.method === 'POST' && req.url === '/finalize') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (game && game.matchId && game.totalSkillUsed > 0) {
      res.end(JSON.stringify({ status: 'finalizing', matchId: game.matchId, hero: game.hero, kills: game.kills, deaths: game.deaths, assists: game.assists }));
      finalizeMatch();
    } else {
      // Try backup
      const bf = path.join(DATA_DIR, 'backup_state.json');
      if (fs.existsSync(bf)) {
        const b = JSON.parse(fs.readFileSync(bf, 'utf8'));
        res.end(JSON.stringify({ status: 'finalizing_from_backup', matchId: b.matchId, hero: b.hero, kills: b.kills, deaths: b.deaths, assists: b.assists }));
        game = { ...b, startTime: Date.now(), fights: [], deathDetails: [], positions: [], surviveDurations: [], perMinSnapshots: b.perMinSnapshots || [], towerEvents: [], roshanEvents: [], barracksEvents: [], dayDeath: 0, nightDeath: 0, combatSessions: b.combatSessions || 0, totalSkillUsed: b.totalSkillUsed || 0 };
        finalizeMatch();
      } else {
        res.end(JSON.stringify({ error: 'no active game or backup' }));
      }
    }
    return;
  }

  // GET /debug — raw GSI state inspection
  if (req.method === 'GET' && req.url === '/debug') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const dump = game ? {
      matchId: game.matchId, hero: game.hero,
      kills: game.kills, deaths: game.deaths, assists: game.assists,
      totalSkillUsed: game.totalSkillUsed, ultiUsed: game.ultiUsed,
      totalItemUsed: game.totalItemUsed, bkbUsed: game.bkbUsed, blinkUsed: game.blinkUsed,
      combatSections: game.combatSessions, inCombat: game.inCombat,
      fightsCount: game.fights.length, totalDeaths: game.totalDeaths,
      hasPrevState: !!prevState,
      prevAbilities: prevState ? Object.keys(prevState.abilities || {}).length : 0,
      prevAbSample: prevState?.abilities ? JSON.stringify(prevState.abilities).substring(0, 300) : 'N/A',
      skillUsage: game.skillUsage,
      perMinSnapshots: game.perMinSnapshots.length,
      deCalls: game._deCalls || 0,
    } : { error: 'no game' };
    res.end(JSON.stringify(dump, null, 2));
    return;
  }

  // GET /raw — dump last raw GSI payload
  if (req.method === 'GET' && req.url === '/raw') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(game?._lastRaw || { error: 'no raw data' }, null, 2));
    return;
  }

  // GET /state — current state
  if (req.method === 'GET' && req.url === '/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      game: game ? { matchId: game.matchId, hero: game.hero, kills: game.kills, deaths: game.deaths, assists: game.assists, totalSkillUsed: game.totalSkillUsed, bkbUsed: game.bkbUsed, blinkUsed: game.blinkUsed, combatSessions: game.combatSessions, totalDeaths: game.totalDeaths } : null,
      player: prevState?.player || null,
      hero: prevState?.hero || null,
      map: prevState?.map || null,
      uptime: Math.round((Date.now() - serverStartTime) / 1000),
    }));
    return;
  }

  // GET /report — detailed report
  if (req.method === 'GET' && req.url === '/report') {
    const lf = path.join(DATA_DIR, 'last_match.json');
    if (fs.existsSync(lf)) {
      const data = JSON.parse(fs.readFileSync(lf, 'utf8'));
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(genDetailReport(data) + '\n' + genSummaryReport(data));
    } else {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('暂无对局数据');
    }
    return;
  }

  // GET /summary — summary only
  if (req.method === 'GET' && req.url === '/summary') {
    const lf = path.join(DATA_DIR, 'last_match.json');
    if (fs.existsSync(lf)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(genSummaryReport(JSON.parse(fs.readFileSync(lf, 'utf8'))));
    } else {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('暂无对局数据');
    }
    return;
  }

  // GET /last — raw last match JSON
  if (req.method === 'GET' && req.url === '/last') {
    const lf = path.join(DATA_DIR, 'last_match.json');
    if (fs.existsSync(lf)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fs.readFileSync(lf, 'utf8'));
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'no data' }));
    }
    return;
  }

  // GET / — status
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>QClaw GSI v3.5</title>
<style>body{font-family:monospace;background:#0d1117;color:#c9d1d9;padding:20px}
h1{color:#58a6ff}.g{color:#3fb950}.box{background:#161b22;border:1px solid#30363d;border-radius:6px;padding:12px;margin:8px 0}</style></head><body>
<h1>🎮 QClaw DOTA2 GSI v3.5</h1>
<p class="g">✅ 运行中 | 端口 ${PORT} | 1s采样 | 看门狗守护</p>
${game ? `<div class="box">比赛: ${game.matchId} | ${game.hero} | K:${game.kills} D:${game.deaths}<br>技能:${game.totalSkillUsed} | 插眼:${game.obsPlaced||0}假/${game.senPlaced||0}真 | 团战:${game.combatSessions}</div>` : '<p>⏳ 等待游戏</p>'}
<p><a href="/state">/state</a> | <a href="/report">/report</a> | <a href="/summary">/summary</a> | <a href="/last">/last</a> | <a href="/health">/health</a></p>
</body></html>`);
    return;
  }

  // GET /health — watchdog status
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const health = {
      status: 'running',
      uptime: Math.round((Date.now() - serverStartTime) / 1000),
      lastGSI: Math.round((Date.now() - lastGSITime) / 1000),
      matchActive: !!(game && game.matchId),
      matchId: game?.matchId || null,
      hero: game?.hero || null,
      skills: game?.totalSkillUsed || 0,
      wards: { obs: game?.obsPlaced || 0, sen: game?.senPlaced || 0 },
      dataGaps: dataGapCount,
      restarts: watchdogRestarts,
      version: '3.5',
    };
    res.end(JSON.stringify(health, null, 2));
    return;
  }

  res.writeHead(404); res.end('Not Found');
  } catch(e) { crashLog('http_handler', e); try { res.writeHead(500); res.end('Internal Error'); } catch(e2) {} }
});

server.listen(PORT, () => {
  console.log('═══════════════════════════════════════════');
  console.log('  🎮 QClaw DOTA2 GSI v3.5');
  console.log(`  端口: ${PORT} | 看门狗守护 | 地图控制 | 插眼追踪`);
  console.log('  模块: hero, skills, items, player, map, wards');
  console.log('═══════════════════════════════════════════');
});

// ===== WATCHDOG: heartbeat + auto-recovery =====
let lastGSITime = Date.now();
let dataGapCount = 0;
let watchdogRestarts = 0;
const HEALTH_LOG = path.join(DATA_DIR, 'health_log.json');
const CRASH_LOG = path.join(DATA_DIR, 'crash_log.json');

// Write health status every 60s
setInterval(() => {
  const idle = Math.round((Date.now() - lastGSITime) / 1000);
  const health = {
    time: new Date().toISOString(),
    uptime: Math.round((Date.now() - serverStartTime) / 1000),
    lastGSI: idle,
    matchActive: !!(game && game.matchId),
    matchId: game?.matchId || null,
    hero: game?.hero || null,
    skills: game?.totalSkillUsed || 0,
    deaths: game?.totalDeaths || 0,
    dataGaps: dataGapCount,
    restarts: watchdogRestarts,
    port: PORT,
  };
  try { fs.writeFileSync(HEALTH_LOG, JSON.stringify(health, null, 2)); } catch(e) {}
}, 60000);

// Detect match end + data gaps
setInterval(() => {
  const idle = Date.now() - lastGSITime;
  
  // Match end: no GSI data for 30s with active game
  if (game && game.matchId && game.totalSkillUsed > 0 && idle > 30000) {
    console.log('⏰ 30秒无GSI数据，判定对局结束');
    finalizeMatch();
    game = null;
    dataGapCount = 0;
  }
  
  // Data gap warning: 10-30s idle during active game
  if (game && game.matchId && idle > 10000 && idle <= 30000) {
    dataGapCount++;
    if (dataGapCount === 1) {
      console.log('⚠️ GSI数据中断 '+Math.round(idle/1000)+'s — 等待恢复...');
    }
  }
  
  // Crash log for significant gaps
  if (dataGapCount > 5 && game?.matchId) {
    const entry = {
      time: new Date().toISOString(),
      matchId: game.matchId,
      hero: game.hero,
      gapSeconds: Math.round(idle/1000),
      skills: game.totalSkillUsed,
      note: 'Extended GSI data gap detected',
    };
    try {
      let log = [];
      if (fs.existsSync(CRASH_LOG)) log = JSON.parse(fs.readFileSync(CRASH_LOG, 'utf8'));
      log.push(entry);
      if (log.length > 20) log = log.slice(-20);
      fs.writeFileSync(CRASH_LOG, JSON.stringify(log, null, 2));
    } catch(e) {}
    dataGapCount = 0; // Reset after logging
  }
}, 5000);

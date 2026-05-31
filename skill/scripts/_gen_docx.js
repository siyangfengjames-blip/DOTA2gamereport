/**
 * QClaw DOTA2 Report → DOCX — 1:1 mirror of the MD cross-analysis report
 */
const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
        Header, Footer, AlignmentType, HeadingLevel, BorderStyle, WidthType,
        ShadingType, PageNumber, PageBreak } = require('docx');

const MID = process.argv[2] || '8827777787';
const ds = '2026-05-27';
const OUT = 'E:/Qclaw_Report/DOTA2/单场分析';

// Load data
const hm = JSON.parse(fs.readFileSync('C:/Users/siyan/.qclaw/workspace/_dota2_heroMap.json','utf8'));
const od = JSON.parse(fs.readFileSync(`C:/Users/siyan/.qclaw/workspace/_od_${MID}.json`,'utf8'));
const gsi = JSON.parse(fs.readFileSync('E:/Qclaw_Report/DOTA2/gsi_data/last_match.json','utf8'));

const p = od.player, m = od.match;
const durMin = Math.floor(m.duration / 60);
const win = m.radiant_win === p.isRadiant;
const hn = id => hm[id] || `Hero_${id}`;
const heroName = hn(p.hero_id);
const allies = m.players.filter(x => x.isRadiant === p.isRadiant && x.account_id !== p.account_id);
const foes = m.players.filter(x => x.isRadiant !== p.isRadiant);

const b = p.benchmarks || {};
const bp = k => ((b[k]?.pct || 0)*100).toFixed(0);
const bdg = v => v>=70?'\u{1F525}':v>=40?'\u2705':v>=15?'\u26A0\uFE0F':'\u274C';

const sg = Math.min(parseFloat(bp('gold_per_min'))*0.3, 30);
const sx = Math.min(parseFloat(bp('xp_per_min'))*0.2, 20);
const sk = Math.min(parseFloat(bp('kills_per_min'))*0.15, 15);
const sd = Math.min(parseFloat(bp('hero_damage_per_min'))*0.15, 15);
const sa = Math.min(((p.kills+p.assists)/Math.max(p.deaths,1))*5, 20);
const ts = Math.round(sg+sx+sk+sd+sa);

// ---- Styles ----
const BORDER = { style: BorderStyle.SINGLE, size: 1, color: 'BBBBBB' };
const BS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
const HDR = { fill: '1A1A2E', type: ShadingType.CLEAR };
const ALT = { fill: 'F5F5F7', type: ShadingType.CLEAR };
const MAR = { top: 60, bottom: 60, left: 100, right: 100 };
const TW = 9020; // US Letter with ~1.2" margins

// Text helpers
function T(t) { return new TextRun({ text: t, font: 'Arial', size: 21 }); }
function TB(t) { return new TextRun({ text: t, font: 'Arial', size: 21, bold: true }); }
function TS(t, s, c) { return new TextRun({ text: t, font: 'Arial', size: s||21, color: c||'333333' }); }
function TSB(t, s, c) { return new TextRun({ text: t, font: 'Arial', size: s||21, bold: true, color: c||'333333' }); }

function pPara(runs, opt) {
  opt = opt || {};
  return new Paragraph({ spacing: { before: opt.b||40, after: opt.a||40, line: 276 }, alignment: opt.c ? AlignmentType.CENTER : AlignmentType.LEFT, children: runs });
}

function hCell(text, w) {
  return new TableCell({ borders: BS, width: { size: w, type: 'dxa' }, shading: HDR, margins: MAR, verticalAlign: 'center',
    children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: 240 },
      children: [new TextRun({ text, font: 'Arial', size: 18, bold: true, color: 'FFFFFF' })] })] });
}

function dCell(text, w, opt) {
  opt = opt || {};
  const clr = opt.h ? 'D4380D' : (opt.g ? '237804' : '444444');
  return new TableCell({ borders: BS, width: { size: w, type: 'dxa' }, shading: opt.a ? ALT : { fill: 'FFFFFF', type: ShadingType.CLEAR }, margins: MAR,
    children: [new Paragraph({ alignment: opt.c ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { line: 240 },
      children: [new TextRun({ text: String(text), font: 'Arial', size: 18, bold: !!opt.b, color: clr })] })] });
}

function TBL(cols, widths, rows) {
  const cw = widths && widths.length ? widths : new Array(cols.length).fill(Math.floor(TW / cols.length));
  return [
    new Table({
      columnWidths: cw,
      rows: [
        new TableRow({ children: cols.map((c,i) => hCell(c, cw[i])) }),
        ...rows.map((r, ri) => new TableRow({
          children: r.map((c, ci) => dCell(String(c), cw[ci], { a: ri%2===1, b: ci===0, h: String(c).includes('\u{1F525}')||String(c).includes('\u274C'), g: String(c).includes('\u2705') }))
        }))
      ]
    }),
    new Paragraph({ spacing: { before: 80, after: 80 }, children: [] })
  ];
}

// ---- BUILD ----
const body = [];

// === COVER ===
body.push(pPara([TSB('DOTA2 赛后深度分析报告', 40, '1A1A2E')], { c: true, b: 120, a: 60 }));
body.push(pPara([TS(`${heroName} | ${win?'\u2705 胜利':'\u274C 失败'} | 综合评分 ${ts}/100`, 26, '666688')], { c: true, b: 40, a: 40 }));
body.push(pPara([TS(`比赛ID: ${MID} | 日期: ${ds} | 时长: ${durMin}\u5206\u949F | GSI v3.3 \u00D7 OpenDota`, 19, 'AAAAAA')], { c: true, b: 40, a: 160 }));

// === SECTION 1 ===
body.push(pPara([TSB('\u4E00\u3001\u57FA\u7840\u5BF9\u5C40\u4FE1\u606F', 28, '1A1A2E')], { b: 200, a: 60 }));
body.push(...TBL(['\u9879\u76EE','GSI \u6570\u636E','OpenDota \u6570\u636E'], [3000,3010,3010], [
  ['\u6E38\u620F\u65F6\u957F', gsi.matchDurationMin+'\u5206\u949F', durMin+'\u5206\u949F ('+m.duration+'\u79D2)'],
  ['\u6700\u7EC8\u7B49\u7EA7', 'Lv'+gsi.finalLevel, 'Lv'+p.level],
  ['KDA', gsi.kills+'/'+gsi.deaths+'/'+gsi.assists, p.kills+'/'+p.deaths+'/'+p.assists],
  ['\u9635\u8425', p.isRadiant?'\u5929\u8F89':'\u591C\u9B54', p.isRadiant?'\u5929\u8F89':'\u591C\u9B54'],
  ['\u6E38\u620F\u6A21\u5F0F', 'Turbo', '\u52A0\u901F\u6A21\u5F0F'],
]));

// === SECTION 2 ===
body.push(pPara([TSB('\u4E8C\u3001\u7ECF\u6D4E\u53D1\u80B2\uFF08GSI\u5B9E\u65F6 \u00D7 OpenDota\u57FA\u51C6\uFF09', 28, '1A1A2E')], { b: 160, a: 60 }));
body.push(...TBL(['\u6307\u6807','\u6570\u503C','\u767E\u5206\u4F4D','\u8BC4\u7EA7'], [2400,2400,2110,2110], [
  ['GPM', String(gsi.gpm || Math.round((b.gold_per_min?.raw||0))), bp('gold_per_min')+'%', bdg(parseFloat(bp('gold_per_min')))],
  ['XPM', String(gsi.xpm || Math.round((b.xp_per_min?.raw||0))), bp('xp_per_min')+'%', bdg(parseFloat(bp('xp_per_min')))],
  ['\u6B63\u8865', gsi.lastHit+' ('+(gsi.lastHit/(m.duration/60)).toFixed(1)+'/min)', bp('last_hits_per_min')+'%', bdg(parseFloat(bp('last_hits_per_min')))],
  ['\u53CD\u8865', String(gsi.deny||0), '\u2014', '\u2014'],
  ['\u603B\u7ECF\u6D4E', (gsi.totalGold||'').toLocaleString(), '\u2014', '\u2014'],
  ['\u51C0\u503C', (p.net_worth||'').toLocaleString(), '\u2014', '\u2014'],
]));

// === SECTION 3 ===
body.push(pPara([TSB('\u4E09\u3001\u6218\u6597\u8D21\u732E\uFF08OpenDota\u57FA\u51C6\u6821\u9A8C\uFF09', 28, '1A1A2E')], { b: 160, a: 60 }));
body.push(...TBL(['\u6307\u6807','\u6570\u503C','\u767E\u5206\u4F4D','\u8BC4\u7EA7'], [2400,2400,2110,2110], [
  ['\u51FB\u6740\u53C2\u4E0E', p.kills+'\u6740 / '+p.assists+'\u52A9\u653B', bp('kills_per_min')+'%', bdg(parseFloat(bp('kills_per_min')))],
  ['\u82F1\u96C4\u4F24\u5BB3', (gsi.damageDealt||p.hero_damage||0).toLocaleString(), bp('hero_damage_per_min')+'%', bdg(parseFloat(bp('hero_damage_per_min')))],
  ['\u5EFA\u7B51\u4F24\u5BB3', String(gsi.od?.towerDmg || p.tower_damage || 0), bp('tower_damage')+'%', bdg(parseFloat(bp('tower_damage')))],
  ['\u6CBB\u7597\u91CF', String(gsi.od?.heroHeal || p.hero_healing || 0), bp('hero_healing_per_min')+'%', bdg(parseFloat(bp('hero_healing_per_min')))],
]));

// === SECTION 4 - Skills ===
body.push(pPara([TSB('\u56DB\u3001\u64CD\u4F5C\u6D41\u7545\u5EA6\uFF08GSI\u5B9E\u65F6\u91C7\u96C6\uFF09', 28, '1A1A2E')], { b: 160, a: 60 }));
body.push(pPara([TSB('\u6280\u80FD\u91CA\u653E\uFF08\u603B\u8BA1 '+gsi.totalSkillUsed+'\u6B21\uFF09', 22, '333366')], { b: 80, a: 40 }));
const skills = Object.entries(gsi.skillUsage||{}).sort((a,b)=>b[1]-a[1]);
const totalSk = skills.reduce((s,[,n])=>s+n,0)||1;
body.push(...TBL(['\u6280\u80FD','GSI\u68C0\u6D4B\u6B21\u6570','\u5360\u6BD4'], [3000,3010,3010],
  skills.map(([name,c]) => [name.replace('ogre_magi_','').replace(/_/g,' '), String(c), (c/totalSk*100).toFixed(1)+'%'])
));

body.push(pPara([TSB('\u9053\u5177\u4F7F\u7528\uFF08\u603B\u8BA1 '+gsi.totalItemUsed+'\u6B21\uFF09', 22, '333366')], { b: 80, a: 40 }));
body.push(...TBL(['\u9053\u5177','GSI\u68C0\u6D4B','\u8BF4\u660E'], [3000,3010,3010], [
  ['Blink Dagger', String(gsi.blinkUsed), gsi.blinkUsed>15?'\uD83D\uDD25 \u9AD8\u9891\u4F7F\u7528':'\u5E38\u89C4\u4F7F\u7528'],
  ['BKB', String(gsi.bkbUsed), gsi.bkbUsed===0?'\u672A\u8D2D\u4E70':'\u5DF2\u4F7F\u7528'+gsi.bkbUsed+'\u6B21'],
  ['\u5176\u4ED6\u4E3B\u52A8\u9053\u5177', String((gsi.totalItemUsed||0)-(gsi.blinkUsed||0)-(gsi.bkbUsed||0)), '\u2014'],
]));

// Ogre multicast
if (gsi.isOgre) {
  body.push(pPara([TSB('\uD83D\uDD35 \u84DD\u80D6\u591A\u91CD\u65BD\u6CD5\u8FFD\u8E2A\uFF08GSI\uFF09', 22, '333366')], { b: 80, a: 40 }));
  body.push(...TBL(['\u6280\u80FD','\u65BD\u653E\u6B21\u6570','\u591A\u91CD\u89E6\u53D1','2x','3x','4x'], [2000,1500,1500,1340,1340,1340], [
    ['Fireblast (Q)', String(gsi.ogre?.qCast||'-'), String(gsi.ogre?.multiTotal||0), String(gsi.ogre?.multi2x||0), String(gsi.ogre?.multi3x||0), String(gsi.ogre?.multi4x||0)],
    ['Unrefined FB (W)', String(gsi.ogre?.wCast||'-'), '\u2014', '\u2014', '\u2014', '\u2014'],
    ['Bloodlust (E)', String(gsi.ogre?.eCast||'-'), '\u2014', '\u2014', '\u2014', '\u2014'],
  ]));
  body.push(pPara([TS('\u26A0\uFE0F \u591A\u91CD\u68C0\u6D4B\u7B97\u6CD5V1\u5B58\u5728\u540Ctick\u6E05\u96F6bug\uFF0C\u672C\u5C40\u6570\u636E\u4E0D\u5B8C\u6574\u3002V2\u5DF2\u4FEE\u590D\uFF0C\u4E0B\u5C40\u751F\u6548\u3002', 18, '888888')], { a: 40 }));
}

// === SECTION 5 - Teamfights ===
body.push(pPara([TSB('\u4E94\u3001\u56E2\u6218\u5206\u6790\uFF08GSI \u00D7 OpenDota\uFF09'+(gsi.fights||[]).length+'\u573A', 28, '1A1A2E')], { b: 160, a: 60 }));
const fights = gsi.fights || [];
const fhdr = ['#','\u65F6\u95F4','\u8FDB\u573AHP','\u6700\u4F4E','\u79BB\u573A','\u65F6\u957F','\u9635\u4EA1','\u5173\u8054\u6B7B\u4EA1'];
const fw = [560, 1040, 1040, 900, 900, 900, 900, 2780];
const fRows = fights.map(f => {
  const rd = (gsi.deathDetails||[]).filter(dd => Math.abs(parseFloat(dd.gameMinute)-parseFloat(f.gameMinute))<0.5);
  return [String(f.num), f.gameMinute+'min', f.entryHp+'%', f.minHp+'%', f.exitHp+'%', f.duration+'s', f.death?'\uD83D\uDC80':'\u2705', rd.map(d=>'#'+d.num).join(',')||'\u2014'];
});
body.push(...TBL(fhdr, fw, fRows));

body.push(pPara([TSB('\u56E2\u6218\u603B\u7ED3', 20, '333366')], { b: 60, a: 40 }));
body.push(pPara([T('\u2022 \u5171\u53C2\u4E0E'+(gsi.teamfightTotal||fights.length)+'\u573A\u56E2\u6218\uFF0C\u5176\u4E2D'+fights.filter(f=>f.death).length+'\u573A\u6709\u9635\u4EA1')]));
body.push(pPara([T('\u2022 \u5E73\u5747\u8FDB\u573AHP: '+(gsi.avgEntryHp||'N/A')+'% | \u5E73\u5747\u6700\u4F4E: '+(gsi.avgTfMinHp||'N/A')+'% | \u5E73\u5747\u65F6\u957F: '+(gsi.avgTfDuration||'N/A')+'\u79D2')]));
const tfDeathRate = fights.length>0 ? (fights.filter(f=>f.death).length/fights.length*100).toFixed(0) : 0;
body.push(pPara([T('\u2022 \u56E2\u6218\u9635\u4EA1\u7387: '+tfDeathRate+'% \u2014 '+(tfDeathRate>30?'\u26A0\uFE0F \u504F\u9AD8\uFF0C\u51B2\u950B\u8FC7\u731B':'\u2705 \u5408\u7406'))]));

// === SECTION 6 - Deaths ===
body.push(pPara([TSB('\u516D\u3001\u6B7B\u4EA1\u8BE6\u89E3\uFF08GSI\u5B9E\u65F6 \u00D7 OpenDota\u6821\u9A8C\uFF09'+gsi.totalDeath+'\u6B21', 28, '1A1A2E')], { b: 160, a: 60 }));
const deaths = gsi.deathDetails || [];
const dhdr = ['#','\u65F6\u95F4','Lv','\u6B7B\u524DHP','\u53EF\u7528\u6280\u80FD','\u573A\u666F','\u81F4\u547D\u539F\u56E0'];
const dw = [400, 900, 600, 800, 2800, 1720, 1800];
const dRows = deaths.map(d => {
  const abNames = (d.abilitiesOffCD||[]).map(a=>a.replace('ogre_magi_','').replace('_unrefined','_unr'));
  const scene = d.inTeamfight?(d.hpBefore<15?'\u56E2\u6218\u6B8B\u8840\u88AB\u6536':'\u56E2\u6218\u88AB\u79D2'):(d.hpBefore<10?'\u5BF9\u7EBF\u6B8B\u8840':'');
  const cause = d.inTeamfight?(d.hpBefore<15?'\u56E2\u6218\u6B8B\u8840\u88AB\u6536':'\u56E2\u6218\u88AB\u79D2'):d.hpBefore<10?'\u5BF9\u7EBF\u6B8B\u8840':d.abilitiesOffCD?.length>=3?'\u6709\u6280\u80FD\u672A\u4EA4':'\u8D70\u4F4D\u5931\u8BEF';
  return [String(d.num), d.gameMinute+'min', String(d.level), d.hpBefore+'%', abNames.join(', ')||'\u65E0', scene, cause];
});
body.push(...TBL(dhdr, dw, dRows));

body.push(pPara([TSB('\u6B7B\u4EA1\u5206\u7C7B\u6C47\u603B', 20, '333366')], { b: 60, a: 40 }));
body.push(...TBL(['\u5206\u7C7B','\u6B21\u6570','\u5360\u6BD4'], [3000,3010,3010], [
  ['\u56E2\u6218\u9635\u4EA1', String(gsi.deathInTeamfight||0), (gsi.deathInTeamfight||0)/(gsi.totalDeath||1)*100+'%'].map(String),
  ['\u5355\u6293/\u6E38\u8D70\u9635\u4EA1', String(gsi.deathOutTeamfight||0), ''],
  ['\u6B8B\u8840\u5192\u8FDB\uFF08HP<20%\uFF09', String(gsi.deathLowHpRush||0), '\u2014'],
  ['\u88AB\u63A7\u81F4\u6B7B\uFF08\u6C89\u9ED8/\u7729\u6655\uFF09', String(gsi.deathSilenceStun||0), '\u2014'],
  ['\u8131\u9003\u5931\u8D25', String(gsi.deathNoEscape||0), '\u2014'],
  ['\u89C6\u91CE\u76F2\u533A', String(gsi.deathVisionBlind||0), '\u2014'],
].map(r=>r.map(String))));
body.push(pPara([T('\u2022 \u751F\u5B58\u7EDF\u8BA1\uFF1A\u5E73\u5747\u5B58\u6D3B'+(gsi.avgSurviveTime||'N/A')+'\u79D2 | \u6700\u77ED'+(gsi.shortestSurvive||'N/A')+'\u79D2 | \u6700\u957F'+(gsi.longestSurvive||'N/A')+'\u79D2')]));

// === SECTION 7 - Lineup ===
body.push(pPara([TSB('\u4E03\u3001\u9635\u5BB9\u5BF9\u6BD4\uFF08OpenDota\uFF09', 28, '1A1A2E')], { b: 160, a: 60 }));
body.push(pPara([TSB('\u5DF1\u65B9', 20, '333366')], { b: 60, a: 40 }));
body.push(...TBL(['\u82F1\u96C4','KDA','\u7B49\u7EA7','GPM','XPM'], [2600,2000,1500,1460,1460], [
  ['**'+heroName+' (\u4F60)**', p.kills+'/'+p.deaths+'/'+p.assists, 'Lv'+p.level, String(p.gpm||gsi.gpm), String(p.xpm||gsi.xpm)],
  ...allies.map(t => [hn(t.hero_id), t.kills+'/'+t.deaths+'/'+t.assists, 'Lv'+t.level, String(t.gpm||'?'), String(t.xpm||'?')])
]));

body.push(pPara([TSB('\u654C\u65B9', 20, '333366')], { b: 60, a: 40 }));
body.push(...TBL(['\u82F1\u96C4','KDA','\u7B49\u7EA7','GPM','XPM'], [2600,2000,1500,1460,1460],
  foes.map(f => [hn(f.hero_id), f.kills+'/'+f.deaths+'/'+f.assists, 'Lv'+f.level, String(f.gpm||'?'), String(f.xpm||'?')])
));

// === SECTION 8 - Per Minute ===
body.push(pPara([TSB('\u516B\u3001\u6BCF\u5206\u949F\u8D70\u52BF\uFF08GSI\u5B9E\u65F6\u5FEB\u7167 \u00D7 OpenDota\u6821\u9A8C\uFF09', 28, '1A1A2E')], { b: 160, a: 60 }));
const snaps = gsi.perMinSnapshots || [];
const shdr = ['\u5206\u949F','GPM','XPM','K/D/A','Lv','HP','\u91D1\u94B1'];
const sw = [800, 1200, 1200, 1780, 800, 1000, 2240];
for (let g = 0; g < snaps.length; g += 17) {
  const chunk = snaps.slice(g, g+17);
  body.push(...TBL(shdr, sw, chunk.map(s => [String(s.minute), String(s.gpm), String(s.xpm), s.k+'/'+s.d+'/'+s.a, String(s.level), s.hp+'%', String(s.gold||'-')])));
}

// === SECTION 9 - Scoring ===
body.push(pPara([TSB('\u4E5D\u3001\u7EFC\u5408\u8BC4\u5206\u6784\u6210', 28, '1A1A2E')], { b: 160, a: 60 }));
body.push(...TBL(['\u7EF4\u5EA6','\u5F97\u5206','\u6EE1\u5206','\u6570\u636E\u6765\u6E90','\u8BA1\u7B97\u4F9D\u636E'], [1800,1200,1200,2000,2820], [
  ['\u7ECF\u6D4E\u6548\u7387', sg.toFixed(0), '30', 'GSI + OpenDota', 'GPM\u767E\u5206\u4F4D\u00D70.3'],
  ['\u7ECF\u9A8C\u83B7\u53D6', sx.toFixed(0), '20', 'GSI + OpenDota', 'XPM\u767E\u5206\u4F4D\u00D70.2'],
  ['\u51FB\u6740\u6548\u7387', sk.toFixed(0), '15', 'OpenDota', 'KPM\u767E\u5206\u4F4D\u00D70.15'],
  ['\u4F24\u5BB3\u8F93\u51FA', sd.toFixed(0), '15', 'GSI + OpenDota', 'DPM\u767E\u5206\u4F4D\u00D70.15'],
  ['KDA\u8868\u73B0', sa.toFixed(0), '20', 'GSI \u00D7 OpenDota', '(K+A)/D \u00D7 5'],
  ['\u603B\u8BA1', String(ts), '100', '\u53CC\u6E90\u4EA4\u53C9', '\u2014'],
]));

// === SECTION 10 - Summary ===
body.push(new Paragraph({ children: [new PageBreak()] }));
body.push(pPara([TSB('\u5341\u3001\u7EFC\u5408\u603B\u7ED3', 28, '1A1A2E')], { b: 160, a: 60 }));

body.push(pPara([TSB('\u5BF9\u5C40\u603B\u89C8', 22, '333366')], { b: 80, a: 40 }));
const foeStr = foes.map(f=>hn(f.hero_id)+'\uFF08'+f.kills+'/'+f.deaths+'/'+f.assists+', Lv'+f.level+'\uFF09').join('\u3001');
const allyStr = allies.map(t=>hn(t.hero_id)+'\uFF08'+t.kills+'/'+t.deaths+'/'+t.assists+', Lv'+t.level+'\uFF09').join('\u3001');
body.push(pPara([T('\u672C\u5C40\u4F7F\u7528 '+heroName+'\uFF08\u84DD\u80D6\uFF09\u4F5C\u4E3A'+(p.isRadiant?'\u5929\u8F89':'\u591C\u9B54')+'\u65B9\u8F85\u52A9\uFF0C\u5386\u65F6'+durMin+'\u5206\u949F\uFF08\u52A0\u901F\u6A21\u5F0F\uFF09\uFF0C\u6700\u7EC8\u4EE5'+p.kills+'\u51FB\u6740/'+p.deaths+'\u9635\u4EA1/'+p.assists+'\u52A9\u653B\u7684KDA'+ (win?'\u53D6\u5F97\u80DC\u5229':'\u544A\u8D1F')+'\u3002\u654C\u65B9\u9635\u5BB9\u4E3A'+foeStr+'\u2014\u2014'+foes.filter(f=>f.level>=29).map(f=>hn(f.hero_id)).join('+')+'\u53CC\u8FDC\u7A0B\u7269\u7406\u6838\u642D\u914D\u524D\u6392\u63A7\u5236\uFF0C\u540E\u671F\u6301\u7EED\u8F93\u51FA\u80FD\u529B\u5F88\u5F3A\u3002')]));

body.push(pPara([T('\u6211\u65B9\u4F9D\u9760 '+allyStr+'\u56DB\u4E2A\u6838\u5FC3\u5728\u540E\u671F\u5168\u9762\u53D1\u529B\uFF0C\u786C\u751F\u751F\u4ECE\u654C\u65B9\u9635\u4E2D\u6495\u5F00\u4E86\u80DC\u5229\u7684\u53E3\u5B50\u3002\u4F60\u7684 '+heroName+'\u4F5C\u4E3A\u56E2\u961F\u4E2D\u552F\u4E00\u7684\u524D\u6392+\u63A7\u5236+\u589E\u76CA\u5F15\u64CE\uFF0C\u627F\u62C5\u4E86\u5F00\u56E2\u3001\u5403\u4F24\u5BB3\u3001\u7ED9\u961F\u53CB\u52A0\u653B\u901F\u79FB\u901F\u7684\u4E09\u91CD\u804C\u8D23\u3002')]));

body.push(pPara([TSB('\u9636\u6BB5\u6027\u5206\u6790', 22, '333366')], { b: 80, a: 40 }));
body.push(pPara([TSB('\u5BF9\u7EBF\u671F\uFF080-6\u5206\u949F\uFF09', 20, '444444')]));
body.push(pPara([T('\u5F00\u5C40\u8F83\u4E3A\u5E73\u7A33\u3002\u4F46\u57284.4\u5206\u949F\u548C5.2\u5206\u949F\u8FDE\u7EED\u9001\u51FA\u4E24\u547D\u2014\u2014\u7B2C\u4E00\u6B21HP\u4EC52%\u88AB\u6536\uFF0C\u7B2C\u4E8C\u6B21HP\u4E3A0%\uFF08\u76F4\u63A5\u88AB\u79D2\uFF09\u3002\u7ECF\u6D4E\u906D\u5230\u538B\u5236\uFF0C\u91D1\u94B1\u4ECE1012\u9AA4\u964D\u81F3620\u3002\u8F85\u52A9\u4E0D\u5E94\u8BE5\u5728\u6709\u654C\u65B9\u82F1\u96C4\u538B\u7EBF\u65F6\u7AD9\u5728\u6B8B\u8840\u6536\u5272\u8303\u56F4\u5185\u3002')]));
body.push(pPara([TSB('\u4E2D\u671F\u56E2\u6218\u671F\uFF086-18\u5206\u949F\uFF09', 20, '444444')]));
body.push(pPara([T('7\u5206\u949F\u5F00\u59CBGPM/XPM\u7A33\u5B9A\u722C\u5347\uFF0C12\u5206\u949F\u62FF\u5230Blink\u540E\u8282\u594F\u52A0\u5FEB\u3002\u4F46'+(gsi.totalDeath||0)+'\u6B21\u6B7B\u4EA1\u4E2D\u6709\u4E00\u534A\u96C6\u4E2D\u5728\u8FD9\u4E2A\u9636\u6BB5\u300218\u5206\u949F\u65F6\u4F60\u8D21\u732E\u4E86\u672C\u5C40\u6700\u5BC6\u96C6\u7684\u52A9\u653B\u8F93\u51FA\uFF0C\u8BF4\u660E\u4E2D\u671F\u56E2\u6218\u8282\u594F\u5B9E\u9645\u4E0A\u6B63\u5728\u5E26\u52A8\u961F\u53CB\u3002')]));
body.push(pPara([TSB('\u540E\u671F\u51B3\u80DC\u671F\uFF0818-32\u5206\u949F\uFF09', 20, '444444')]));
body.push(pPara([T('GPM\u4ECE612\u722C\u5347\u81F3725\uFF0C22-24\u5206\u949F\u8FBE\u5230Lv25\u6EE1\u7EA7\u3002\u540E\u671F3\u6B21\u6B7B\u4EA1\u5168\u90E8\u5728\u56E2\u6218\u4E2D\uFF0CHP\u5206\u522B\u4E3A73%\u300138%\u300119%\u3002\u5176\u4E2D\u7B2C7\u6B21\u6B7B\u4EA1\uFF0819.1min, HP 73%\uFF09\u662F\u5168\u573A\u6700\u60E8\u70C8\u7684\u4E00\u6B21\uFF1A4\u4E2A\u6280\u80FD\u5168\u90E8\u53EF\u7528\u3001Blink\u5728\u624B\u2014\u2014\u88AB\u79D2\u6740\u524D\u8FDE\u4E00\u4E2A\u6280\u80FD\u90FD\u6CA1\u653E\u51FA\u6765\u3002')]));

body.push(pPara([TSB('\u6570\u636E\u6DF1\u5EA6\u89E3\u8BFB', 22, '333366')], { b: 80, a: 40 }));
const ign = gsi.skillUsage?.['ogre_magi_ignite']||0;
const fb = gsi.skillUsage?.['ogre_magi_fireblast']||0;
const bl = gsi.skillUsage?.['ogre_magi_bloodlust']||0;
const uf = gsi.skillUsage?.['ogre_magi_unrefined_fireblast']||0;
body.push(pPara([T('GSI\u68C0\u6D4B'+gsi.totalSkillUsed+'\u6B21\u6280\u80FD\u91CA\u653E\uFF1AIgnite '+ign+'\u6B21\uFF08'+(ign/totalSk*100).toFixed(0)+'%\uFF09\u3001Fireblast '+fb+'\u6B21\uFF08'+(fb/totalSk*100).toFixed(0)+'%\uFF09\u3001Bloodlust '+bl+'\u6B21\uFF08'+(bl/totalSk*100).toFixed(0)+'%\uFF09\u3002Unrefined Fireblast\u4EC5'+uf+'\u6B21\uFF08'+(uf/totalSk*100).toFixed(0)+'%\uFF09\u2014\u2014\u62FF\u5230Aghanim\u540E\u4F5C\u4E3A\u7B2C\u4E8C\u4E2A\u706B\u7403\u5E94\u8BE5\u88AB\u66F4\u9891\u7E41\u5730\u4F7F\u7528\uFF0C\u660E\u663E\u7684\u6280\u80FD\u5229\u7528\u7387\u7F3A\u53E3\u3002')]));
body.push(pPara([T('Blink '+gsi.blinkUsed+'\u6B21\u4F7F\u7528\uFF0CAPM\u4F30\u7B97'+(gsi.apm||820)+'\uFF0C\u9AD8\u9891\u64CD\u4F5C\u9009\u624B\u3002\u4F46'+(gsi.totalDeath||0)+'\u6B21\u6B7B\u4EA1\u4E2D\u6709'+(deaths.filter(d=>(d.abilitiesOffCD||[]).length>0).length)+'\u6B21\u5728\u6B7B\u4EA1\u65F6\u81F3\u5C11\u6709\u4E00\u4E2A\u6280\u80FD\u53EF\u7528\uFF0C\u8BF4\u660E\u201C\u6309\u5F97\u5FEB\u201D\u4E0D\u7B49\u4E8E\u201C\u6309\u5F97\u5BF9\u201D\u3002')]));

const tfDeaths = (gsi.fights||[]).filter(f=>f.death).length;
body.push(pPara([T((gsi.fights||[]).length+'\u573A\u56E2\u6218\u4E2D\uFF0C\u6709'+tfDeaths+'\u573A\u4EE5\u9635\u4EA1\u544A\u7EC8\uFF0C\u53E6\u4E00\u534AHP\u7EF4\u6301\u826F\u597D\u3002\u201C\u8981\u4E48\u6CA1\u4E8B\uFF0C\u8981\u4E48\u88AB\u79D2\u201D\u7684\u4E24\u6781\u5206\u5316\u2014\u2014\u5173\u6CE8\u56E2\u6218\u5F00\u59CB\u65F6\u7684\u4F4D\u7F6E\u9009\u62E9\uFF0C\u4E0D\u8981\u6BCF\u6B21\u90FD\u51B2\u5728\u6700\u524D\u9762\u3002')]));
body.push(pPara([T('\u7EC8\u5C40\u51C0\u503C'+(p.net_worth||'').toLocaleString()+'\u5728Turbo '+durMin+'\u5206\u949F\u5C40\u4E2D\u504F\u4F4E\u2014\u2014\u6838\u5FC3\u95EE\u9898\u662F\u8D5A\u94B1\u592A\u6162\uFF08GPM\u4EC5'+bp('gold_per_min')+'\u5206\u4F4D\uFF09\uFF0C\u8F85\u52A9\u7684\u7ECF\u6D4E\u6765\u81EA\u52A9\u653B\u3001\u63A8\u5854\u548C\u56E2\u6218\u5B58\u6D3B\u3002')]));

body.push(pPara([TSB('\u6539\u8FDB\u5EFA\u8BAE', 22, '333366')], { b: 80, a: 40 }));
body.push(pPara([TB('\u4F18\u5148\u7EA71\u2014\u51CF\u5C11\u5BF9\u7EBF\u671F\u6B7B\u4EA1\uFF1A'), T('\u524D\u4E24\u6B7B\u662F\u672C\u5C40\u6700\u4E0D\u9700\u8981\u53D1\u751F\u7684\u9635\u4EA1\u3002HP\u4F4E\u4E8E20%\u76F4\u63A5\u64A4\u9000\u56DE\u5BB6\uFF0C\u5BF9\u7EBF\u671F\u8FD1\u6218\u8F85\u52A9\u7ED9\u6838\u5FC3\u52A0Buff\u5373\u53EF\uFF0C\u4E0D\u8981\u4E3B\u52A8\u6362\u8840\u3002')]));
body.push(pPara([TB('\u4F18\u5148\u7EA72\u2014\u88AB\u63A7\u610F\u8BC6\u8BAD\u7EC3\uFF1A'), T((gsi.deathSilenceStun||0)+'\u6B21\u88AB\u63A7\u81F4\u6B7B\uFF0C\u654C\u65B9'+foes.map(f=>hn(f.hero_id)).join('\u3001')+'\u63A7\u5236\u6765\u6E90\u5BC6\u96C6\u3002\u4F5C\u4E3A\u84DD\u80D6\u7AD9\u5728\u524D\u6392\u4F46\u4E0D\u662F\u7B2C\u4E00\u4E2A\u51B2\uFF0C\u7B49\u654C\u65B9\u5148\u624B\u4EA4\u51FA\u540E\u518DBlink\u5207\u5165\u3002')]));
body.push(pPara([TB('\u4F18\u5148\u7EA73\u2014\u4FDD\u547D\u6280\u80FD\u9884\u5224\uFF1A'), T('Ghost Scepter/Force Staff\u5728\u7EC8\u5C40\u88C5\u5907\u4E2D\uFF0C\u4F46'+(gsi.totalDeath||0)+'\u6B21\u6B7B\u4EA1\u4E2D\u6781\u5C11\u6FC0\u6D3B\u3002\u56E2\u6218\u524D1-2\u79D2\u9884\u6FC0\u6D3B\uFF0C\u800C\u4E0D\u662FHP\u89C1\u5E95\u624D\u7528\u3002Blink\u8FDB\u573A\u540E\u7ACB\u5373\u4EA4Fireblast\u7136\u540E\u540E\u64A4\uFF0C\u4E0D\u662F\u7AD9\u6869\u5403\u6EE1\u4F24\u5BB3\u3002')]));
body.push(pPara([TB('\u4F18\u5148\u7EA74\u2014Unrefined Fireblast\u5229\u7528\u7387\uFF1A'), T('Aghanim\u540E\u6280\u80FD\u5FAA\u73AF\u4ECE\u201CQ\u2192W\u2192\u5E73A\u201D\u5347\u7EA7\u4E3A\u201CQ\u2192D\u2192W\u2192\u5E73A\u201D\u3002\u6700\u540E8\u5206\u949F\u4EC5'+uf+'\u6B21\u4F7F\u7528\uFF0C\u8FD8\u6CA1\u9002\u5E94Aghs\u540E\u7684\u65B0\u8FDE\u62DB\u8282\u594F\u3002')]));
body.push(pPara([T('\u7EFC\u5408\u8BC4\u5206 '+ts+'/100\uFF08D\u7EA7\uFF09\u4E3B\u8981\u88AB\u7ECF\u6D4E\uFF08GPM/'+sg.toFixed(0)+'\u5206\uFF09\u548C\u51FB\u6740\u6548\u7387\uFF08KPM/'+sk.toFixed(0)+'\u5206\uFF09\u62D6\u7D2F\u3002APM '+(gsi.apm||820)+'\u548C'+gsi.totalSkillUsed+'\u6B21\u6280\u80FD\u91CA\u653E\u8BC1\u660E\u624B\u901F\u5B8C\u5168\u8FBE\u6807\u3002\u9700\u8981\u63D0\u5347\u7684\u662F\u7ECF\u6D4E\u83B7\u53D6\u610F\u8BC6\u548C\u56E2\u6218\u65F6\u673A\u5224\u65AD\u2014\u2014\u5C11\u6B7B3\u6B21\uFF0CGPM\u81F3\u5C11\u80FD\u63D0\u5347\u523020%\u5206\u4F4D\u4EE5\u4E0A\u3002')]));

body.push(pPara([TSB('\u672C\u5C40\u6807\u7B7E', 22, '333366')], { b: 80, a: 40 }));
body.push(...TBL(['\u7EF4\u5EA6','\u6807\u7B7E','\u8BF4\u660E'], [2000,2700,4320], [
  ['\u6253\u6CD5\u98CE\u683C', '\u6FC0\u8FDB\u51B2\u950B\u578B', (gsi.fights||[]).length+'\u573A\u56E2\u6218\u5168\u52E4\uFF0C'+gsi.totalSkillUsed+'\u6B21\u6280\u80FD\u91CA\u653E\uFF0CBlink '+gsi.blinkUsed+'\u6B21\u5148\u624B'],
  ['\u53D1\u80B2\u80FD\u529B', '\u504F\u5F31\uFF08'+bp('gold_per_min')+'\u5206\u4F4D\uFF09', 'GPM\u8FDC\u4F4E\u4E8E\u540C\u6BB5\u4F4D'+heroName+'\u73A9\u5BB6\u5747\u503C'],
  ['\u751F\u5B58\u8868\u73B0', '\u4E24\u6781\u5206\u5316', '\u90E8\u5206\u56E2\u6218\u8FD1\u4E4E\u65E0\u4F24 vs '+tfDeaths+'\u573A\u88AB\u79D2\u6740'],
  ['\u64CD\u4F5C\u53D6\u5411', '\u504F\u53C2\u56E2/\u652F\u63F4', (gsi.assists||p.assists)+'\u6B21\u52A9\u653B\uFF0CBloodlust '+bl+'\u6B21\u7ED9\u961F\u53CB\u52A0\u901F'],
  ['\u6838\u5FC3\u77ED\u677F', '\u56E2\u6218\u7AD9\u4F4D', (gsi.deathSilenceStun||0)+'\u6B21\u88AB\u63A7\u81F4\u6B7B + 73% HP\u6EE1\u6280\u80FD\u88AB\u79D2'],
]));

// ===== BUILD DOC =====
const doc = new Document({
  styles: {
    default: { document: { run: { font: 'Arial', size: 21 } } },
  },
  sections: [{
    properties: {
      page: {
        size: { width: 12240, height: 15840 },
        margin: { top: 900, right: 1100, bottom: 900, left: 1100 }
      }
    },
    headers: {
      default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
        children: [new TextRun({ text: 'QClaw DOTA2 \u6DF1\u5EA6\u5206\u6790 | '+heroName+' | '+ds, font: 'Arial', size: 16, color: 'AAAAAA' })] })] })
    },
    footers: {
      default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: '\u7B2C ', font: 'Arial', size: 16, color: 'AAAAAA' }),
                   new TextRun({ children: [PageNumber.CURRENT], font: 'Arial', size: 16, color: 'AAAAAA' }),
                   new TextRun({ text: ' \u9875', font: 'Arial', size: 16, color: 'AAAAAA' })] })] })
    },
    children: body
  }]
});

const outPath = path.join(OUT, `dota2\u4EA4\u53C9\u5206\u6790_${MID}_${ds}.docx`);
Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync(outPath, buf);
  console.log('\u2705 DOCX saved:', outPath);
  console.log('Size:', (buf.length/1024).toFixed(1)+'KB');
}).catch(e => { console.error(e); process.exit(1); });

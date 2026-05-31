---
name: dota2-report
description: DOTA2 赛后深度分析报告生成。GSI v3.5 实时采集 + OpenDota API 交叉验证，输出十大板块 MD 报告或 DOCX。触发词：DOTA2报告、赛后分析、dota2 report、单场分析、生成docx报告、出报告、打完、游戏结束。对战结束后自动触发。
---

# DOTA2 GSI v3.5 — 赛后分析系统

实时采集 + OpenDota 交叉验证，自动生成十板块分析报告。

## 快速开始

```bash
# 1. 启动服务
双击 启动GSI服务.bat

# 2. 进入 Dota 2 开始对局 → 数据自动采集

# 3. 赛后生成报告
node skill/scripts/_cross_report.js <match_id>
```

## 完整工作流

### Step 1：等待游戏结束
玩家说"打完了"后，检查 GSI 状态：`http://localhost:39122/debug`

### Step 2：触发终局存盘 + 拉取 OpenDota
```bash
curl -X POST http://localhost:39122/finalize
```
GSI 自动计算所有统计指标、拉取 OpenDota API 数据，写入 `gsi_data/last_match.json`

### Step 3：拉取完整 OpenDota 比赛数据
```bash
node _fetch_match.js <match_id>
```
拉取 10 人完整 KDA/装备/天赋/Benchmarks 百分位数据

### Step 4：生成报告
```bash
node skill/scripts/_cross_report.js <match_id>
```
输出十大板块 Markdown 报告

### 生成 DOCX（Word 文档）
```bash
node skill/scripts/_gen_docx.js <match_id>
```

## 报告十大板块

| # | 板块 | 数据来源 |
|---|------|----------|
| 1 | 基础信息 | GSI × OpenDota（时长/等级/KDA/阵营） |
| 2 | 经济发育 | GSI + OpenDota（GPM/XPM百分位+经济来源拆解） |
| 3 | 技能命中率 | GSI 实时（钩子/神箭/LSA 命中率） |
| 4 | 操作流畅度 | GSI 实时（技能分布/连招模式/施法节奏/大招利用率） |
| 5 | 团战分析 | GSI × OpenDota（HP曲线/团战经济差/进场离场HP） |
| 6 | 死亡详解 | GSI + OpenDota（CD状态/被控分类/伤害来源） |
| 7 | 阵容对比 | OpenDota（双方KDA/等级/GPM/XPM） |
| 8 | 每分钟走势 | GSI 快照（GPM/XPM/KDA/Lv/HP/金钱） |
| 9 | 六维评分 | 双源交叉（经济/经验/击杀/伤害/控制/KDA） |
| 10 | 综合总结 | 动态生成（阶段分析+深度解读+改进建议+本局标签） |

## 六维评分权重

| 维度 | 满分 | 依据 |
|------|:---:|------|
| 经济效率 | 25 | GPM 同段位百分位 × 0.25 |
| 经验获取 | 15 | XPM 同段位百分位 × 0.15 |
| 击杀效率 | 10 | KPM 同段位百分位 × 0.10 |
| 伤害输出 | 10 | DPM 同段位百分位 × 0.10 |
| 控制贡献 | 15 | 控制时长 / 游戏时长 × 15 |
| KDA 表现 | 25 | (K+A)/D × 5（封顶 25） |

## v3.5 新增功能

- 🏰 **塔/兵营/肉山时间线**（bitmask 解析 + OpenDota objectives）
- ☀️🌙 **昼夜死亡分布** — day vs night 统计
- 🗺️ **活动热力图** — positions[] 坐标聚合
- 💀 **死亡坐标记录** — 泉水/线上/野区/河道分类
- 👁️ **插眼追踪** — 真假眼购买冷却与放置
- 🛡️ **全局崩溃保护** — uncaughtException + crash.log
- ✅ 技能检测率 99%+（跨 tick 对比）
- ✅ 技能命中率追踪（LSA、钩子等）
- ✅ 蓝胖多重施法检测
- ✅ 团战 HP 波动检测（8%/2次）
- ✅ OpenDota 终局自动拉取 + 交叉验证
- ✅ 终局数据防清零（backup_state.json 三重保障）

## 查询接口

| 端点 | 说明 |
|------|------|
| `/` | 状态面板 |
| `/report` | 文本摘要 |
| `/fights` | 团战数据 |
| `/operations` | 操作统计 |
| `/debug` | 调试信息 |
| `/raw` | 原始 GSI 采样 |

详见 `skill/references/gsi-endpoints.md`

## 配置说明

GSI 配置文件 `gamestate_integration_qclaw.cfg`：
- 端口：39122
- 采样：1s 全数据
- 启用：hero / skills / items / player / map
- 关闭：buildings / draft / wearables（协议限制）

## 依赖

- Node.js ≥ 16
- Dota 2（已启用 GSI）
- 无需 npm install（纯内置模块）

## 约束

- 必须按顺序执行：finalize → fetch OpenDota → 生成报告
- 默认输出 MD，DOCX 按需生成
- OpenDota 限流时降级为 GSI 本地数据
- 阵容数据从 OpenDota 拉取，禁止手动填写

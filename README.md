# QClaw DOTA2 GSI v3.5

赛后数据分析专用 GSI 服务端，实时采集 + OpenDota 交叉验证，自动生成十板块 Markdown 报告。

## 文件说明

| 文件 | 功能 |
|------|------|
| `dota2_gsi_server.js` | GSI 核心服务端（Node.js） |
| `dota2_live_query.js` | 实时查询工具 |
| `启动GSI服务.bat` | Windows 一键启动脚本（双击运行） |
| `gamestate_integration_qclaw.cfg` | Dota 2 GSI 配置文件 |

## 安装步骤

### 1. 安装 GSI 配置

将 `gamestate_integration_qclaw.cfg` 复制到：

```
\SteamLibrary\steamapps\common\dota 2 beta\game\dota\cfg\gamestate_integration\
```

### 2. 启动 GSI 服务

双击 `启动GSI服务.bat`，窗口会保持打开显示 `v3.5 GSI server ON :39122`。

### 3. 进入 Dota 2

打开 Dota 2 客户端 → 开始对局 → 数据自动采集。

## 查询接口

| 端点 | 说明 |
|------|------|
| `http://localhost:39122/` | 状态面板 |
| `http://localhost:39122/report` | 文本摘要 |
| `http://localhost:39122/fights` | 团战数据 |
| `http://localhost:39122/operations` | 操作统计 |
| `http://localhost:39122/debug` | 调试信息 |
| `http://localhost:39122/raw` | 原始 GSI 采样 |

### 赛后保存

对局结束 30 秒自动触发 `/finalize`，数据保存到 `gsi_data/last_match.json`。

## v3.5 新增

- 🔥 **塔/兵营/肉山** 时间线追踪（bitmask 解析）
- 🔥 **昼夜死亡分布** — day vs night 死亡统计
- 🔥 **活动热力图** — positions[] 坐标聚合
- 🔥 **死亡坐标记录** — 泉水/线上/野区/河道分类
- 🔥 **插眼追踪** — 真假眼购买冷却与放置
- 🛡️ **全局崩溃保护** — uncaughtException + crash.log
- ✅ 技能检测率 99%+（跨 tick 状态对比）
- ✅ 技能命中率追踪（Lina LSA、屠夫钩子等）
- ✅ 蓝胖多重施法检测
- ✅ 团战 HP 波动检测（8%/2次阈值）
- ✅ OpenDota API 终局自动拉取 + 交叉验证
- ✅ 终局数据防清零（backup_state.json 三重保障）

## 数据输出

`gsi_data/last_match.json` 包含：

- 基础 KDA / GPM / XPM
- 技能使用明细（按技能名统计）
- 主动物品使用统计
- BKB / Blink 等关键道具使用
- 团战列表（进场/离场HP、时长、阵亡）
- 死亡复盘（可避免性判定）
- 塔/兵营/肉山事件
- 经济每分钟快照
- 插眼事件
- 技能命中率追踪

## 依赖

- Node.js ≥ 16
- Dota 2（已启用 GSI）
- 无需 npm install（纯内置模块）

## 注意事项

- 端口 39122 需未被占用
- 加速模式（Turbo）和普通模式均支持
- GSI 配置中 `heartbeat=30s`，对局结束 30 秒内数据落地
- OpenDota 数据在赛后数分钟内可获取，有时爬取延迟 10-30 分钟

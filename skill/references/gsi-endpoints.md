# GSI v3.4 Endpoints & Detection Logic

## HTTP API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | Status page (HTML) |
| GET | `/state` | Full game state JSON |
| GET | `/debug` | Counter diagnostics (skills/items/deaths/fights/_deCalls) |
| GET | `/raw` | Last raw GSI payload with ability sample |
| GET | `/report` | Summary report JSON |
| GET | `/fights` | Teamfight history JSON |
| GET | `/operations` | Operation count summary |
| POST | `/` | GSI data receiver (Dota 2 posts here) |
| POST | `/finalize` | Force match finalization and save |

## GSI Config

File: `D:\SteamLibrary\steamapps\common\dota 2 beta\game\dota\cfg\gamestate_integration\gamestate_integration_qclaw.cfg`

```
"QClaw DOTA2 GSI v3.0"
{
    "uri"           "http://localhost:39122/"
    "timeout"       "5.0"
    "buffer"        "0.1"
    "throttle"      "0.1"
    "heartbeat"     "30.0"
    "data"
    {
        "provider"      "1"
        "map"           "1"
        "player"        "1"
        "hero"          "1"
        "abilities"     "1"
        "items"         "1"
        "draft"         "0"
        "buildings"     "0"
        "wearables"     "0"
    }
}
```

## Key Detection Logic

| Feature | Method | Threshold |
|---------|--------|-----------|
| Skill use | cooldown 0→>0 transition | per tick |
| Item use | cooldown 0→>0 transition | per tick |
| Death | hero.alive true→false | per tick |
| Combat start | HP drop >10% in 1 tick | 10% delta |
| Combat end | no HP drop for 5 seconds | 5s calm period |
| Ogre multicast v2 | same skill cast within 1.5s | consecutive tracking |
| Per-minute snapshot | minute boundary crossing | every 60s |
| Position capture | hero.xpos/ypos | every tick |
| Stun tracking | hero.stunned + hero.hexed | every tick |
| Silence tracking | hero.silenced | every tick |
| Reaction time | stun/silence → item use delay | on BKB/Manta/Aeon use |
| Combat gold delta | gold before/after each fight | at combat start + end |
| Skill sequence | ability name + game time | on each skill cast |

## Data Files

| File | Content |
|------|---------|
| `gsi_data/last_match.json` | Finalized match data (full) |
| `gsi_data/backup_state.json` | Continuous backup (crash recovery) |
| `gsi_data/events.json` | Raw event log |

## Known Issues Fixed

1. ~~death detection: alive field int 0 vs boolean~~ → `alive === true || alive === 1`
2. ~~combat crash: prev.hero on null prevState~~ → `!prev || !prev.hero`
3. ~~ogre multicast: pendingWindow same-tick check~~ → v2 consecutive tracking
4. ~~POST handler: dual-catch syntax + conditional filter~~ → removed
5. ~~first-tick sync: game.kills never initialized~~ → first-tick copy from GSI
6. ~~combat end: entry HP comparison~~ → current HP comparison

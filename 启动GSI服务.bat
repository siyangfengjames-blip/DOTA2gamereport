@echo off
chcp 65001 >nul 2>&1
title QClaw DOTA2 GSI v3.0

echo =============================================
echo   QClaw DOTA2 GSI v3.0
echo   1s采样 | 内存存储 | 赛后自动OpenDota
echo =============================================
echo.

REM Kill old instances
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":39122"') do taskkill /F /PID %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000"') do taskkill /F /PID %%a >nul 2>&1

echo [OK] Starting GSI v3.0 on port 39122...
echo.
echo   *** DO NOT CLOSE THIS WINDOW ***
echo   Status: http://localhost:39122/
echo   Report: http://localhost:39122/report
echo.

set NODE_PATH=C:\Users\siyan\AppData\Roaming\QClaw\npm-global\node_modules
"D:\Program Files\QClaw\v0.2.22.518\resources\node\node.exe" "E:\Qclaw_Report\DOTA2\dota2_gsi_server.js"

echo.
echo Server stopped.
pause >nul

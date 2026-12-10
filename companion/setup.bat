@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo 需要 Node.js 18+。也可以先打开 preview\Aru_Fusion_Preview.html。
  pause
  exit /b 1
)
if "%~1"=="" (
  node aru-companion.mjs demo --open
) else (
  node aru-companion.mjs %*
)
pause

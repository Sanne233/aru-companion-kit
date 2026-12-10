@echo off
chcp 65001 >nul
cd /d "%~dp0"
node companion\aru-companion.mjs demo --open
pause

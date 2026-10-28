@echo off
chcp 65001 >nul
rem 微信登录过期时用：重新扫码，然后重启微信桥
cd /d "%~dp0"
set "NODE="
for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE for /d %%d in ("%LOCALAPPDATA%\AruHost\instances\*") do (
  if exist "%%d\config\node.env" for /f "usebackq tokens=1,* delims==" %%a in ("%%d\config\node.env") do (
    if "%%a"=="ARU_NODE_BINARY" if not defined NODE set "NODE=%%b"
  )
)
if not defined NODE (
  echo 没找到 Node.js。请先装好 Aru Host，或安装 Node.js 18 以上版本。
  pause & exit /b 1
)
"%NODE%" aru-wechat.mjs login || goto fail
"%NODE%" aru-wechat.mjs restart
pause
exit /b 0
:fail
pause
exit /b 1

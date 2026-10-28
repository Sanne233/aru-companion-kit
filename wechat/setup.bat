@echo off
chcp 65001 >nul
rem Aru 微信桥安装（Windows）：配对 → 扫码 → 登录后自动运行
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
echo == 第 1 步：和 Aru Host 配对 ==
"%NODE%" aru-wechat.mjs pair %* || goto fail
echo.
echo == 第 2 步：扫码绑定微信 ==
"%NODE%" aru-wechat.mjs login || goto fail
echo.
echo == 第 3 步：设为登录后自动运行 ==
"%NODE%" aru-wechat.mjs install-service || goto fail
echo.
echo 完成。现在去微信给机器人发一句话试试。
pause
exit /b 0
:fail
pause
exit /b 1

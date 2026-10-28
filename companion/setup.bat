@echo off
chcp 65001 >nul
rem Aru 情绪伴侣安装（Windows）：配对 → 登录后自动运行 → 打印人设片段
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
if exist "%USERPROFILE%\.aru-wechat\aru.json" if "%~1"=="" (
  "%NODE%" aru-companion.mjs pair --reuse-wechat || goto fail
  goto paired
)
"%NODE%" aru-companion.mjs pair %* || goto fail
:paired
echo.
echo == 第 2 步：设为登录后自动运行 ==
"%NODE%" aru-companion.mjs install-service || goto fail
"%NODE%" aru-companion.mjs restart >nul 2>&1
echo.
echo == 第 3 步：设置人设 ==
"%NODE%" aru-companion.mjs persona
echo.
"%NODE%" aru-companion.mjs status
echo.
echo 完成。在 Aru App 里打开协作者的「页面」→「情绪伴侣设置」就能调整。
pause
exit /b 0
:fail
pause
exit /b 1

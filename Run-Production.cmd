@echo off
setlocal
chcp 65001 >nul
node.exe "%~dp0tools\orchestration\category-e2e.mjs" --open %*
set "USD_EXIT=%errorlevel%"
if not "%USD_EXIT%"=="0" pause
exit /b %USD_EXIT%

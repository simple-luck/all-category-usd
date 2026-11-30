@echo off
setlocal
chcp 65001 >nul
node.exe "%~dp0asset_catalog\production-e2e.mjs" --open %*
set "USD_EXIT=%errorlevel%"
if not "%USD_EXIT%"=="0" pause
exit /b %USD_EXIT%

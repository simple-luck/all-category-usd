@echo off
setlocal
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 is required to run the production batch.
  pause
  exit /b 1
)
node.exe "%~dp0tools\evidence\research-identity.mjs" --open %*
set "USD_EXIT=%errorlevel%"
if not "%USD_EXIT%"=="0" pause
exit /b %USD_EXIT%

@echo off
title Recreo - servidor local
cd /d "%~dp0"
if not exist node_modules call npm install
start "" cmd /c "timeout /t 5 >nul & start http://localhost:5173/"
call npm run dev
pause

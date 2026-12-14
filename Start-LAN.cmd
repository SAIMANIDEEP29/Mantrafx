@echo off
cd /d "%~dp0"
if not exist node_modules\three call npm ci
echo Starting Mantra FX for local Wi-Fi / network preview... Keep this window open.
node server.js --lan
pause

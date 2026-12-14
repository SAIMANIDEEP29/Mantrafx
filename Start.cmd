@echo off
cd /d "%~dp0"
if not exist node_modules\three call npm ci
echo Open http://127.0.0.1:3080 in your browser. Keep this window open.
node server.js
pause

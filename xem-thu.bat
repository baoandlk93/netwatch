@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Chua co Node.js. Tai ban LTS tai https://nodejs.org & pause & exit /b 1)
start "" cmd /c "timeout /t 6 >nul & start http://127.0.0.1:3000"
node --no-warnings app\server.cjs --demo
pause

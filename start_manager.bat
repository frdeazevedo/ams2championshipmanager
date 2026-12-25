@echo off
rem Starts the AMS2 Championship Manager and opens it in the browser. Requires Node.js (https://nodejs.org).
title AMS2 Championship Manager
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & pause & exit /b 1)
start "" http://127.0.0.1:8090
node "%~dp0server.js" --port 8090
pause

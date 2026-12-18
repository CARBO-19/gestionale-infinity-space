@echo off
setlocal
cd /d "%~dp0"
title Chiusura Infinity Manager

echo.
echo ================================================
echo       CHIUSURA ISTANZE INFINITY MANAGER
echo ================================================
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'avvia_server_lan\.py' }; if (-not $procs) { Write-Host 'Nessuna istanza del server trovata.' -ForegroundColor Yellow } else { foreach ($proc in $procs) { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue; Write-Host ('Chiusa istanza PID ' + $proc.ProcessId) -ForegroundColor Green } }"

echo.
echo Controllo porta 8081...
netstat -ano | findstr ":8081.*LISTENING"
if errorlevel 1 echo Porta 8081 libera.
echo.
pause

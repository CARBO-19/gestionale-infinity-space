@echo off
setlocal
cd /d "%~dp0"
set "PYTHON=%LocalAppData%\Python\bin\python.exe"
if not exist "%PYTHON%" set "PYTHON=python"
echo Avvio Infinity Manager...
echo Lascia questa finestra aperta mentre usi il gestionale.
echo Dal telefono usa l'indirizzo LAN mostrato qui sotto, non localhost.
"%PYTHON%" avvia_server_lan.py
pause

@echo off
rem Hamburg-Twin: Karte per Link teilen (Cloudflare Quick Tunnel)
rem Doppelklick genuegt. Fenster offen lassen, solange der Link funktionieren soll.
chcp 65001 >nul
cd /d "%~dp0.."
title Hamburg-Twin - Link teilen

set "CF="
for %%P in (cloudflared.exe) do if not "%%~$PATH:P"=="" set "CF=%%~$PATH:P"
if not defined CF if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "CF=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
if not defined CF if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "CF=%ProgramFiles%\cloudflared\cloudflared.exe"
if not defined CF if exist "tools\cloudflared.exe" set "CF=%CD%\tools\cloudflared.exe"
if not defined CF (
  echo [1/3] cloudflared wird heruntergeladen ^(portable, ohne Admin-Rechte, offizielles Cloudflare-Release^) ...
  if not exist tools mkdir tools
  curl.exe -L --fail -o tools\cloudflared.exe https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
  if exist "tools\cloudflared.exe" set "CF=%CD%\tools\cloudflared.exe"
)
if not defined CF (
  echo cloudflared konnte nicht geladen werden. Internetverbindung pruefen und erneut starten.
  pause
  exit /b 1
)

echo [2/3] Server wird geprueft ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0nis_serverin.ps1" -VetemNese

echo [3/3] Link wird erstellt - suche unten nach  https://....trycloudflare.com
echo.
"%CF%" tunnel --url http://localhost:8000
pause

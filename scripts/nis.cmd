@echo off
rem Hamburg-Twin: Server neu starten (im Hintergrund) und Karte oeffnen. Doppelklick genuegt.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0nis_serverin.ps1" -Hap
timeout /t 4 >nul

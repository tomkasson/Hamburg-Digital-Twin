# Hamburg-Twin: nis mbledhesin automatikisht cdo minute (Windows Task Scheduler); cdo burim pyetet sipas ritmit te vet
#   powershell -ExecutionPolicy Bypass -File scripts\regjistro_detyren.ps1
# Ndalimi:  schtasks /Delete /TN "HamburgTwin-Mbledhesi" /F

$rrenja = Split-Path $PSScriptRoot
$py     = Join-Path $rrenja ".venv\Scripts\pythonw.exe"
$skript = Join-Path $rrenja "src\mbledhesi.py"

# Hiq detyren e vjeter te prototipit (nese ekziston)
schtasks /Delete /TN "HamburgTwin" /F 2>$null | Out-Null

schtasks /Create /TN "HamburgTwin-Mbledhesi" /SC MINUTE /MO 1 /TR "$py $skript" /F
schtasks /Run /TN "HamburgTwin-Mbledhesi" | Out-Null
Write-Host "Detyra u regjistrua dhe u nis njehere. Kontrollo: logs\mbledhesi.log" -ForegroundColor Green

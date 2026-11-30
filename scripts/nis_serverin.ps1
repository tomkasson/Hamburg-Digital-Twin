# Hamburg-Twin: (re)start the map server in the background - no window, no Ctrl+C.
#   -Hap         open the map in the browser afterwards
#   -VetemNese   start only if not already running (do not restart)
param([switch]$Hap, [switch]$VetemNese)
$ErrorActionPreference = "Stop"
$rrenja = Split-Path $PSScriptRoot
Set-Location $rrenja
$py  = Join-Path $rrenja ".venv\Scripts\python.exe"
$pyw = Join-Path $rrenja ".venv\Scripts\pythonw.exe"
$port = 8000

function Serveri { Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue }

if ($VetemNese -and (Serveri)) { Write-Host "Server laeuft bereits."; if ($Hap) { Start-Process "http://localhost:$port" }; exit 0 }

# 1) Python packages: only when requirements.txt has changed (no internet otherwise)
$shenja = Join-Path $rrenja ".venv\.requirements_ok"
if (-not (Test-Path $shenja) -or (Get-Item "requirements.txt").LastWriteTime -gt (Get-Item $shenja).LastWriteTime) {
    Write-Host "Pakete werden aktualisiert ..."
    & $py -m pip install -r requirements.txt --quiet --disable-pip-version-check
    if ($LASTEXITCODE -eq 0) { Set-Content $shenja (Get-Date) }
}

# 2) stop the old server (only Python processes on port 8000)
foreach ($c in @(Serveri)) {
    $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -match "python") { Write-Host "Alter Server wird beendet (PID $($p.Id)) ..."; Stop-Process -Id $p.Id -Force }
}
Start-Sleep -Milliseconds 800

# 3) start the new server hidden (log: logs\server.log)
Start-Process -FilePath $pyw -ArgumentList "src\server.py" -WorkingDirectory $rrenja -WindowStyle Hidden
for ($i = 0; $i -lt 30 -and -not (Serveri); $i++) { Start-Sleep -Milliseconds 500 }
if (Serveri) { Write-Host "Server laeuft: http://localhost:$port" -ForegroundColor Green }
else { Write-Host "Server startet nicht - siehe logs\server.log" -ForegroundColor Red; exit 1 }

# 4) autostart at Windows login (once, no admin rights needed)
$autostart = Join-Path ([Environment]::GetFolderPath("Startup")) "Hamburg-Twin Server.lnk"
if (-not (Test-Path $autostart)) {
    $sh = (New-Object -ComObject WScript.Shell).CreateShortcut($autostart)
    $sh.TargetPath = "powershell.exe"
    $sh.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`" -VetemNese"
    $sh.WorkingDirectory = $rrenja
    $sh.WindowStyle = 7
    $sh.Save()
    Write-Host "Autostart eingerichtet: der Server startet kuenftig automatisch mit Windows."
}

if ($Hap) { Start-Process "http://localhost:$port" }

# Hamburg-Twin: konfigurimi i parë (një herë)
# Nisja nga dosja Hamburg-Twin:
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1

$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot)

Write-Host "1) Mjedisi Python (.venv)..." -ForegroundColor Cyan
if (-not (Test-Path .venv)) { python -m venv .venv }
.\.venv\Scripts\python -m pip install --upgrade pip --quiet
.\.venv\Scripts\python -m pip install -r requirements.txt --quiet

Write-Host "2) Fjalekalimi i databazes (.env)..." -ForegroundColor Cyan
if (-not (Test-Path .env)) {
    $sec = Read-Host "Fjalekalimi i perdoruesit 'postgres'" -AsSecureString
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
    "PGPASSWORD=$plain" | Set-Content -Encoding utf8 .env
    Write-Host "   .env u krijua (nuk shkon ne Git)."
} else {
    Write-Host "   .env ekziston tashme."
}

Write-Host "3) Databaza dhe tabelat..." -ForegroundColor Cyan
.\.venv\Scripts\python src\ngre_databazen.py

Write-Host "4) Historia e 7 diteve te fundit (disa minuta)..." -ForegroundColor Cyan
.\.venv\Scripts\python src\ngarko_historine.py

Write-Host "Gati! Hapi tjeter: scripts\regjistro_detyren.ps1" -ForegroundColor Green

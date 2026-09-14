#Requires -Version 5.1
<#
.SYNOPSIS
  Carica l'installer VoiceFlow su VirusTotal e stampa il permalink del report.

.DESCRIPTION
  Usa l'API v3 di VirusTotal. Richiede env VT_API_KEY (https://www.virustotal.com/gui/my-apikey).
  Senza chiave, mostra istruzioni manuali e calcola SHA256 locale.

.EXAMPLE
  $env:VT_API_KEY="xxx"; .\scripts\virustotal-upload.ps1 -File release\0.1.0\VoiceFlow_0.1.0.exe
  .\scripts\virustotal-upload.ps1  # senza chiave: solo hash + istruzioni
#>
param(
  [string]$File = "release\0.1.0\VoiceFlow_0.1.0.exe"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $File)) {
  Write-Error "File non trovato: $File"
  exit 1
}

$hash = (Get-FileHash $File -Algorithm SHA256).Hash
$sizeMB = [math]::Round((Get-Item $File).Length / 1MB, 2)
Write-Host "File: $File ($sizeMB MB) SHA256: $hash" -ForegroundColor Cyan

# Sempre utile: link direto al report via hash (funziona anche senza upload, se VT l'ha già visto)
$hashLink = "https://www.virustotal.com/gui/file/$hash/detection"
Write-Host "Link hash (se già noto a VT): $hashLink" -ForegroundColor Yellow

$apiKey = $env:VT_API_KEY
if (-not $apiKey) {
  Write-Host "`nVT_API_KEY non impostata — upload manuale richiesto:" -ForegroundColor Yellow
  Write-Host "  1. Vai su https://www.virustotal.com/gui/home/upload"
  Write-Host "  2. Carica $File"
  Write-Host "  3. Copia il permalink (es. https://www.virustotal.com/gui/file/<sha256>/detection)"
  Write-Host "  4. Aggiorna docs/antivirus-notes.md tabella Build 0.1.0"
  Write-Host "`nPer upload automatico: `$env:VT_API_KEY='...'; .\scripts\virustotal-upload.ps1"
  exit 0
}

# Verifica dimensione: API limita a 32 MB per /files, oltre serve upload_url
$size = (Get-Item $File).Length
$headers = @{ "x-apikey" = $apiKey }

try {
  if ($size -gt 32MB) {
    Write-Host "File >32 MB, richiedo upload_url..." -ForegroundColor Gray
    $uploadResp = Invoke-RestMethod -Uri "https://www.virustotal.com/api/v3/files/upload_url" -Headers $headers -Method GET
    $uploadUrl = $uploadResp.data
    Write-Host "Upload URL ottenuto, invio file..."
    $resp = curl.exe --request POST --url $uploadUrl --header "x-apikey: $apiKey" --form "file=@$File" --silent --show-error 2>&1 | Out-String
    $json = $resp | ConvertFrom-Json
  } else {
    Write-Host "Upload diretto (<32 MB)..."
    $resp = curl.exe --request POST --url "https://www.virustotal.com/api/v3/files" --header "x-apikey: $apiKey" --form "file=@$File" --silent --show-error 2>&1 | Out-String
    $json = $resp | ConvertFrom-Json
  }

  $analysisId = $json.data.id
  Write-Host "Upload OK, analysis ID: $analysisId" -ForegroundColor Green
  Write-Host "Attendi 30-60s poi verifica: https://www.virustotal.com/api/v3/analyses/$analysisId"
  Write-Host "Oppure vai su: $hashLink"

  # Poll rapido
  Start-Sleep -Seconds 5
  $analysis = Invoke-RestMethod -Uri "https://www.virustotal.com/api/v3/analyses/$analysisId" -Headers $headers -Method GET
  $stats = $analysis.data.attributes.stats
  Write-Host "`nStats provvisorie: malicious=$($stats.malicious) suspicious=$($stats.suspicious) undetected=$($stats.undetected) harmless=$($stats.harmless)" -ForegroundColor Cyan
  if ($stats.malicious -gt 0) {
    Write-Host "ATTENZIONE: $stats.malicious motori segnalano minaccia — vedi docs/antivirus-notes.md per whitelist" -ForegroundColor Red
  } else {
    Write-Host "OK: 0 motori malevoli (provvisorio, ricontrolla permalink dopo qualche minuto)" -ForegroundColor Green
  }
} catch {
  Write-Error "Errore VirusTotal: $_"
  Write-Host "Response: $($_.Exception.Response)" -ForegroundColor Red
  exit 1
}

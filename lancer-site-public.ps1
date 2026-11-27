# =====================================================================
#  Tekken Côte d'Ivoire - lancer le site avec un LIEN PUBLIC
#  (ton ordinateur sert de serveur ; le lien fonctionne tant qu'il reste allumé)
#
#  Utilisation : clic droit sur ce fichier → « Exécuter avec PowerShell »
#  ou dans un terminal :  powershell -ExecutionPolicy Bypass -File .\lancer-site-public.ps1
#
#  Prérequis : WAMP démarré (MySQL), Node.js, cloudflared installé.
#  Pour tout arrêter : ferme les fenêtres « API » et « Site », puis celle-ci.
# =====================================================================
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $root 'backend\.env'
$log = Join-Path $env:TEMP 'tekken-ci-tunnel.log'

function Write-Step($msg) { Write-Host "`n▶ $msg" -ForegroundColor Cyan }

# 1. Vérifications
Write-Step 'Vérification de MySQL (WAMP)…'
$db = Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -WarningAction SilentlyContinue
if (-not $db.TcpTestSucceeded) {
  Write-Host '✖ MySQL ne répond pas sur le port 3306. Démarre WAMP puis relance ce script.' -ForegroundColor Red
  Read-Host 'Entrée pour fermer'; exit 1
}
$cf = @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $cf) { $c = Get-Command cloudflared -ErrorAction SilentlyContinue; if ($c) { $cf = $c.Source } }
if (-not $cf) {
  Write-Host '✖ cloudflared est introuvable. Installe-le avec : winget install Cloudflare.cloudflared' -ForegroundColor Red
  Read-Host 'Entrée pour fermer'; exit 1
}

# 2. Arrête une ancienne instance éventuelle (API 4000 / site 5173 / tunnel)
Write-Step 'Arrêt des anciennes instances…'
foreach ($port in 4000, 5173) {
  Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

# 3. Tunnel Cloudflare → récupère l'adresse publique
Write-Step 'Ouverture du tunnel Cloudflare…'
if (Test-Path $log) { Remove-Item $log -Force }
Start-Process -FilePath $cf -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://localhost:5173' `
  -RedirectStandardError $log -WindowStyle Hidden
$url = $null
for ($i = 0; $i -lt 40 -and -not $url; $i++) {
  Start-Sleep -Milliseconds 750
  if (Test-Path $log) {
    $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value }
  }
}
if (-not $url) {
  Write-Host "✖ Le tunnel n'a pas donné d'adresse. Détails : $log" -ForegroundColor Red
  Read-Host 'Entrée pour fermer'; exit 1
}

# 4. Met à jour APP_URL (liens des e-mails) dans backend/.env, sans BOM
$content = [IO.File]::ReadAllText($envFile)
$content = [regex]::Replace($content, '(?m)^APP_URL=.*$', "APP_URL=$url")
if ($content -notmatch '(?m)^TRUST_PROXY=true') { $content = [regex]::Replace($content, '(?m)^TRUST_PROXY=.*$', 'TRUST_PROXY=true') }
[IO.File]::WriteAllText($envFile, $content, (New-Object System.Text.UTF8Encoding($false)))

# 5. Démarre l'API et le site dans deux fenêtres.
#    Les deux se rechargent tout seuls à chaque modification (API : dossier src et fichier .env ;
#    site : rechargement à chaud de Vite). Le lien public ne change pas.
Write-Step "Démarrage de l'API et du site (rechargement automatique)…"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='API Tekken CI'; Set-Location '$root\backend'; npm run dev"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='Site Tekken CI'; Set-Location '$root\frontend'; npm run dev"

# 6. Attend que le site réponde via le lien public
Write-Step 'Vérification du lien public (le DNS peut prendre jusqu''à une minute)…'
$ok = $false
for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
  Start-Sleep -Seconds 3
  try { $r = Invoke-WebRequest -Uri "$url/api/health" -UseBasicParsing -TimeoutSec 10; $ok = $r.StatusCode -eq 200 } catch { }
}

Set-Clipboard -Value $url
Write-Host ''
Write-Host '==================================================================' -ForegroundColor Green
Write-Host "  LIEN PUBLIC : $url" -ForegroundColor Green
Write-Host '  (copié dans le presse-papiers, prêt à envoyer à tes testeurs)' -ForegroundColor Green
Write-Host '==================================================================' -ForegroundColor Green
if (-not $ok) { Write-Host "  ⚠ Le lien ne répond pas encore depuis ce PC (DNS). Réessaie dans une minute dans ton navigateur." -ForegroundColor Yellow }
Write-Host ''
Write-Host "Le lien marche tant que ce PC, WAMP et les fenêtres « API » et « Site » restent ouverts."
Write-Host "Il change à chaque lancement de ce script : renvoie le nouveau lien à tes testeurs."
Write-Host ''
Read-Host 'Laisse cette fenêtre ouverte (le tunnel tourne en arrière-plan). Entrée pour ARRÊTER le tunnel'
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Write-Host 'Tunnel arrêté. Ferme aussi les fenêtres « API » et « Site ».'

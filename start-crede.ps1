<#
  CREDÉ — One-Click Full-Stack Launcher (Backend + Frontend)
  Starts:
    - NestJS API  : http://localhost:4000/api/v1  (Swagger: http://localhost:4000/api/docs)
    - CREDÉ Web   : http://localhost:3000
  Press Ctrl+C to stop both servers cleanly.
#>
param(
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$portableNode = Join-Path $root '.tools\node-v22.14.0-win-x64'
if (Test-Path (Join-Path $portableNode 'node.exe')) {
  $env:PATH = "$portableNode;$env:PATH"
}

$backendDir = Join-Path $root 'backend'
$webDir = Join-Path $root 'crede-web'

Write-Host ""
Write-Host "  =============================================" -ForegroundColor DarkCyan
Write-Host "    CREDÉ — Full-Stack Fintech Platform" -ForegroundColor White
Write-Host "    Node: $(node -v)" -ForegroundColor Cyan
Write-Host "  =============================================" -ForegroundColor DarkCyan
Write-Host ""

# Ensure backend is built
if (-not (Test-Path (Join-Path $backendDir 'dist\main.js'))) {
  Write-Host "[1/3] Building backend (dist/main.js missing)..." -ForegroundColor Yellow
  Push-Location $backendDir
  npm run build
  Pop-Location
}

# Check PostgreSQL availability (non-fatal — API starts gracefully either way)
$pgUp = $false
try {
  $client = New-Object System.Net.Sockets.TcpClient
  $iar = $client.BeginConnect('127.0.0.1', 5432, $null, $null)
  if ($iar.AsyncWaitHandle.WaitOne(800, $false) -and $client.Connected) {
    $pgUp = $true
  }
  $client.Close()
} catch {}

if ($pgUp) {
  Write-Host "[DB]  PostgreSQL detected on localhost:5432" -ForegroundColor Green
} else {
  Write-Host "[DB]  PostgreSQL not running on localhost:5432 yet." -ForegroundColor Yellow
  Write-Host "      API will start in degraded-DB mode. Start DB with:" -ForegroundColor DarkYellow
  Write-Host "        cd `"$backendDir`"; docker compose up -d postgres redis" -ForegroundColor DarkGray
  Write-Host "        npx prisma migrate dev --name crede_upgrade; npm run prisma:seed" -ForegroundColor DarkGray
}

# Launch Backend (port 4000) & Frontend (port 3000)
$apiProc = Start-Process -FilePath 'node' -ArgumentList 'dist/main.js' -WorkingDirectory $backendDir -PassThru -NoNewWindow
$webProc = Start-Process -FilePath 'node' -ArgumentList 'serve.js' -WorkingDirectory $webDir -PassThru -NoNewWindow

Start-Sleep -Seconds 3

Write-Host ""
Write-Host "  CREDÉ is LIVE:" -ForegroundColor Green
Write-Host "    Frontend (3D Web) : http://localhost:3000" -ForegroundColor White
Write-Host "    Backend API (v1)  : http://localhost:4000/api/v1" -ForegroundColor White
Write-Host "    Swagger Docs      : http://localhost:4000/api/docs" -ForegroundColor White
Write-Host "    Health Check      : http://localhost:4000/health" -ForegroundColor White
Write-Host "    Readiness Check   : http://localhost:4000/health/ready" -ForegroundColor White
Write-Host ""
Write-Host "  Demo Accounts (when DB is seeded & DEMO_MODE=true):" -ForegroundColor Cyan
Write-Host "    Customer : demo.customer@crede.example / CredeDemo#2026" -ForegroundColor Gray
Write-Host "    Admin    : demo.admin@crede.example    / CredeDemo#2026" -ForegroundColor Gray
Write-Host ""
Write-Host "  Press Ctrl+C to stop both servers." -ForegroundColor DarkGray

if (-not $NoBrowser) {
  Start-Process 'http://localhost:3000'
}

try {
  while (-not $apiProc.HasExited -and -not $webProc.HasExited) {
    Start-Sleep -Seconds 1
  }
} finally {
  if ($apiProc -and -not $apiProc.HasExited) { Stop-Process -Id $apiProc.Id -Force -ErrorAction SilentlyContinue }
  if ($webProc -and -not $webProc.HasExited) { Stop-Process -Id $webProc.Id -Force -ErrorAction SilentlyContinue }
  Write-Host "`nCREDÉ servers stopped cleanly." -ForegroundColor Yellow
}

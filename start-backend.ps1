# CREDÉ local dev launcher (uses portable Node.js if global node isn't in PATH)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$portableNode = Join-Path $root ".tools\node-v22.14.0-win-x64"
if (Test-Path "$portableNode\node.exe") {
  $env:PATH = "$portableNode;$env:PATH"
}
Write-Host "Using Node: $(node -v)" -ForegroundColor Cyan
Write-Host "Starting CREDÉ Backend API on http://localhost:4000/api/v1 (Swagger: /api/docs)" -ForegroundColor Green
Set-Location (Join-Path $root "backend")
npm run start:prod

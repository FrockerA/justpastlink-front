param(
    [Parameter(Mandatory = $true)]
    [string]$ApiUrl
)

$ErrorActionPreference = 'Stop'
$address = [Uri]$ApiUrl
if (-not $address.IsAbsoluteUri -or $address.Scheme -ne 'https' -or
    $address.IsLoopback -or $address.UserInfo -or $address.Query -or $address.Fragment -or
    $address.AbsolutePath.TrimEnd('/') -notin @('', '/api')) {
    throw 'ApiUrl must be the public HTTPS tunnel URL, optionally ending in /api.'
}
$apiOrigin = $address.GetLeftPart([System.UriPartial]::Authority)
$health = Invoke-RestMethod -Uri ($apiOrigin + '/healthz') -TimeoutSec 30
if ($health.status -ne 'ok') { throw 'The public backend health check failed.' }

$frontendDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'frontend'
$linkPath = Join-Path $frontendDir '.vercel/project.json'
if (-not (Test-Path -LiteralPath $linkPath)) {
    throw 'Link frontend to frockeras-projects/justpastlink first; see VERCEL-DEPLOYMENT.md.'
}
$link = Get-Content -LiteralPath $linkPath -Raw | ConvertFrom-Json
if ($link.projectId -ne 'prj_sOxjoSxQE4ry9cHEfUlICPYMqJ0i' -or
    $link.orgId -ne 'team_ryloZ56GYr3MFB5njGfDE3W6') {
    throw 'The local Vercel link points to a different team or project. Nothing was published.'
}

Push-Location $frontendDir
try {
    & npx.cmd --yes vercel@63.1.2 env add VITE_API_URL production --value ($apiOrigin + '/api') --type config --force --scope frockeras-projects --non-interactive
    if ($LASTEXITCODE -ne 0) { throw 'Could not update the public API address in Vercel.' }
    & npx.cmd --yes vercel@63.1.2 deploy --prod --scope frockeras-projects --non-interactive --yes
    if ($LASTEXITCODE -ne 0) { throw 'Deployment failed. Check the build output above.' }
} finally {
    Pop-Location
}

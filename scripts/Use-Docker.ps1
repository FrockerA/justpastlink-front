param([string]$Distribution = 'Ubuntu')

# Run in each API/worker PowerShell to use the project's Docker containers.
# Environment variables affect this PowerShell and its child processes only.
$dockerWslOutput = wsl -d $Distribution --exec hostname -I
if ($LASTEXITCODE -ne 0) {
    throw 'WSL is unavailable. Start Ubuntu and Docker first, or use the Windows services.'
}
$dockerWslAddresses = (($dockerWslOutput -join ' ').Trim() -split '\s+')
$dockerWslAddress = $null
foreach ($dockerCandidate in $dockerWslAddresses) {
    $dockerParsedAddress = $null
    if ([System.Net.IPAddress]::TryParse($dockerCandidate, [ref]$dockerParsedAddress) -and
        $dockerParsedAddress.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork) {
        $dockerWslAddress = $dockerParsedAddress.ToString()
        break
    }
}
if (-not $dockerWslAddress) { throw 'Could not find the IPv4 address of Ubuntu WSL.' }

# These credentials match docker-compose.yml's local development defaults.
$env:DATABASE_URL = "postgresql://postgres:123@${dockerWslAddress}:5432/justpastlink"
$env:REDIS_URL = "redis://${dockerWslAddress}:6379/0"
$env:CELERY_BROKER_URL = $env:REDIS_URL
$env:CELERY_RESULT_BACKEND = $env:REDIS_URL
Write-Host "Using Docker PostgreSQL and Redis at WSL address $dockerWslAddress."

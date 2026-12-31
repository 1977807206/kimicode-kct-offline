$ErrorActionPreference = 'SilentlyContinue'

try {
  Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:17895/shutdown' -Headers @{ 'X-KCT-Offline' = '1' } -Body '{}' -ContentType 'application/json' -TimeoutSec 5 | Out-Null
  Start-Sleep -Milliseconds 800
  Write-Output "Stopped KCT offline translation service on port 17895"
  exit 0
} catch {}

$conns = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 17895 -State Listen -ErrorAction SilentlyContinue
if ($conns) {
  foreach ($c in $conns) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction SilentlyContinue
    if ($proc -and $proc.CommandLine -like '*kct_offline_service.py*') {
      Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
      Write-Output "Force-stopped hung service process $($c.OwningProcess)"
    }
  }
} else {
  Write-Output "KCT offline translation service not running"
}

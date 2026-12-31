param(
  [string]$InstallDir = (Join-Path $env:APPDATA 'EnhancedKimiDesktop\kct-offline-service'),
  [string]$PluginZip = '',
  [string]$ModelPackage = '',
  [string]$PythonPath = '',
  [string]$ModelUrl = 'https://argos-net.com/v1/translate-en_zh-1_9.argosmodel',
  [switch]$SkipDeps,
  [switch]$NoStart
)

$ErrorActionPreference = 'Stop'

function Find-Python {
  param([string]$Preferred)
  if ($Preferred) {
    if (Test-Path -LiteralPath $Preferred) { return (Resolve-Path -LiteralPath $Preferred).Path }
    throw "指定的 PythonPath 不存在: $Preferred"
  }
  try {
    $p = & py -3 -c "import sys; print(sys.executable)" 2>$null
    if ($LASTEXITCODE -eq 0 -and $p -and (Test-Path -LiteralPath $p.Trim())) { return $p.Trim() }
  } catch {}
  try {
    $p = & python -c "import sys; print(sys.executable)" 2>$null
    if ($LASTEXITCODE -eq 0 -and $p -and (Test-Path -LiteralPath $p.Trim())) { return $p.Trim() }
  } catch {}
  throw "未找到 Python 3。请先安装 Python 3.10+（安装时勾选 Add python.exe to PATH），或用 -PythonPath 指定 python.exe 路径。"
}

function Test-ModelInstalled {
  param([string]$Py)
  & $Py -X utf8 -c "import sys, argostranslate.package as pkg; sys.exit(0 if any(p.from_code=='en' and p.to_code=='zh' for p in pkg.get_installed_packages()) else 1)" 2>$null
  return ($LASTEXITCODE -eq 0)
}

$py = Find-Python -Preferred $PythonPath
$pywCandidate = Join-Path (Split-Path -Parent $py) 'pythonw.exe'
$pyw = if (Test-Path -LiteralPath $pywCandidate) { $pywCandidate } else { $py }
Write-Output "Python: $py"
Write-Output "PythonW: $pyw"

if (-not $SkipDeps) {
  & $py -c "import argostranslate, ctranslate2, stanza" 2>$null
  if ($LASTEXITCODE -ne 0) {
    Write-Output "正在安装离线翻译依赖 argostranslate（优先使用清华镜像）..."
    & $py -m pip install --timeout 30 -i https://pypi.tuna.tsinghua.edu.cn/simple argostranslate
    if ($LASTEXITCODE -ne 0) {
      Write-Warning "镜像安装失败，改用官方 PyPI 重试..."
      & $py -m pip install --timeout 30 argostranslate
      if ($LASTEXITCODE -ne 0) { throw "pip 安装 argostranslate 失败，请检查网络或手动安装后重试" }
    }
  }
}

& $py -c "import argostranslate, ctranslate2, stanza" 2>$null
if ($LASTEXITCODE -ne 0) { throw "argostranslate 依赖校验未通过，请确认已正确安装" }

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$existingStop = Join-Path $InstallDir 'stop-service.ps1'
if (Test-Path -LiteralPath $existingStop) {
  try { & $existingStop } catch {}
  Start-Sleep -Milliseconds 500
}

foreach ($f in @('kct_offline_service.py', 'start-service.vbs', 'install-autostart.ps1', 'stop-service.ps1', 'uninstall-autostart.ps1', 'install-service.ps1')) {
  $src = Join-Path $scriptDir $f
  if (-not (Test-Path -LiteralPath $src)) { throw "缺少文件: $src" }
  $dst = Join-Path $InstallDir $f
  $dstResolved = (Resolve-Path -LiteralPath $dst -ErrorAction SilentlyContinue).Path
  $srcResolved = (Resolve-Path -LiteralPath $src).Path
  if ($srcResolved -ne $dstResolved) {
    Copy-Item -LiteralPath $src -Destination $dst -Force
  }
}
Set-Content -LiteralPath (Join-Path $InstallDir 'pythonw.txt') -Value $pyw -Encoding ASCII -NoNewline

if (-not (Test-ModelInstalled -Py $py)) {
  $modelFile = $ModelPackage
  if (-not $modelFile) {
    $modelFile = Join-Path $env:TEMP 'translate-en_zh-1_9.argosmodel'
    $existingSize = if (Test-Path -LiteralPath $modelFile) { (Get-Item -LiteralPath $modelFile).Length } else { 0 }
    if ($existingSize -lt 60000000) {
      Write-Output "正在下载英中离线模型包（约 70 MB，来自 Argos 官方源）..."
      $partFile = "$modelFile.part"
      if (Test-Path -LiteralPath $partFile) { Remove-Item -LiteralPath $partFile -Force }
      Invoke-WebRequest -Uri $ModelUrl -OutFile $partFile -TimeoutSec 600
      $partSize = (Get-Item -LiteralPath $partFile).Length
      if ($partSize -lt 60000000) { Remove-Item -LiteralPath $partFile -Force; throw "下载的模型包大小异常（$partSize 字节），请稍后重试或用 -ModelPackage 指定本地模型文件" }
      Move-Item -LiteralPath $partFile -Destination $modelFile -Force
    }
  }
  if (-not (Test-Path -LiteralPath $modelFile)) { throw "找不到模型包: $modelFile" }
  $modelFull = (Resolve-Path -LiteralPath $modelFile).Path
  Write-Output "正在安装英中离线模型包..."
  & $py -X utf8 -c "import argostranslate.package as pkg; pkg.install_from_path(r'''$modelFull''')"
  if ($LASTEXITCODE -ne 0) { throw "离线模型包安装失败: $modelFull" }
} else {
  Write-Output "英中离线模型包已安装，跳过下载。"
}

Get-CimInstance Win32_Process -Filter "Name like 'python%'" | Where-Object { $_.CommandLine -like '*kct_offline_service.py*' } | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}

& (Join-Path $InstallDir 'install-autostart.ps1')
if (-not $NoStart) {
  Start-ScheduledTask -TaskName 'KCTOfflineTranslator'
  $deadline = (Get-Date).AddSeconds(45)
  $healthy = $false
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 800
    try {
      $h = Invoke-RestMethod -Method Get -Uri 'http://127.0.0.1:17895/health' -TimeoutSec 2
      if ($h.ok -and $h.ready) { $healthy = $true; break }
    } catch {}
  }
  if ($healthy) {
    Write-Output "后台离线翻译服务已启动并通过健康检查（端口 17895）。"
  } else {
    Write-Warning "服务已提交启动但 45 秒内未就绪，请稍后访问 http://127.0.0.1:17895/health 或查看安装目录下 server.log。"
  }
}

if ($PluginZip) {
  if (-not (Test-Path -LiteralPath $PluginZip)) { throw "找不到插件包: $PluginZip" }
  $runtimeFile = Join-Path $env:APPDATA 'EnhancedKimiDesktop\runtime.json'
  if (-not (Test-Path -LiteralPath $runtimeFile)) {
    Write-Warning "未找到 KimiCode+ runtime.json，请先运行一次 KimiCode+，再在「设置 → 插件 → 本地安装」手动选择 $PluginZip"
  } else {
    $rt = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json
    $base = if ($rt.url) { $rt.url } else { $rt.gatewayUrl -replace '/v1$', '' }
    $headers = @{ Authorization = "Bearer $($rt.pairingToken)"; 'X-Enhanced-Token' = $rt.pairingToken }
    $ct = 'application/json; charset=utf-8'
    $zipFull = (Resolve-Path -LiteralPath $PluginZip).Path
    $previewBody = [System.Text.Encoding]::UTF8.GetBytes((@{ root = $zipFull } | ConvertTo-Json -Compress))
    $preview = Invoke-RestMethod -Method Post -Uri "$base/enhance/v1/plugins/preview" -Headers $headers -ContentType $ct -Body $previewBody -TimeoutSec 30
    if ($preview.compatible -eq $false) { throw "插件包与当前宿主不兼容: $PluginZip" }
    $installBody = [System.Text.Encoding]::UTF8.GetBytes((@{ root = $zipFull; packageDigest = $preview.packageDigest; capabilities = $preview.capabilities; confirmPrivileged = $true } | ConvertTo-Json -Compress))
    $null = Invoke-RestMethod -Method Post -Uri "$base/enhance/v1/plugins/install" -Headers $headers -ContentType $ct -Body $installBody -TimeoutSec 60
    $encOfficial = [uri]::EscapeDataString('kimicode-plus.kct')
    try {
      $null = Invoke-RestMethod -Method Post -Uri "$base/enhance/v1/plugins/$encOfficial/disable" -Headers $headers -ContentType $ct -Body ([byte[]]@(123, 125)) -TimeoutSec 30
    } catch {
      Write-Warning "官方思考翻译可能不存在或已停用，可忽略: $($_.Exception.Message)"
    }
    $encId = [uri]::EscapeDataString($preview.id)
    $null = Invoke-RestMethod -Method Post -Uri "$base/enhance/v1/plugins/$encId/enable" -Headers $headers -ContentType $ct -Body ([byte[]]@(123, 125)) -TimeoutSec 30
    Write-Output "离线翻译插件已安装并启用（官方思考翻译已停用）: $($preview.id) $($preview.version)"
  }
}

Write-Output "安装流程完成，服务目录: $InstallDir"

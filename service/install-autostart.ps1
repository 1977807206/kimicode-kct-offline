param(
  [switch]$StartNow
)

$ErrorActionPreference = 'Stop'
$taskName = 'KCTOfflineTranslator'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$vbsPath = Join-Path $scriptDir 'start-service.vbs'
if (-not (Test-Path -LiteralPath $vbsPath)) { throw "start-service.vbs not found: $vbsPath" }

$action = New-ScheduledTaskAction -Execute 'C:\WINDOWS\System32\wscript.exe' -Argument "//B //Nologo `"$vbsPath`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force -Description '思考翻译离线版本机服务：随用户登录无窗口启动 Argos 英中离线翻译模型。' | Out-Null
Write-Output "Registered Scheduled Task: $taskName"

$legacyLnk = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\KCT-Offline-Translator.lnk'
if (Test-Path -LiteralPath $legacyLnk) {
  Remove-Item -LiteralPath $legacyLnk -Force -ErrorAction SilentlyContinue
}

if ($StartNow) {
  Start-ScheduledTask -TaskName $taskName
  Write-Output "Started task now."
}

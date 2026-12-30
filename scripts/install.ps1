#Requires -RunAsAdministrator
# Cài NetWatch: chạy nền bằng tài khoản LOCAL SERVICE, tự bật cùng Windows.
param([string]$Dest = 'C:\NetWatch')
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Chưa có Node.js. Tải bản LTS tại https://nodejs.org, cài xong mở lại PowerShell.' }
$ver = [version]((& $node -v).TrimStart('v'))
if ($ver -lt [version]'22.13.0') { throw "Cần Node.js 22.13 trở lên, máy đang có $ver." }
if ($node -like "$env:SystemDrive\Users\*") { throw "Node.js đang nằm trong thư mục người dùng ($node). Hãy cài bản .msi cho toàn máy." }

$old = Get-ScheduledTask -TaskName NetWatch -ErrorAction SilentlyContinue
if ($old) { Disable-ScheduledTask -TaskName NetWatch | Out-Null; Stop-ScheduledTask -TaskName NetWatch; Start-Sleep 3 }
New-Item -ItemType Directory -Force "$Dest\data" | Out-Null
if (Test-Path "$Dest\app") { Remove-Item "$Dest\app" -Recurse -Force }
Copy-Item "$src\app" $Dest -Recurse -Force
Copy-Item "$src\scripts" $Dest -Recurse -Force

# Chỉ quản trị viên sửa được; dịch vụ chỉ được ghi vào thư mục data
icacls $Dest /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX' | Out-Null
if ($LASTEXITCODE) { throw 'Không đặt được quyền thư mục.' }
icacls "$Dest\data" /grant '*S-1-5-19:(OI)(CI)M' | Out-Null
if ($LASTEXITCODE) { throw 'Không đặt được quyền thư mục data.' }

if (-not (Test-Path "$Dest\config.json")) {
  if (Test-Path "$src\config.json") { Copy-Item "$src\config.json" $Dest }
  else {
    Copy-Item "$src\config.example.json" "$Dest\config.json"
    Write-Host "Sửa $Dest\config.json, lưu lại, rồi chạy script này lần nữa." -ForegroundColor Yellow
    Start-Process notepad "$Dest\config.json"; exit 0
  }
}
& $node --no-warnings "$Dest\app\server.cjs" --check
if ($LASTEXITCODE) { throw 'config.json chưa đúng, xem lỗi ở trên.' }
$cfg = Get-Content "$Dest\config.json" -Raw -Encoding UTF8 | ConvertFrom-Json

Get-NetFirewallRule -DisplayName 'NetWatch Syslog' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName 'NetWatch Syslog' -Direction Inbound -Protocol UDP -LocalAddress $cfg.syslog.bind -LocalPort $cfg.syslog.port -RemoteAddress $cfg.syslog.allowFrom -Program $node -Action Allow | Out-Null

Get-NetFirewallRule -DisplayName 'NetWatch Blocklist' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($cfg.blocking.enabled -ne $false) {
  $feedPort = if ($cfg.blocking.port) { $cfg.blocking.port } else { 5515 }
  New-NetFirewallRule -DisplayName 'NetWatch Blocklist' -Direction Inbound -Protocol TCP -LocalAddress $cfg.syslog.bind -LocalPort $feedPort -RemoteAddress $cfg.syslog.allowFrom -Program $node -Action Allow | Out-Null
}

$action = New-ScheduledTaskAction -Execute $node -Argument '--no-warnings app\server.cjs' -WorkingDirectory $Dest
# Kích hoạt mỗi phút, bỏ qua nếu đang chạy: tự bật lại khi tiến trình dừng
$trigger = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)))
$principal = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\LOCAL SERVICE' -LogonType ServiceAccount -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName NetWatch -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
Start-ScheduledTask -TaskName NetWatch

$url = "http://127.0.0.1:$($cfg.web.port)"
foreach ($i in 1..20) { try { Invoke-WebRequest "$url/api/meta" -UseBasicParsing -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { Start-Sleep 1 } }
if (-not $ok) { throw "Chưa mở được $url. Xem $Dest\data\netwatch.log" }
Write-Host "Đã chạy: $url" -ForegroundColor Green
Start-Process $url

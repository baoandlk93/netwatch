#Requires -RunAsAdministrator
# Cài NetWatch: chạy nền bằng tài khoản LOCAL SERVICE, tự bật cùng Windows.
param([string]$Dest = 'C:\NetWatch')
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent
# Dịch vụ chạy bằng LOCAL SERVICE nên cần bản Node.js mà mọi tài khoản đọc được (bản của nvm thường không được)
$found = @(Get-Command node.exe -All -ErrorAction SilentlyContinue | ForEach-Object Source) + "$env:ProgramFiles\nodejs\node.exe" | Where-Object { Test-Path $_ } | Select-Object -Unique
$node = $null; $why = @()
foreach ($n in $found) {
  $ver = [version]((& $n -v).TrimStart('v'))
  $rx = [Security.AccessControl.FileSystemRights]::ReadAndExecute
  $file = [IO.FileInfo]$n
  $acl = if ($PSVersionTable.PSVersion.Major -ge 6) { [IO.FileSystemAclExtensions]::GetAccessControl($file) } else { $file.GetAccessControl() }
  $read = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object {
    $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -in 'S-1-5-19', 'S-1-5-32-545', 'S-1-5-11', 'S-1-1-0' -and ($_.FileSystemRights -band $rx) -eq $rx }
  if ($ver -lt [version]'22.13.0') { $why += "$n : bản $ver, cần 22.13 trở lên" }
  elseif ($n -like "$env:SystemDrive\Users\*" -or -not $read) { $why += "$n : dịch vụ nền không có quyền chạy" }
  else { $node = $n; break }
}
if (-not $node) { throw "Chưa có Node.js phù hợp. Tải bản LTS (.msi) tại https://nodejs.org, cài xong mở lại PowerShell. $($why -join '; ')" }
Write-Host "Dùng Node.js $ver tại $node"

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

Get-NetFirewallRule -DisplayName 'NetWatch Web' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($cfg.web.lan -eq $true) {
  $lanFrom = if ($cfg.web.lanAllow) { $cfg.web.lanAllow } else { '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16' }
  New-NetFirewallRule -DisplayName 'NetWatch Web' -Direction Inbound -Protocol TCP -LocalAddress $cfg.syslog.bind -LocalPort $cfg.web.port -RemoteAddress $lanFrom -Program $node -Action Allow | Out-Null
  Write-Host "Mạng nội bộ truy cập: https://$($cfg.syslog.bind):$($cfg.web.port)" -ForegroundColor Green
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
foreach ($i in 1..20) { try { Invoke-WebRequest "$url/api/auth" -UseBasicParsing -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { Start-Sleep 1 } }
if (-not $ok) { throw "Chưa mở được $url. Mã lỗi tác vụ: 0x$('{0:X}' -f (Get-ScheduledTaskInfo -TaskName NetWatch).LastTaskResult). Xem $Dest\data\netwatch.log" }
Write-Host "Đã chạy: $url" -ForegroundColor Green
Start-Process $url

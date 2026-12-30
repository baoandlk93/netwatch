#Requires -RunAsAdministrator
# Gỡ NetWatch. Mặc định giữ lại config và dữ liệu; thêm -DeleteData để xóa hết.
param([string]$Dest = 'C:\NetWatch', [switch]$DeleteData)
if (Get-ScheduledTask -TaskName NetWatch -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName NetWatch; Unregister-ScheduledTask -TaskName NetWatch -Confirm:$false }
Get-NetFirewallRule -DisplayName 'NetWatch Syslog', 'NetWatch Blocklist', 'NetWatch Web' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($DeleteData -and (Test-Path "$Dest\app\server.cjs")) { Start-Sleep 3; Remove-Item $Dest -Recurse -Force -Confirm }
Write-Host 'Đã gỡ NetWatch.'

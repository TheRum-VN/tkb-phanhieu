param([ValidateRange(1, 65535)][int]$Port = 8088)
$ErrorActionPreference = 'Stop'
$tkbInterpreter = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$tkbListeners = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
if ($tkbListeners.Count -eq 0) {
    Write-Host "Không có máy chủ đang chạy tại cổng $Port."
    return
}
$tkbListenerIds = @($tkbListeners.OwningProcess | Select-Object -Unique)
# On Windows a reloaded server can inherit a socket whose owner PID has exited.
$tkbPortPattern = '--port\s+' + $Port + '(?:\s|$)'
$tkbServerProcesses = @(Get-CimInstance Win32_Process | Where-Object {
    $_.CommandLine -match [regex]::Escape($tkbInterpreter) -and
    $_.CommandLine -match '\sapp\.py\s' -and
    ($_.CommandLine -match $tkbPortPattern -or $_.ProcessId -in $tkbListenerIds)
})
foreach ($tkbProcessId in $tkbListenerIds) {
    $tkbProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $tkbProcessId"
    if (($tkbProcess -and ($tkbProcess.CommandLine -notmatch [regex]::Escape($tkbInterpreter) -or $tkbProcess.CommandLine -notmatch '\sapp\.py\s')) -or
        (-not $tkbProcess -and $tkbServerProcesses.Count -eq 0)) {
        throw "Cổng $Port đang được dùng bởi ứng dụng khác; không dừng tiến trình đó."
    }
}
# Stop reloader parents before their children to prevent restarts.
$tkbServerIds = @($tkbServerProcesses.ProcessId)
$tkbRootIds = @($tkbServerProcesses | Where-Object { $_.ParentProcessId -notin $tkbServerIds } | Select-Object -ExpandProperty ProcessId)
foreach ($tkbProcessId in $tkbRootIds) { Stop-Process -Id $tkbProcessId -ErrorAction SilentlyContinue }
foreach ($tkbProcessId in $tkbServerIds) { Stop-Process -Id $tkbProcessId -ErrorAction SilentlyContinue }
Write-Host "Đã dừng máy chủ TKB tại cổng $Port. Dữ liệu vẫn được giữ."

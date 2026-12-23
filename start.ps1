param([switch]$Lan, [ValidateRange(1, 65535)][int]$Port = 8088, [switch]$Dev)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if ($Dev -and -not $PSBoundParameters.ContainsKey('Port')) { $Port = 8089 }
$tkbListeners = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
if ($tkbListeners.Count -gt 0) {
    Write-Host "Cổng $Port đang được sử dụng. Nếu TKB đang chạy, mở http://127.0.0.1:$Port."
    Write-Host "Để chuyển chế độ chạy, dừng TKB trước bằng: .\stop.ps1 -Port $Port"
    return
}
if (-not (Test-Path -LiteralPath '.venv\Scripts\python.exe')) {
    if (Get-Command py -ErrorAction SilentlyContinue) { py -3 -m venv .venv }
    elseif (Get-Command python -ErrorAction SilentlyContinue) { python -m venv .venv }
    else { throw 'Chưa tìm thấy Python. Hãy cài Python 3.11 trở lên rồi chạy lại.' }
    if ($LASTEXITCODE -ne 0) { throw 'Không tạo được môi trường Python.' }
}
& '.\.venv\Scripts\python.exe' -c "import importlib.util, sys; sys.exit(not all(importlib.util.find_spec(name) for name in ('flask', 'openpyxl', 'lxml', 'waitress')))"
if ($LASTEXITCODE -ne 0) {
    & '.\.venv\Scripts\python.exe' -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Không cài được thư viện.' }
}
$tkbBindHost = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
$tkbRunArgs = @('-X', 'utf8', 'app.py', '--host', $tkbBindHost, '--port', "$Port")
if ($Dev) { $tkbRunArgs += '--dev' }
& '.\.venv\Scripts\python.exe' @tkbRunArgs
# Ctrl+C and stop.ps1 can terminate the child with these exit codes on Windows.
if ($LASTEXITCODE -notin @(0, -1, -1073741510, 130)) { throw "Máy chủ TKB đã dừng với mã lỗi $LASTEXITCODE." }

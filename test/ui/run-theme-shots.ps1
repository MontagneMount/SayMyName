# 界面自检：明暗两种主题逐个界面截图并检查对比度（截图输出到 test\ui\screenshots\，不进仓库）
# 用法：先 npm run pack:dir，再 powershell -ExecutionPolicy Bypass -File test\ui\run-theme-shots.ps1
#       开发时可以加 -Dev：先 npm run build，直接用 node_modules 里的 electron 跑仓库代码，不用重新打包
param([string]$Exe = (Join-Path $PSScriptRoot '..\..\release\win-unpacked\M-shadow Studio.exe'), [switch]$Dev)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '_seed.ps1')
$data = New-SeedDataDir
$shots = Join-Path $PSScriptRoot 'screenshots'
New-Item -ItemType Directory -Force $shots | Out-Null
$env:APP_DATA_DIR = $data
$env:SMOKE_TEST = '1'
$env:SMOKE_SCRIPT = (Join-Path $PSScriptRoot 'theme-shots.cjs')
$env:SHOT_DIR = $shots
$env:SMOKE_FAKE_ASR = 'Can I have a large iced latte, please?'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$argv = @{}
if ($Dev) { $Exe = Join-Path $root 'node_modules\electron\dist\electron.exe'; $argv = @{ ArgumentList = '"' + $root + '"' } }
Start-Process -FilePath $Exe @argv -PassThru -Wait -RedirectStandardOutput "$data\out.txt" -RedirectStandardError "$data\err.txt" | Out-Null
$line = Get-Content "$data\out.txt" -Encoding UTF8 | Select-String 'SMOKE_SCRIPT_(RESULT|ERROR)' | Select-Object -Last 1
Remove-Item -Recurse -Force $data
Remove-Item Env:SMOKE_SCRIPT, Env:SHOT_DIR, Env:SMOKE_FAKE_ASR
if (-not $line) { 'FAIL 没有拿到自检结果'; exit 1 }
$json = ($line.Line -replace '^.*?SMOKE_SCRIPT_RESULT\s*', '')
if ($line.Line -match 'SMOKE_SCRIPT_ERROR') { $line.Line; exit 1 }
$r = $json | ConvertFrom-Json
$r.contrast | ConvertTo-Json -Depth 6
'shots: ' + $r.shots.Count
# 正文文字对比度至少 4.5:1（WCAG AA），按钮等大字至少 3:1
$bad = @()
foreach ($t in 'light', 'dark') {
  foreach ($v in $r.contrast.$t.PSObject.Properties) {
    if ($v.Name -eq 'confirmFocusRing') { continue }
    foreach ($k in $v.Value.PSObject.Properties) {
      if ($k.Value -ne $null -and [double]$k.Value -lt 4.5) { $bad += "$t/$($v.Name) $($k.Name) = $($k.Value)" }
    }
  }
}
if ($r.errors.Count) { 'ERRORS:'; $r.errors }
if ($bad.Count) { 'LOW CONTRAST (<4.5):'; $bad; exit 2 }
if ($r.errors.Count) { exit 1 }
'PASS 明暗主题截图完成，对比度都达标'

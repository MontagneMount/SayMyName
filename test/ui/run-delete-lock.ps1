# 界面自检：删除素材后立刻粘贴文本，确认不会锁死（规划 0.5）
# 用法（先 npm run pack:dir）：powershell -ExecutionPolicy Bypass -File test\ui\run-delete-lock.ps1
param([string]$Exe = (Join-Path $PSScriptRoot '..\..\release\win-unpacked\M-shadow Studio.exe'))
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:TEMP ('ms-e2e-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force "$data\media\d_e2etest1", "$data\recordings\d_e2etest1" | Out-Null
Set-Content "$data\media\d_e2etest1\audio.wav" 'x'
Set-Content "$data\recordings\d_e2etest1\s1-1.wav" 'x'
$store = @{
  settings = @{ autoTranslate = $false; autoTts = $false }
  lastDocId = 'd_e2etest1'
  spellingStats = @{}
  docs = @(@{ id = 'd_e2etest1'; title = 'E2E delete test'; sourceType = 'text'; createdAt = '2026-11-13T00:00:00Z'; playbackPath = $null; duration = 0; hasTiming = $false;
    segments = @(@{ id = 's1'; text = 'Hello world.'; start = 0; end = 1.5 }, @{ id = 's2'; text = 'This is a test.'; start = 1.5; end = 3 }) })
}
[IO.File]::WriteAllText("$data\store.json", ($store | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding($false)))
$env:APP_DATA_DIR = $data
$env:SMOKE_TEST = '1'
$env:SMOKE_JS = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'delete-lock.js'))
$p = Start-Process -FilePath $Exe -PassThru -Wait -RedirectStandardOutput "$data\out.txt" -RedirectStandardError "$data\err.txt"
$out = Get-Content "$data\out.txt" -Encoding UTF8 | Select-String 'SMOKE'
$out
'media dir exists after delete: ' + (Test-Path "$data\media\d_e2etest1")
'recordings dir exists after delete: ' + (Test-Path "$data\recordings\d_e2etest1")
$ok = ($out -match '"confirmDialogShown":true') -and ($out -match '"textareaFocused":true') -and ($out -match '"reimported":true') -and -not (Test-Path "$data\media\d_e2etest1")
Remove-Item -Recurse -Force $data
if ($ok) { 'PASS 删除后粘贴不锁死，文件已清理' } else { 'FAIL'; exit 1 }

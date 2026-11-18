# 界面自检共用：在临时目录里造一份带两篇素材和几个生词的数据目录，返回目录路径
function New-SeedDataDir {
  $data = Join-Path $env:TEMP ('ms-e2e-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Force "$data\media\d_e2etest1", "$data\recordings\d_e2etest1" | Out-Null
  Set-Content "$data\media\d_e2etest1\audio.wav" 'x'
  Set-Content "$data\recordings\d_e2etest1\s1-1.wav" 'x'
  # 老格式（2.1.5 之前）的跟读记录：启动时应被迁移到 recordings\d_e2etest1\index.json
  $recs = @()
  $scores = @(62, 71, 88)
  for ($i = 0; $i -lt 3; $i++) {
    $wav = "$data\recordings\d_e2etest1\s1-old$i.wav"
    Set-Content $wav 'x'
    $recs += @{ id = "rold$i"; at = ('2026-11-' + (8 + $i).ToString('00') + 'T02:00:00Z'); wavPath = $wav; duration = 1.2; score = $scores[$i]
      result = @{ score = $scores[$i]; breakdown = @{ accuracy = $scores[$i]; fluency = 70; volume = 80 }; stats = @{ wpm = 100 + 10 * $i } } }
  }
  $store = @{
    settings      = @{ autoTranslate = $false; autoTts = $false }
    lastDocId     = 'd_e2etest1'
    spellingStats = @{}
    docs          = @(
      @{ id = 'd_e2etest1'; title = 'E2E delete test'; sourceType = 'text'; createdAt = '2026-11-13T00:00:00Z'; playbackPath = $null; duration = 0; hasTiming = $false
        segments = @(@{ id = 's1'; text = 'Hello world.'; zh = '你好，世界。'; start = 0; end = 1.5; lastScore = 88; bestScore = 88; recordings = $recs }, @{ id = 's2'; text = 'This is a test.'; zh = '这是一个测试。'; start = 1.5; end = 3 })
      },
      @{ id = 'd_e2etest2'; title = 'Second sample'; sourceType = 'text'; createdAt = '2026-11-12T00:00:00Z'; playbackPath = $null; duration = 0; hasTiming = $false
        segments = @(@{ id = 's1'; text = 'Practice makes perfect.'; start = 0; end = 1.5 })
      }
    )
  }
  $utf8 = New-Object Text.UTF8Encoding($false)
  [IO.File]::WriteAllText("$data\store.json", ($store | ConvertTo-Json -Depth 8), $utf8)
  $words = [ordered]@{}
  $list = @(
    @('abandon', 'v. 放弃；抛弃', 'They had to abandon the car.'),
    @('benefit', 'n. 好处 v. 有益于', 'Exercise will benefit your health.'),
    @('curious', 'adj. 好奇的', 'Children are curious about everything.'),
    @('decline', 'v. 下降；拒绝', 'Sales declined last year.'),
    @('efficient', 'adj. 高效的', 'This is an efficient method.'),
    # 多放几个词：明暗两轮都要有“新词”可背（第一轮复习过的词这时还没到期）
    @('gather', 'v. 聚集；收集', 'People gather in the square.'),
    @('honest', 'adj. 诚实的', 'Please give me an honest answer.'),
    @('improve', 'v. 改进；提高', 'Reading will improve your English.'),
    @('journey', 'n. 旅程', 'The journey took three hours.'),
    @('narrow', 'adj. 狭窄的', 'The street is very narrow.'),
    @('observe', 'v. 观察', 'Scientists observe the stars.'),
    @('prefer', 'v. 更喜欢', 'I prefer tea to coffee.'),
    @('rapid', 'adj. 快速的', 'The city saw rapid growth.'),
    @('silent', 'adj. 沉默的', 'The room was silent.'),
    @('tidy', 'adj. 整洁的', 'Keep your desk tidy.'),
    @('valuable', 'adj. 宝贵的', 'Time is valuable.'),
    @('wander', 'v. 漫步；闲逛', 'We wander around the old town.')
  )
  $i = 0
  foreach ($w in $list) {
    $i++
    $words[$w[0]] = @{ word = $w[0]; zh = $w[1]; sentence = $w[2]; wrong = 1; peek = 0; seen = 1; correct = 0; createdAt = ('2026-11-{0:D2}T08:00:00Z' -f [Math]::Min($i, 12)) }
  }
  $vocab = @{ words = $words }
  [IO.File]::WriteAllText("$data\vocab.json", ($vocab | ConvertTo-Json -Depth 8), $utf8)
  return $data
}

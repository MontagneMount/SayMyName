# 素材包格式 `.mspack` v1

> 规划编号 1.1.6。扩展名跟着产品名走（`electron/brand.json` 的 `packExt`），新名字定下来后可以改成 `.<新名>pack`，格式本身不变。

## 1. 容器

标准 zip（任何解压工具都能打开）。软件用 [fflate](https://github.com/101arrowz/fflate)（MIT）读写。mp3 等已压缩文件用“存储”方式放进去，JSON 用 deflate 压缩。

```
manifest.json                 必须：包的说明
docs/<docId>.json             必须：每篇素材一份
audio/<docId>/<segId>.mp3     可选：每句配音
media/<docId>.<ext>           可选：原声音频（mp3/m4a/aac/ogg/opus/wav/flac），注意版权
```

## 2. manifest.json

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `format` | `"mspack"` | 是 | 固定值 |
| `version` | 整数 | 是 | 格式版本，目前是 `1`。软件只导入不高于自己支持版本的包 |
| `kind` | `"docs"` | 否 | 包类型，默认 `docs`。`wordlist`（词库）预留给 1.2.x / 3.4 |
| `id` | 字符串 | 是 | 包 id，只能用 `A-Z a-z 0-9 _ -`，最长 64 |
| `title` | 字符串 | 是 | 包名 |
| `author` / `license` / `source` / `level` / `description` / `createdAt` | 字符串 | 否 | 作者、许可证（例如 `CC0-1.0`、`CC-BY-4.0`、`original`）、来源、CEFR 等级、简介、ISO 时间 |
| `tags` | 字符串数组 | 否 | 标签 |
| `app` | `{ name, version }` | 否 | 生成这个包的软件 |
| `docs` | 数组 | 是 | 每项 `{ id, file: "docs/<id>.json", title, level, segments, hasAudio, hasMedia }`；`file` 必须正好等于 `docs/<id>.json` |

## 3. docs/&lt;docId&gt;.json

沿用软件里素材的结构，但**去掉本机字段**：`id`、`sourcePath`、`playbackPath`、录音（`recordings`、`lastRec`、`attempts`）、`ttsFile` 等，以及任何看起来像绝对路径的字符串。

```json
{
  "title": "My Morning",
  "sourceType": "text",
  "level": "A2",
  "duration": 6.5,
  "hasTiming": true,
  "media": "media/d_abc.mp3",
  "segments": [
    { "id": "s1", "idx": 0, "text": "I wake up at seven.", "zh": "我七点起床。",
      "start": 0, "end": 2.4, "timed": true,
      "audio": "audio/d_abc/s1.mp3", "ttsDuration": 2.1, "ttsVoice": "en-GB-SoniaNeural", "ttsRate": 1 }
  ]
}
```

- `segments[].id` 同样只能用安全字符；`audio` 必须正好是 `audio/<docId>/<segId>.mp3`。
- `media` 必须是 `media/<docId>.<允许的扩展名>`。

## 4. 导入规则（安全）

1. 包文件 ≤ 512 MB；解压后总大小 ≤ 1 GB；单个文件 ≤ 300 MB；JSON ≤ 20 MB；文件数 ≤ 20000；素材 ≤ 500 篇。大小按 zip 目录里声明的解压大小判断，不先解压。
2. 包内任何路径含 `..`、`.`、空段、以 `/` 或盘符开头、含反斜杠或控制字符，**整个包拒绝**（防 zip slip）。
3. 软件只读取 manifest 声明的文件，写盘路径全部由软件自己生成，不使用包里的文件名。
4. 先全部校验，校验通过才写盘，避免导入一半。
5. 每篇素材分配新 id；配音写进 `userdata/tts/pack_<新id>_<segId>.mp3`（不沿用包里的缓存 key，防止冒充别的句子的配音缓存）；原声写进 `userdata/media/<新id>/source.<ext>`。
6. 导入后的素材带 `pack: { id, title, version, docId, license, source, author }`，方便追溯来源。
7. 每篇 `docs/<id>.json` 可以带可选的 `attribution: { author, source, license }`（字符串）：再次导出别人包里的素材时保留原始署名；导入时优先用它，没有再用 manifest 上的。导出的几篇署名都一样时 manifest 也写这一份。旧版本软件会忽略这个字段。

## 5. 兼容性约定

- 新增**可选**字段不升版本；旧软件会忽略不认识的字段。
- 改变已有字段含义或新增必填字段才升 `version`，并且新软件要继续能读旧版本。

JSON Schema：[`mspack.schema.json`](./mspack.schema.json)（软件里用手写的等价校验 `electron/lib/packs.js#validateManifest`，不引入 ajv）。


## 网页版（3.2，Q84）

网页版读写同一个格式，但只处理文字：导出的包没有 `audio/`、`media/`（`hasAudio` / `hasMedia` 都是 false，`app.version` 为 `web`）；导入桌面版的包时只解压 JSON，句子的 `audio` 和素材的 `media` 跳过，并告诉用户跳过了几句配音。校验规则（版本、大小上限、路径安全、新 id）和桌面版一致，见 `src/platform/webPack.js` 和 `test/unit/webpack.test.mjs`。

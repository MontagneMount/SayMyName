resources\models\ 放随安装包内置的 Whisper 模型（可选，不进 git 仓库）。

不放模型也可以：首次跟读评分时会从 hf-mirror.com 下载到用户数据目录的 models\ 里。
想做离线版：npm run prepare:models（脚本 scripts/fetch-models.mjs），
会下载 Xenova/whisper-small.en 的量化 ONNX 文件到 resources\models\Xenova\whisper-small.en\。

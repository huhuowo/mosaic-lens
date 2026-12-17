# Mosaic Lens · 像素镜

**马赛克里还能认出几个字？** 用本机字体重画中文，按测得的方格重新取样，逐字列出误差、同分候选和整句差异。可作为 Codex 技能使用，也能在浏览器里离线运行。

[下载离线网页](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens.html) · [下载 Codex 技能](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens-skill.zip) · [Python 用法](python/README.md) · [版本与校验值](https://github.com/huhuowo/mosaic-lens/releases/latest)

## 先试一题

下载 HTML 后用浏览器打开。右上角可选「随机短句」或「随机十字」。后者从 3,755 个常用字中独立抽十次，没有句意提示。每个字约 48 像素高，每个 19 × 19 的色块只保留中心一个像素。先点「开始比对」，再点「揭晓原文」。评分时用整张常用字表，答案只用于出题和揭晓。

- **□** 表示有多个字同为最低误差。点字位可看部分候选。揭晓后能看原字的排名和同分数。
- **导入图片** 后拖选一行文字。测完网格还需要核对字数、字距、基线、前背景色和取色方式。可选左上、中心、均值，支持多字体比较和本机字体文件。
- **比较候选句** 会把每句重新打码，标红模拟结果与实测不一致的格子。低误差说明能解释这组色块，同一组色块可能有多种解释。

## 给不能运行脚本的 AI

比对后展开「给 AI 的候选文本」，全选并复制。文本含每个字位的所有并列首选，以及前 24 名中最多 8 个误差相差不超过一个灰度级的备选。没有原图、文件名、手填句子或揭晓答案。候选字本身仍可能暴露信息，请先检查。把 AI 提出的两种读法放回网页比较，看看哪些差别能从图里验证。

## 让 AI 使用

解压技能包，把其中的 `mosaic-lens` 文件夹放入 `~/.codex/skills/` 或自定义的 `$CODEX_HOME/skills/`。确保目录下直接有 [SKILL.md](SKILL.md)。在技能目录中用 Python 3.10+ 安装 [依赖](python/requirements.txt)。自动测网格还需要 Node.js 18+。Windows 示例为技能单独建一个环境。

```powershell
python -m venv "$env:LOCALAPPDATA/MosaicLens/venv"
& "$env:LOCALAPPDATA/MosaicLens/venv/Scripts/python.exe" -m pip install -r python/requirements.txt
```

在新会话里可以这样说。

> 用 $mosaic-lens 核对我有权处理的这张截图。从清晰的同字号文字校准字体，逐行给候选。分开写哪些字是像素选出的、哪些靠语境推测，用 □ 标出还不能判断的位置。把有争议的两种读法都重新打码比较。

也可以直接让其他工具调用 [命令行](python/README.md)。`scan.py` 测量网格，`calibrate.py` 对照已知明文，`batch.py` 按布局逐行输出 JSON。支持多字体、字体集合、可变字重、缺字排除、缩放前坐标以及本机字形缓存。Python 版目前按单点取样，区域均值可用网页。

## 「编码」是什么

同一个字换字体、字号或方格起点，留下的灰度就会变。像素镜缓存的是指定字体和字号的字形，再按每个字位的实际网格算出一串预测灰度。把这些灰度与截图对齐，就能比较假设。缓存可在不同图片间复用。

Python 默认检查 20,992 个基本汉字码位。加 `--extended` 可扩到 27,584 个，缺字自动跳过。也可给 `--charset` 自定义字表。网页支持常用、基本、扩展和自定义字表，浏览器可能用其他字体补缺。需要确认真实覆盖率时用 Python。

## 粗格实验

固定样本含一行合成短句和一行随机字串。已知微软雅黑、48 像素字号和位置，格距 20，取左上角，JPEG 质量 78。每字仅用 4 或 6 个采样点，在 27,584 个字中搜索。首次测试在核对答案前保存了输出。脚本会重新生成样本并单独启动匹配进程，不传答案或比较句。

| 样本 | 正确且唯一第一 | 正确字并列第一 | 正确字未排第一 |
| --- | ---: | ---: | ---: |
| 合成短句，10 字 | 2 | 7 | 1 |
| 随机字串，10 字 | 2 | 8 | 0 |

短句第 5 字的首选仅领先约 0.02 个灰度级，正确字排第二。随机字串末位有 **1,670 个字同分**。只看第一名会漏掉这些差别。在 `batch.py` 输出中用 `runner_up_gap` 看前两名的差距，用 `within_margin` 看指定误差范围内还有多少候选。

```powershell
$py = "$env:LOCALAPPDATA/MosaicLens/venv/Scripts/python.exe"
& $py python/challenge.py --font C:/Windows/Fonts/msyh.ttc
& $py python/challenge.py --font C:/Windows/Fonts/msyh.ttc --seed 138
```

实验脚本只在 `within_one_gray_level` 中汇总一个灰度级以内的字数。加 `--reveal` 可在计分后看合成答案。给 `--seed` 会把两行都换成从字体支持的基本区抽取的随机字。下表每款字体分别跑了 138、313、951、7021、9347 五个种子，每个种子 20 字。检索时仍用完整扩展字表。

| 本机字体 | 正确且唯一第一 | 正确字并列第一 | 正确字未排第一 |
| --- | ---: | ---: | ---: |
| 微软雅黑 | 42 | 58 | 0 |
| 楷体 | 32 | 66 | 2 |
| 等线 | 38 | 59 | 3 |

这些数据只描述本次合成实验。字体文件、FreeType 和 JPEG 实现都可能改变结果。已知字体和布局会降低难度，实际截图还要估计这些参数。纯色涂抹、模糊滤镜、缺失像素和不规则遮挡超出当前模型。混排和可变字距应先分段。没有可靠依据时，请保留不确定性。

## 从源码运行

```sh
node build.mjs
node --test tests/grid.test.cjs tests/engine.test.cjs
```

单文件生成在 `dist/mosaic-lens.html`。可选浏览器回归用 `node tests/browser.cjs`，需要可解析的 `playwright-core` 和本机 Edge。Python 的小样本回归、字体校准与布局参数见 [脚本说明](python/README.md)。

## 相关项目与使用范围

同类工具已有 [wechat-mosaic-cracker](https://github.com/PASSIONYOUNGZ/wechat-mosaic-cracker) 和 [pikachu](https://github.com/zhangtianle/pikachu) 等面向 AI 的方案，也可以参考 [wechat-mosaic](https://github.com/enoughnow/wechat-mosaic) 的网页方式。这里独立实现了网页、命令行和技能，侧重可复核的逐格证据与同分报告。未做跨项目准确率排名。

仅处理你有权分析的图片。网页和匹配脚本在本地计算，无需模型密钥。使用第三方 AI 客户端时，另行确认该客户端对附件和工具输出的处理方式。请勿公开原图、分析日志或字形缓存。本项目采用 [MIT 许可证](LICENSE)，不附带字体，字体使用与分发遵循各自授权。

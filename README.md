# 像素镜 · Mosaic Lens

像素镜是一款可离线使用的**微信截图马赛克文字还原工具**。它用本机字体重画文字，按原图的方格重新打码，找出最接近的候选字。你可以自己比对整句话，也可以让 AI 帮忙。

[**下载离线网页**](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens.html)　·　[Codex 技能](#让-ai-使用)　·　[Python 命令行](python/README.md)　·　[English](README.en.md)

**v0.3.0**　支持简繁混排和多字体比对。点一下替代字，就能看「发」「發」「髮」哪一个更符合原图。[简繁实测](#简繁字和字体怎么区分) · [数字与符号](#混排与数据) · [每版更新](CHANGELOG.md)

## 这句话里，哪几个字能认出来？

下面是一道合成盲测。每列对应一个字，最上面是它留下的 4 或 6 个灰度值。每个位置都试过 27,584 个汉字。如果有多个字并列第一，就留一个 **□**。

[![合成短句的逐字比对。第 1、5、6 位各有一个首选，分别是爷、㬼、藏。其余位置有 4 到 607 个字同分。](docs/samples.svg)](docs/experiments.md)

<details>
<summary><strong>揭晓原文，看看为什么连唯一的首选也会错</strong></summary>

原文是 **爷爷把流星藏进了衣柜**。

- **同一个字，结果不同。** 第一个「爷」有 6 个采样点，独占第一。第二个「爷」刚好落在网格的另一个位置，只剩 4 个点，和另外 580 个字并列。
- **第五个字认错了。** 生僻字「㬼」排第一，「星」排第二，两者的灰度误差只差约 0.021。读到「流星」时，语境帮了忙。
- **把「流星」换成「水星」或「行星」呢？** 我们把这三句话分别打码。50 个位置的模拟灰度逐个相同。只凭这张图，选不出是哪一句。

[看逐字数据和复现实验](docs/experiments.md)

</details>

## 先试一题

下载 [mosaic-lens.html](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens.html)，保存后用浏览器打开。无需安装 Python、注册账号或填写 API 密钥。

1. 右上角选 **随机短句**，或选 **随机十字** 去掉语义提示。
2. 点 **开始比对**。先看能读出几个字，再点 **揭晓原文**，查看原字的排名与同分数。
3. 点 **换一题** 继续。这两种中文题每次用 3,755 个常用字比对。上图是单独的 Python 实验。

## 简繁字和字体怎么区分？

右上角选 **简繁混排**，点 **开始比对**。试试读出类似 `订单與訂單 A7` 的一行，再按下面两步核对。

1. **先换字体。** 在「本机字体」里多选几款，查看同一张图中哪款字体的误差更低。优先用同图清晰文字核对字体。浏览器可能自动补字，Python 会报告缺字。
2. **再换一个字。** 展开「当前候选的简繁对应」，点一个替代字。比如把「與」换成「与」，网页会并排显示两句的灰度误差。原候选和手动比较句都保留。同分时，图片不足以区分这两句。

| 检索字表 | 适合哪种情况 |
| --- | --- |
| 简繁混排 | 不确定字形，或同一句里有「发票」和「發票」。 |
| 简体优先、繁体优先 | 已知主要书写习惯，想调整同分时的顺序。两种模式仍会搜索另一种写法。 |

三档都包含 5,163 个汉字、95 个可打印 ASCII 字符和 26 个中文标点及符号。遇到生僻字，可在「补充字符」里加入。对应关系来自 [Unihan](https://www.unicode.org/reports/tr38/tr38-39.html#SCTC)。例如「发」对应「發、髮」，究竟是哪一个要回到图片和上下文判断。

**实测中的一次并列**　用微软正黑体排出 `理髮發票 52`，第 5 位空格和竖线都能得零误差。三种字体的 9 张 Python 合成图里，75 个字位有 72 个没有并列分歧。[查看字体、参数和三组粗格反例](docs/scripts.md)

## 混排与数据

右上角选 **中英混排** 或 **数字与符号**，点 **开始比对**，再揭晓原文。导入自己的图片时按内容选「检索字表」。混排默认按实际字宽排版。

| 例如 | 选哪一档 | 需要留意 |
| --- | --- | --- |
| `订单 A7-03，合计 28.50 元` | 混排 | 含 3,755 个常用汉字、95 个可打印 ASCII 字符和 26 个中文标点及符号。 |
| `O0 I1l` | 字母数字与标点 | 区分大小写。空格也算一位，图中这类组合可能有多种读法。 |
| `2026-09-18`、`03.50` | 数字与符号 | 确定是日期时可填 `####-##-##`，两道横线由你指定。 |

字符数包括首尾空格。`␣` 是空格的显示标记，复制时取「当前候选」里的原文。格式提示里 `#` 表示数字，`A` 和 `a` 分别表示大、小写字母。想检查标点时，请留空提示，避免提前给出答案。

变宽搜索只保留部分整句。粗格实验中，`订单 Wi-27.50` 和 `订单 Wi-27,50` 都能产生零误差。[命令行、格式说明与反例](python/MIXED.md)

## 微信截图怎么解马赛克？

| 在网页里做什么 | 怎么判断参数是否合适 |
| --- | --- |
| **导入图片**，拖选一行打码文字 | 尽量用原图，避开头像、气泡边缘和相邻行。只分析你有权处理的图片。 |
| **调整参数**，在放大图上对齐网格 | 绿线对准色块边缘，黄线对准字位。对照同图清晰文字估计字体、字号和字距。自动测格后仍需要核对。 |
| **开始比对**，点开拿不准的字 | 可切换本机字体。等宽模式显示每字前 24 个候选，完整并列首选见「给 AI 的候选文本」。 |
| **比较候选句**，每行填一种读法 | 每句字数须与选区一致。差异图越红，模拟值与原图相差越大。两句同分时，保留两种可能。 |

> [!TIP]
> **结果几乎全是 □？** 先检查最右边的网格有没有偏，再核对字数、字号和取色方式。网页支持左上、中心和均值。只有几个字仍然同分时，可能是这些格子确实分不出它们。

图片与字体在本机计算。适合单行方块像素化文字。混排请核对字数、空格和字体，字体替换、连字与缩放都可能改变结果。纯色涂抹、模糊滤镜、人脸和视频不在支持范围内。

## 让 AI 使用

**普通聊天助手**　比对后展开「给 AI 的候选文本」，全选复制。等宽模式给出逐字备选，混排模式给出整句和误差。候选本身也可能透露原文，分享前请检查。让 AI 给出两种读法，再放回网页复算。

**Codex**　[下载技能包](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens-skill.zip)，将里面的 `mosaic-lens` 文件夹解压到 `~/.codex/skills/`。如果自定义了 `CODEX_HOME`，就用该目录下的 `skills/`。装好依赖后，在新会话里试试这句话。

> 用 $mosaic-lens 核对这张截图。先用同图清晰文字校准字体，再逐行给候选。请标出哪些字靠语境猜出来，不能判断的地方用 □。把有争议的两种读法都重新打码比较。

<details>
<summary><strong>安装依赖与自测</strong>　Windows / macOS / Linux</summary>

需要 Python 3.10+ 和本机中文字体。仅自动测网格的 `scan.py` 需要 Node.js 18+。下列命令在解压技能包后执行。

**Windows · PowerShell**

```powershell
$root = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { "$HOME/.codex" }
Set-Location "$root/skills/mosaic-lens"
$venv = "$env:LOCALAPPDATA/MosaicLens/venv"
python -m venv $venv
$py = "$venv/Scripts/python.exe"
& $py -m pip install -r python/requirements.txt
& $py python/selftest.py --font C:/Windows/Fonts/msyh.ttc
```

**macOS / Linux**

```sh
cd "${CODEX_HOME:-$HOME/.codex}/skills/mosaic-lens"
python3 -m venv "$HOME/.venvs/mosaic-lens"
. "$HOME/.venvs/mosaic-lens/bin/activate"
python -m pip install -r python/requirements.txt
```

在 macOS / Linux 上，把 `python python/selftest.py --font FONT` 中的 `FONT` 换成本机中文字体文件的路径。让助手使用刚创建的虚拟环境。安装正确时，自测会输出两句误差和通过提示。

</details>

## 粗格实验

用已知字体和布局测试 300 个随机字，**112 个正确且独占第一，183 个正确但并列第一，5 个没排到第一**。这是三款字体在特定打码参数下的合成结果。实际截图还要估计字体、缩放和取色方式。

[实验方法与逐字体数据](docs/experiments.md) · [命令行参数与 JSON 字段](python/README.md) · [从源码构建和测试](docs/experiments.md#从源码运行)

## 相关项目

同类工具包括 [wechat-mosaic-cracker](https://github.com/PASSIONYOUNGZ/wechat-mosaic-cracker)、[pikachu](https://github.com/zhangtianle/pikachu) 和 [wechat-mosaic](https://github.com/enoughnow/wechat-mosaic)。像素镜独立实现，重点是保留同分候选，让人和 AI 都能核对推断。

[代码 MIT 许可证](LICENSE) · [简繁数据许可](python/LICENSE-UNICODE.txt) · [版本与 SHA-256 校验值](https://github.com/huhuowo/mosaic-lens/releases/latest) · 不附带字体，字体使用与分发遵循各自授权。

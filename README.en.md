# Mosaic Lens · 像素镜

**A universal Agent Skill for reading pixelated text in screenshots** (built on the standard `SKILL.md` format; compatible with Codex, Claude Code, Antigravity, and other Skill-enabled AI agents). Attach an image you have permission to analyze and invoke `mosaic-lens`. The agent measures the grid, renders candidates in local fonts, then pixelates competing readings to show which characters the image can distinguish.

[**Download the Skill**](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens-skill.zip) · [**Try Offline Demo**](#try-it-locally) · [Installation](#installation) · [SKILL.md](SKILL.md) · [中文](README.md)

![3-step workflow demo of Mosaic Lens on a real 20 px synthetic line: measure the grid, match 20,992 local-font characters to lock □ 议 改 到 □ □, then re-pixelate competing readings — ruling out 四点 with red diff blocks while honestly flagging 三点 and 五点 as an exact tie](docs/demo-hero-en.gif)

> Use the mosaic-lens skill to check this screenshot line by line. Calibrate the font from visible text. Mark uncertain characters with □, test two competing readings and tell me which blocks differ.

**v0.3.0** supports mixed Simplified and Traditional Chinese, Latin letters, digits, spaces and punctuation across multiple fonts. [Changelog in Chinese](CHANGELOG.md)

## How it works

Instead of guessing from blurry pixels, Mosaic Lens runs a deterministic **Measure → Match → Re-pixelate** loop (shown above on `会议改到三点`):

1. **Measure & calibrate**: Fit the mosaic block pitch and grid origin, then calibrate local font, size and advance against clear text in the same image.
2. **Forward-match in local fonts**: Render candidates on the exact grid. Lock unique matches (`议 / 改 / 到`) and explicitly mark ties with **□** instead of fabricating certainty.
3. **Re-pixelate competing readings**: Pixelate each proposed sentence side-by-side against the blocks — highlight mismatches in red to eliminate wrong guesses (`四点`, RMSE 59.1), while keeping genuine ties (`三点` vs `五点`, both RMSE 0.18) open for context.

## Installation

Extract the archive into your agent's skills directory (for example `~/.codex/skills/`, `$CODEX_HOME/skills/`, `~/.claude/skills/`, or any directory compatible with `SKILL.md`). Check that `mosaic-lens/SKILL.md` and `mosaic-lens/python/` sit side by side. Use Python 3.10+ and a local Chinese font. Automatic grid detection also needs Node.js 18+.

From the skill directory, activate your Python environment and run the synthetic test.

```sh
python -m pip install -r python/requirements.txt
python python/selftest.py --font /path/to/chinese-font.ttf
```

Start a new agent conversation and try the prompt above (in clients with explicit skill syntax, you can also call `$mosaic-lens` or `/mosaic-lens`). The scripts run locally. Chat clients may send attachments or outputs to a provider. For local-only use, try the [offline browser demo](#try-it-locally) or the [Python scripts](python/README.md). The demo interface is in Chinese.

## How much can you read?

Each column below represents one character. The top row shows the measured gray levels. A square in the middle row means several candidates shared the lowest error. The last row counts them, including the first match.

![A synthetic line with ten character positions. Only positions one, five and six have a single best match.](docs/samples-en.svg)

<details>
<summary><strong>Reveal the sentence and the incorrect match</strong></summary>

**爷爷把流星藏进了衣柜** means “Grandpa hid a shooting star in the wardrobe.”

- The opening character 爷 appears twice. Six samples made the first occurrence a unique match. The second fell at a different grid offset, leaving four samples and 581 equally good matches.
- The fifth character 星 came second, just 0.021 gray levels behind 㬼 in root mean square error.
- Replacing 流星 (shooting star) with 水星 (Mercury) or 行星 (planet) produced exactly the same 50 simulated values. Context can suggest a reading, but the image cannot settle this choice.

This Python trial used a known font and layout. Across 300 additional random characters in three fonts, the correct character ranked first alone 112 times, tied for first 183 times and missed first place 5 times. See the [reproduction notes in Chinese](docs/experiments.md).

</details>

## Why some characters lock in and others never can

These two real-data animations (`msyh.ttc`, 48 px, 20 px blocks) illustrate the exact boundary between what pixels prove and what requires context:

**1. Half-block phase offset (1 unique match → 581 ties for the exact same character)**  
Because `50 px` advance is not a multiple of `20 px` blocks, even slots shift by half a block (`+10 px`). Sliding the grid right pushes the 3rd sample column outside the glyph, collapsing `爷` from 6 samples to 4 and expanding into a 581-character equivalence cloud.

![Same character 爷 shifted by half a block: 6 samples drop to 4, expanding from 1 top match to 581 ties](docs/demo-shift-en.gif)

**2. Zero-error collision (identical 50 blocks until a +1 px shift)**  
On the original grid (`x = 16, 36`), `流星`, `水星` and `行星` yield the exact same 50 simulated blocks (full-line RMSE `0.1306`). Shifting the grid by just `+1 source px` separates them immediately (`流 255→33`, `水 255→244`, `行` unchanged) — but a saved screenshot offers no second observation.

![流星 / 水星 / 行星 yield the exact same 50 blocks on the original grid and only separate when the grid shifts by +1 pixel](docs/demo-collision-en.gif)

## Try it locally

1. Save [mosaic-lens.html](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens.html) and open it in a browser. You need a local Chinese font. No server or API key is required.
2. Choose **随机短句** for a sentence or **随机十字** for ten random characters. Click **开始比对** to search, then **揭晓原文** to reveal the answer. The browser generates a fresh trial with a 3,755-character alphabet.
3. For your own image, choose **导入图片** and drag over one line of evenly spaced Chinese text. Check the green block boundaries and yellow character guides. Match the font, size, spacing, baseline and sampling mode to your image.
4. Click **开始比对**. Select a character position to see the top 24 results. Under **比较候选句**, enter one proposed reading per line, then click **比较句子**. Redder blocks indicate larger differences.

**给 AI 的候选文本** lists all ties and selected close alternatives for a text assistant. Review it before sharing. Even without the screenshot, the list can reveal sensitive text.

## Simplified and Traditional Chinese

Choose **简繁混排** to try a line such as `订单與訂單 A7`. Compare several local fonts on the same crop. Under **当前候选的简繁对应**, click an alternative character to score both lines with only one position changed. The original reading stays intact. A [Unihan](https://www.unicode.org/reports/tr38/tr38-39.html#SCTC) mapping such as 发 → 發 or 髮 tells you which alternatives to test. It cannot identify the source character by itself.

The `han`, `hans` and `hant` alphabets all search 5,163 Han characters, 95 printable ASCII characters and 26 additional symbols. The last two change tie order in favor of Simplified or Traditional forms. Python reports missing glyphs. Browsers may silently use fallback fonts.

In nine synthetic Python trials with three fonts and known layouts, all nine first readings matched the source. Three of the 75 positions also matched other symbols. [Cross-font tests and coarse-grid counterexamples](docs/scripts.md)

## Mixed lines and numbers

Choose **中英混排** or **数字与符号** to try the new blind trials. For your own line, select the mixed, printable ASCII or numeric alphabet. Count every space, including leading and trailing spaces. The page marks spaces with `␣` and keeps a separate copyable string.

An optional pattern such as `####-##-##` supplies both hyphens. Leave it blank to test punctuation. Proportional search keeps a limited set of full lines. Even a zero error can be ambiguous. In a coarse trial, `27.50` and `27,50` matched the same blocks. [Python examples and limitations](python/MIXED.md)

## Python scripts

Use `scan.py` to estimate the grid, `calibrate.py` to fit visible text, `batch.py` to rank fixed-width candidates and `mixed.py` for proportional lines. See the [CLI reference in Chinese](python/README.md) for worked examples.

Solid redaction, blur, faces and video are outside the scope of this Skill.

Code is under [MIT](LICENSE). Unihan data ships under [Unicode License V3](python/LICENSE-UNICODE.txt). No font files are included.

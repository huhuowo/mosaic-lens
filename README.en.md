# Mosaic Lens

[中文](README.md) · [Download the offline HTML](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens.html) · [Codex skill](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens-skill.zip) · [Releases and checksums](https://github.com/huhuowo/mosaic-lens/releases/latest)

Mosaic Lens finds possible readings of **pixelated Chinese text in WeChat screenshots**. It renders characters in a local font, applies the same pixel grid, then checks which candidates explain the observed blocks. The interface is in Chinese.

**v0.3.0** adds mixed Simplified and Traditional Chinese, single-character comparisons and multi-font ranking. [Changelog in Chinese](CHANGELOG.md)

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

## Codex and Python

Extract the [skill archive](https://github.com/huhuowo/mosaic-lens/releases/latest/download/mosaic-lens-skill.zip) into `~/.codex/skills/` or `$CODEX_HOME/skills/` so that `mosaic-lens/SKILL.md` is directly inside the skills directory. Use Python 3.10+ for the matcher. Only grid detection needs Node.js 18+. See [setup commands](README.md#让-ai-使用).

> Use $mosaic-lens to calibrate the font from visible text in this screenshot. Report ties separately from contextual guesses. Compare two plausible readings against the blocks and use □ where the evidence is inconclusive.

From the skill or repository directory, with your Python environment active, run the synthetic test using a local Chinese font.

```sh
python -m pip install -r python/requirements.txt
python python/challenge.py --font /path/to/chinese-font.ttf --reveal
```

Use `scan.py` to estimate the grid, `calibrate.py` to fit a visible reference line and `batch.py` to rank candidates. See the [CLI reference in Chinese](python/README.md) for parameters and examples. The fixed-width Python matcher samples points. Use `mixed.py` for proportional lines, including block averages.

Only analyze images you have permission to process. Solid redaction, blur, faces and video are outside the scope of this tool. Images are processed locally. Third-party AI clients may send attachments or tool output to their providers.

Code is under [MIT](LICENSE). Unihan data ships under [Unicode License V3](python/LICENSE-UNICODE.txt). No font files are included.

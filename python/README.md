# 本地脚本

**按字宽选工具**　数字、大小写、空格与汉字混排，先看 [mixed.py 与格式提示](MIXED.md)。下文的 `batch.py` 和 `mosaic_lens.py` 适用于等宽字位，取单点。可选 `--alphabet mixed`、`--alphabet ascii` 或 `--alphabet numeric`，用 `--extra` 补字符。简繁混排可用 `--alphabet han`、`hans` 或 `hant`。这三档都搜索 5,284 个字符，后两档调整同分时的优先顺序。给 `selftest.py` 加 `--alphabets` 可验证六套字表。

**先看像素，再看对应关系**　等宽结果的 `variants` 列出各字位第一候选的简繁对应。`position` 从 1 开始计数，`simplified`、`traditional` 表示可能的对应字，空串表示该方向未收录其他写法。首选有并列时仍须核对 `positions`。底层表来自 Unicode 17.0.0 Unihan，随包附 [Unicode License V3](LICENSE-UNICODE.txt)。[多字体测试和混排示例](MIXED.md)

用 Python 3.10+，在仓库根目录执行。仅 `scan.py` 需要 Node.js 18+。安装依赖后，所有计算都在本地完成。字体来自本机，以下示例使用 Windows 的微软雅黑和楷体，可换为本地中文字体。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r python/requirements.txt
.\.venv\Scripts\Activate.ps1
python python/selftest.py --font C:/Windows/Fonts/msyh.ttc --save-demo demo.png
python python/scan.py demo.png --reference 210 72
python python/batch.py demo.png python/example.json --font C:/Windows/Fonts/msyh.ttc --font C:/Windows/Fonts/simkai.ttf --cache "$env:LOCALAPPDATA/MosaicLens/cache" --extended --evidence
```

在 macOS / Linux 可执行 `python3 -m venv .venv`、`source .venv/bin/activate`、`python -m pip install -r python/requirements.txt`。替换为本机字体路径和本地缓存目录。若无法使用激活脚本，直接用环境内的解释器运行各命令。演示图文件已存在时，去掉 `--save-demo demo.png` 即可只运行测试。

## 逐步查看

- `selftest.py` 先画「春风吹来」，按网格取一个像素填满每格，再将 210 × 72 的图非等比放大到 315 × 144。示例布局已知，目标是在原字体下让正确句排在「春雨吹来」前面。它只检查在给定模型下能否复现。
- `scan.py IMAGE --box X Y W H` 估计方格周期与相位。支持多个选区；有缩放且知道原始尺寸时加 `--reference W H`，所有框按参考画布输入。示例回到原始尺寸后应得到格距约 4，网格原点约 (2,1)。无法测出方格时返回 null。
- `calibrate.py IMAGE --text 明文字串 --font FONT --size 36 --x 12 --baseline 49 --advance 45.5` 在同一张图未打码的文字附近搜索。可传多个 `--font`。若最优参数在边缘，先复核初值。只有一个字时字距无法推断。
- `batch.py IMAGE LAYOUT --font FONT` 按 [布局](example.json) 比较多行。`LAYOUT` 用 `-` 可从标准输入读取。默认输出每行一个 JSON 对象，`fonts` 里保留各字体结果。一个字体无法用于整句对比时会退出报错。使用部分输出前检查退出码。字体共享同一字重和集合序号，参数不同的字体应分次运行。
- `mosaic_lens.py` 可以不写布局文件。与合成示例等价的单行命令如下。

```powershell
python python/mosaic_lens.py demo.png --font C:/Windows/Fonts/msyh.ttc --size 36 --reference 210 72 --block 4 --origin 2 1 --offset 0.5 1.5 --row 2 --rows 14 --x 12.75 --baseline 49 --advance 45.5 --count 4 --fg 20 --bg 240 --gamma 1.2 --chars 春风吹来雨花开山水 --top 3 --compare 春风吹来 --compare 春雨吹来 --json --evidence
```

## 布局与字形

`defaults` 放共享字段，`lines` 中的对象按行覆盖。布局只接受数值字段、坐标对及等长比较句，不接受代码或文件路径。使用一套固定坐标系，左上为 (0,0)，单位是像素。

| 字段 | 含义 |
|---|---|
| reference | 原始宽高。输入为按整幅缩放后的图时，用它映射回原坐标 |
| block, origin | 整数方格边长和第 0 列、第 0 行的左上角。原点默认 [0,0] |
| row, rows | 采样格首行编号和行数，从 0 编号 |
| offset | 原图取色偏移，向下取整。默认 [0.5,0.5] 对应每格左上像素 |
| radius | 截图实测取格子中心周围的半径，默认 1 即 3 × 3。跨格时需减小 |
| size, x, baseline | 字号、首字起点、基线纵坐标 |
| advance, count | 相邻字起点距离、等宽字数。第 i 字从 floor(x + i × advance) 起 |
| fg, bg, gamma | 前背景灰度为 0 到 255。预测值为 bg + (fg − bg) × (字形覆盖率 / 255) ^ gamma |
| weight, face_index | 可变字体的 wght 轴值、集合中的字面序号（默认 0） |
| margin | 统计与首选 RMSE 相差不超过该值的候选个数，默认 1 灰度级。设为 0 只统计同分 |
| compare | 可选的候选句数组。每句的码位数须与 count 一致 |

FreeType 禁用 hinting 后按单字渲染。默认比较 U+4E00–U+9FFF 的 20,992 个码位。`--extended` 加入扩展 A 区 U+3400–U+4DBF，共 27,584 个。`--charset` 接受 UTF-8 字符表，忽略换行，排除缺字。得分相同按输入顺序。自定义字表不写缓存。默认不缓存，传 `--cache` 才在指定目录写入压缩字形和字形索引。字体内容、FreeType 版本、字重、字号、字面、基本或扩展字表共同决定缓存键。完整字库可能占用数十 MB，请勿将本机缓存再分发。

## 看懂输出

`positions[].tied_best` 统计最低误差组含首选在内的字数，不受 `--top` 限制。`runner_up_gap` 是第二个候选与首选的 RMSE 差，只有一个候选时为 null。`within_margin` 含首选，统计容差内的全部候选。只作误差敏感度参考，不能换算成置信度。`--ties` 给出完整最低误差组。`--evidence` 还会输出按行排列的实测点和模拟点，sample_x 相对每个字的起点，sample_y 相对基线。`low_contrast` 表示采样几乎同色。`best_grid_rmse` 允许每字独立选最优，容易过拟合。优先看同一候选的整句误差和明文校准。

`sentences[].by_position` 中的 `strictly_better` 统计字表内误差更小的字数，`equal_in_alphabet` 统计与该字同分的字数。句子可以含字表外字符，但不能包含字体缺字。`--json` 返回单字体对象，单行脚本加 `--also-font` 后返回数组。`--compact` 只返回缺字数。输出包含用户给出的文字及采样值，按原图的隐私级别处理。

## 粗格实验和校准回归

在仓库或技能目录内可以另跑下面两条命令。第一条从两行合成图进行全字表搜索。加 --seed 138 把两行换成随机字，加 --reveal 在评分后看答案。第二条检查校准能否在两个字体中找回生成字体和字位。

    python python/challenge.py --font C:/Windows/Fonts/msyh.ttc
    python python/test_calibrate.py --font C:/Windows/Fonts/msyh.ttc --wrong-font C:/Windows/Fonts/Deng.ttf

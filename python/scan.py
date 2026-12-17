# SPDX-License-Identifier: MIT
"""Detect square grids in selected line regions using the same estimator as the web tool."""
import argparse
import json
import subprocess
from pathlib import Path
from PIL import Image

BRIDGE = """
const detector = require(process.argv[1]);
const [width, height] = process.argv.slice(2).map(Number);
const data = require('node:fs').readFileSync(0);
process.stdout.write(JSON.stringify(detector.detect({data,width,height})));
"""


def scan(image, box):
    x, y, w, h = box
    if min(x,y)<0 or w<10 or h<2 or x+w>image.width or y+h>image.height or w*h>8000000:
        raise ValueError('每个选区应在图内，至少 10 × 2，至多 800 万像素')
    raw = image.crop((x,y,x+w,y+h)).convert('RGBA').tobytes()
    js = Path(__file__).resolve().parents[1] / 'grid.js'
    result = subprocess.run(['node','-e',BRIDGE,str(js),str(w),str(h)],
                            input=raw,capture_output=True,timeout=30)
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors='replace'))
    grid = json.loads(result.stdout)
    out = {'box': box, 'grid': grid}
    if grid:
        b = grid['pitch']
        out['image_phase'] = [(grid['ox']+x)%b, (grid['oy']+y)%b]
        out['nearest_block'] = round(b)
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('image', type=Path)
    p.add_argument('--box', type=int, nargs=4, action='append', metavar=('X','Y','W','H'))
    p.add_argument('--reference', type=int, nargs=2, metavar=('W','H'),
                   help='检测前换算回原始宽高，选区坐标也按该尺寸输入')
    a = p.parse_args()
    try:
        with Image.open(a.image) as image:
            actual = image.size
            if a.reference:
                w,h = a.reference
                if min(w,h)<1 or w*h>30000000:
                    raise ValueError('参考宽高应为正，最多 3000 万像素')
                image = image.resize((w,h), Image.Resampling.BILINEAR)
            boxes = a.box or [[0,0,*image.size]]
            print(json.dumps({'input_size':actual,'size':image.size,'regions':[scan(image,b) for b in boxes]}))
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as e:
        p.error(str(e))


if __name__ == '__main__':
    main()

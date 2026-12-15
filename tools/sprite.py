"""Pack the cutout-spin frames into one vertical WebP sprite sheet (frames share one crop box).
usage: python3 tools/sprite.py <frames dir> <out.webp> [width]"""
import sys, glob
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
width = int(sys.argv[3]) if len(sys.argv) > 3 else 1600
frames = [Image.open(f).convert('RGBA') for f in sorted(glob.glob(f'{src}/f*.png'))]
box = None
for f in frames:
    b = f.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()  # ignore faint stray pixels
    box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
pad = 24
box = (max(0, box[0] - pad), max(0, box[1] - pad), min(frames[0].width, box[2] + pad), min(frames[0].height, box[3] + pad))
w = min(width, box[2] - box[0]); h = round((box[3] - box[1]) * w / (box[2] - box[0]))
sheet = Image.new('RGBA', (w, h * len(frames)))
for i, f in enumerate(frames):
    sheet.paste(f.crop(box).resize((w, h), Image.LANCZOS), (0, i * h))
sheet.save(out, 'WEBP', quality=78, alpha_quality=80, method=6)
print(f'{len(frames)} frames of {w}x{h} -> {out}')

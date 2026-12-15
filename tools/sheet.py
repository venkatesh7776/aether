# Contact sheet: python3 tools/sheet.py out.png a.png b.png c.png d.png  (2 columns, half size, labelled)
import sys
from PIL import Image, ImageDraw
out, files = sys.argv[1], sys.argv[2:]
ims = [Image.open(f).convert('RGB') for f in files]
w, h = ims[0].width // 2, ims[0].height // 2
cols = 2; rows = (len(ims) + 1) // 2
sheet = Image.new('RGB', (w * cols, h * rows), (0, 0, 0))
for i, (im, f) in enumerate(zip(ims, files)):
    x, y = (i % cols) * w, (i // cols) * h
    sheet.paste(im.resize((w, h)), (x, y))
    d = ImageDraw.Draw(sheet); d.rectangle([x, y, x + 150, y + 22], fill=(0, 0, 0)); d.text((x + 6, y + 5), f.split('/')[-1], fill=(255, 255, 0))
sheet.save(out)

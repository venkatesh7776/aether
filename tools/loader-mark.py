import math, sys
from PIL import Image, ImageDraw
src = Image.open('/Users/apple/Desktop/3d website /AETHER/public/brand/joby-mark.png').convert('RGBA')
PAD = 10
im = Image.new('RGBA', (src.width + 2*PAD, src.height + 2*PAD)); im.paste(src, (PAD, PAD))
W, H = im.size
A = im.getchannel('A').load()
g = [[1 if A[x, y] > 128 else 0 for x in range(W)] for y in range(H)]
def nb(y, x):
    return [g[y-1][x], g[y-1][x+1], g[y][x+1], g[y+1][x+1], g[y+1][x], g[y+1][x-1], g[y][x-1], g[y-1][x-1]]
changed = True
while changed:
    changed = False
    for step in (0, 1):
        rm = []
        for y in range(1, H-1):
            for x in range(1, W-1):
                if not g[y][x]: continue
                p = nb(y, x); b = sum(p)
                if b < 2 or b > 6: continue
                a = sum(1 for i in range(8) if p[i] == 0 and p[(i+1) % 8] == 1)
                if a != 1: continue
                if step == 0 and (p[0]*p[2]*p[4] or p[2]*p[4]*p[6]): continue
                if step == 1 and (p[0]*p[2]*p[6] or p[0]*p[4]*p[6]): continue
                rm.append((y, x))
        for y, x in rm: g[y][x] = 0
        if rm: changed = True
pts = {(x, y) for y in range(H) for x in range(W) if g[y][x]}
# distance to the edge (ribbon half-width) at each skeleton point, for the stroke width
print('skeleton px', len(pts))
N8 = [(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)]
deg = {p: sum((p[0]+dx, p[1]+dy) in pts for dx, dy in N8) for p in pts}
ends = [p for p, d in deg.items() if d == 1]
print('endpoints', ends[:10], 'junctions', sum(1 for d in deg.values() if d >= 3))

# crossing centre: the skeleton pixel with the most skeleton pixels within 6px, in the middle band
def dens(p): return sum(1 for q in pts if abs(q[0]-p[0]) <= 6 and abs(q[1]-p[1]) <= 6)
mid = [p for p in pts if 100 < p[0] < 170 and 100 < p[1] < 160]
C = max(mid, key=dens)
R = 19
rest = {p for p in pts if math.hypot(p[0]-C[0], p[1]-C[1]) > R}
# connected pieces
pieces = []; left = set(rest)
while left:
    st = left.pop(); comp = {st}; q = [st]
    while q:
        x, y = q.pop()
        for dx, dy in N8:
            n = (x+dx, y+dy)
            if n in left: left.remove(n); comp.add(n); q.append(n)
    pieces.append(comp)
pieces = [c for c in pieces if len(c) > 20]
print('C', C, 'pieces', [len(c) for c in pieces])
def ends_of(c):
    d1 = [p for p in c if sum((p[0]+dx, p[1]+dy) in c for dx, dy in N8) == 1]
    if len(d1) == 2: return d1[0], d1[1]
    print('  ends by degree:', d1)
    # the pixels closest to the crossing disk on each side
    near = sorted(c, key=lambda p: math.hypot(p[0]-C[0], p[1]-C[1]))
    e1 = near[0]
    e2 = next(p for p in near if math.hypot(p[0]-e1[0], p[1]-e1[1]) > 10)
    return e1, e2
def walk(c, a):
    path = [a]; seen = {a}
    while True:
        x, y = path[-1]
        cand = [(x+dx, y+dy) for dx, dy in N8 if (x+dx, y+dy) in c and (x+dx, y+dy) not in seen]
        if not cand: break
        n = min(cand, key=lambda q: abs(q[0]-x) + abs(q[1]-y))
        seen.add(n); path.append(n)
    return path
# piece A contains the right lobe (max x), B is the small loop
A = max(pieces, key=lambda c: max(p[0] for p in c)); B = next(c for c in pieces if c is not A)
a1, a2 = ends_of(A); b1, b2 = ends_of(B)
# A's ends: the lower one is the bottom branch; B's ends: the upper one is the top branch
aBottom, aRight = (a1, a2) if a1[1] > a2[1] else (a2, a1)
bTop, bLeft = (b1, b2) if b1[1] < b2[1] else (b2, b1)
pa = walk(A, aRight); pb = walk(B, bTop)
print('walk A', len(pa), 'of', len(A), 'end', pa[-1], 'want', aBottom, '| walk B', len(pb), 'of', len(B), 'end', pb[-1], 'want', bLeft)
loop = pa + [C] + pb + [C]
S = min((p for p in pa if p[0] > 300), key=lambda p: abs(p[1] - 95))   # right side, clear of the lobe top
i = loop.index(S)
path = loop[i:] + loop[:i] + [S]
sm = []
for k in range(0, len(path), 4):
    w = path[max(0, k-3): k+4]
    sm.append((sum(p[0] for p in w)/len(w), sum(p[1] for p in w)/len(w)))
sm[0] = path[0]; sm.append(path[-1])
d = 'M' + ' L'.join(f'{x-PAD:.1f} {y-PAD:.1f}' for x, y in sm)
open('centre.d', 'w').write(d)
big = im.resize((im.width*3, im.height*3))
bg = Image.new('RGB', big.size, 'white'); bg.paste(big, (0, 0), big)
dr = ImageDraw.Draw(bg)
dr.line([(x*3, y*3) for x, y in sm], fill=(255, 40, 40), width=4)
for k, (x, y) in enumerate(sm[::12]): dr.text((x*3+4, y*3), str(k), fill=(0, 0, 0))
bg.save('centre.png')
print(len(sm), 'points')

# ---- local ribbon half-width along the centreline, then segments for the loader
AL = im.getchannel("A").load()
inside = lambda x, y: 0 <= x < im.width and 0 <= y < im.height and AL[x, y] > 128
def half(px, py):
    x0, y0 = round(px), round(py)
    best = 99
    for dy in range(-40, 41):
        for dx in range(-40, 41):
            r = math.hypot(dx, dy)
            if r < best and not inside(x0+dx, y0+dy): best = r
    return best
hw = [half(x, y) for x, y in sm]
# segment length ~ 14 points; width = 2*max half-width over the segment (+ a little)
segs = []; k = 0
while k < len(sm) - 1:
    j = min(len(sm) - 1, k + 12)
    ok = [hw[i] for i in range(k, j+1) if math.hypot(sm[i][0]-C[0], sm[i][1]-C[1]) > 24] or [min(hw[k:j+1])]
    w = max(28, 2 * max(ok) + 6)
    segs.append((sm[k:j+1], w)); k = j
L = lambda pts: sum(math.hypot(pts[i+1][0]-pts[i][0], pts[i+1][1]-pts[i][1]) for i in range(len(pts)-1))
total = sum(L(p) for p, _ in segs); acc = 0; out = []
for p, w in segs:
    l = L(p); a, b = acc/total, (acc+l)/total; acc += l
    d = 'M' + ' L'.join(f'{x-PAD:.1f} {y-PAD:.1f}' for x, y in p)
    cap = ''
    out.append(f'<path class="mk-seg" pathLength="1" stroke-width="{w:.0f}"{cap} data-span="{a:.4f} {b:.4f}" d="{d}" />')
open('segs.svg', 'w').write('\n'.join(out))
print('segments', len(segs), 'widths', [round(w) for _, w in segs])

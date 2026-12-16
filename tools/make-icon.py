#!/usr/bin/env python3
"""GameBoostForge icon by A.R.J. Clean flat 2D, transparent outside the
frame, glossy black only inside, bold glossy-red game controller with gold
controls and a gold lightning bolt. No white or off-white anywhere. The
frame occupies about 75% of the canvas so circle, squircle, and rounded
launcher masks never crop it."""
from PIL import Image, ImageDraw, ImageChops
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 4096  # supersample canvas, downscaled for clean edges
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
u = S / 512.0

def rr(box, r, **kw): d.rounded_rectangle([v * u for v in box], radius=r * u, **kw)
def ell(box, **kw): d.ellipse([v * u for v in box], **kw)
def poly(points, **kw): d.polygon([(x * u, y * u) for x, y in points], **kw)

# Frame: glossy black rounded square with a gold rim, inset to ~75% (64..448).
rr([64, 64, 448, 448], 88, fill=(10, 10, 12, 255))
rr([64, 64, 448, 448], 88, outline=(212, 160, 32, 255), width=int(9 * u))
# Gloss: soft diagonal sheen, clipped strictly inside the frame.
sheen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(sheen).polygon(
    [(96 * u, 448 * u), (300 * u, 64 * u), (410 * u, 64 * u), (210 * u, 448 * u)],
    fill=(255, 205, 80, 14))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([72 * u, 72 * u, 440 * u, 440 * u], radius=82 * u, fill=255)
sheen.putalpha(ImageChops.multiply(sheen.getchannel("A"), mask))
img.alpha_composite(sheen)
d = ImageDraw.Draw(img)

RED = (216, 28, 40, 255)
RED_DARK = (140, 14, 24, 255)
GOLD = (230, 178, 45, 255)
BLACK = (10, 10, 12, 255)

# Gold lightning bolt above the controller (boost), bold and readable small.
poly([(282, 104), (214, 212), (254, 212), (228, 282), (318, 168), (274, 168)],
     fill=GOLD, outline=BLACK, width=int(5 * u))

# Controller body: bold red rounded shape with two grips.
# Grips first (behind body), angled capsules.
for cx, flip in [(150, 1), (362, -1)]:
    grip = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grip)
    gd.rounded_rectangle([(cx - 42) * u, 268 * u, (cx + 42) * u, 402 * u],
                         radius=42 * u, fill=RED, outline=BLACK, width=int(6 * u))
    grip = grip.rotate(flip * 24, center=(cx * u, 300 * u), resample=Image.BICUBIC)
    img.alpha_composite(grip)
d = ImageDraw.Draw(img)
# Main body.
rr([118, 226, 394, 356], 64, fill=RED, outline=BLACK, width=int(7 * u))
# Gloss band on the body (flat, no white): lighter red sheen strip.
rr([140, 240, 372, 272], 16, fill=(240, 70, 80, 255))

# D-pad (gold cross) on the left.
rr([158, 272, 214, 292], 6, fill=GOLD, outline=BLACK, width=int(4 * u))
rr([176, 254, 196, 310], 6, fill=GOLD, outline=BLACK, width=int(4 * u))

# Action buttons (gold discs with black cores) on the right.
for bx, by in [(338, 262), (366, 290), (338, 318), (310, 290)]:
    ell([bx - 15, by - 15, bx + 15, by + 15], fill=GOLD, outline=BLACK, width=int(4 * u))
    ell([bx - 5, by - 5, bx + 5, by + 5], fill=BLACK)

# Centre details: two small black menu pills and a gold home disc.
rr([228, 286, 248, 296], 5, fill=BLACK)
rr([264, 286, 284, 296], 5, fill=BLACK)
ell([243, 306, 269, 332], fill=GOLD, outline=BLACK, width=int(4 * u))
ell([251, 314, 261, 324], fill=RED_DARK)

master = img.resize((1024, 1024), Image.LANCZOS)
master.save(os.path.join(ROOT, "icon-1024.png"))
for size, name in [(512, "icon-512.png"), (192, "icon-192.png"),
                   (180, "apple-touch-icon.png"), (512, "icon-maskable-512.png")]:
    master.resize((size, size), Image.LANCZOS).save(os.path.join(ROOT, name))
master.resize((64, 64), Image.LANCZOS).save(
    os.path.join(ROOT, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])

# Framing contact sheet: circle / squircle / rounded masks plus small sizes,
# on a mid-gray backdrop so transparency and cropping are visible.
sheet = Image.new("RGB", (1400, 900), (70, 70, 78))
sd = ImageDraw.Draw(sheet)
def masked(size, shape):
    im = master.resize((size, size), Image.LANCZOS)
    m = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(m)
    if shape == "circle": md.ellipse([0, 0, size, size], fill=255)
    elif shape == "squircle": md.rounded_rectangle([0, 0, size, size], radius=int(size * 0.36), fill=255)
    else: md.rounded_rectangle([0, 0, size, size], radius=int(size * 0.22), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(im, (0, 0), m)
    return out
x = 40
for shape in ["circle", "squircle", "rounded"]:
    sheet.paste(masked(300, shape), (x, 40), masked(300, shape))
    sd.text((x + 90, 355), shape, fill=(240, 220, 160))
    x += 340
x = 40
for size in [192, 128, 96, 64, 48, 32]:
    im = master.resize((size, size), Image.LANCZOS)
    sheet.paste(im, (x, 460), im)
    sd.text((x, 470 + size), f"{size}px", fill=(240, 220, 160))
    x += size + 60
sheet.save(os.path.join(ROOT, "icon-contact-sheet.png"))
print("icons written")

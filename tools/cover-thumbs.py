# Home-grid thumbnails: public/covers/<id>.webp (1600x900 key art) -> public/covers/<id>-480.webp (480x270, q80).
# The full-size art is only used in the hero / detail panel. Rerunnable (skips thumbs newer than their source).
# Usage: python3 -I tools/cover-thumbs.py [public/covers]
import sys, os, glob
from PIL import Image
root = sys.argv[1] if len(sys.argv) > 1 else 'public/covers'
a = b = 0
for f in sorted(glob.glob(root + '/*.webp')):
    if f.endswith('-480.webp'): continue
    out = f[:-5] + '-480.webp'
    if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(f): continue
    im = Image.open(f).convert('RGB').resize((480, 270), Image.LANCZOS)
    im.save(out, 'WEBP', quality=80, method=6)
    a += os.path.getsize(f); b += os.path.getsize(out)
    print(os.path.basename(out), os.path.getsize(out) // 1024, 'k')
print(f'full {a//1024}k -> thumbs {b//1024}k')

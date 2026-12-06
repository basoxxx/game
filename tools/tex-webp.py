# Re-encode the PBR maps in public/assets/tex from JPG to WebP (q82 diffuse/roughness, q88 normals) and delete the JPG.
# Rerunnable: only converts *.jpg still present. Usage: python3 -I tools/tex-webp.py public/assets/tex [--keep]
import sys, os, glob
from PIL import Image
root = sys.argv[1]; keep = '--keep' in sys.argv
a = b = 0
for f in sorted(glob.glob(root + '/*.jpg')):
    name = os.path.basename(f)
    q = 88 if '_nor' in name else 82
    im = Image.open(f); im.load()
    if im.mode not in ('RGB', 'L'): im = im.convert('RGB')
    out = f[:-4] + '.webp'
    im.save(out, 'WEBP', quality=q, method=6)
    a += os.path.getsize(f); b += os.path.getsize(out)
    print(f'{name:42s} {os.path.getsize(f)//1024:5d}k -> {os.path.getsize(out)//1024:5d}k')
    if not keep: os.remove(f)
print(f'total {a//1024}k -> {b//1024}k')

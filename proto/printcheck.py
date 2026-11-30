# The printed plan's chart must show its bars (a transparent gradient once printed as white over all of them, and the screen looked fine:
# only rendering the PDF finds this). Counts orange pixels in the PDF Chromium makes. Serve the repo's parent on :8765.
import subprocess, tempfile, sys
from playwright.sync_api import sync_playwright
url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8765/oven/'
with sync_playwright() as p, tempfile.TemporaryDirectory() as d:
    pg = p.chromium.launch().new_page(); pg.goto(url); pg.wait_for_function("!document.querySelector('#cook').disabled", timeout=60000)
    pg.pdf(path=d + '/p.pdf', prefer_css_page_size=True, format='A4')
    subprocess.run(['pdftoppm', '-r', '50', d + '/p.pdf', d + '/p'], check=True)
    import glob; fs = sorted(glob.glob(d + '/p-*.ppm')); raw = open(fs[0], 'rb').read(); px = raw[-(len(raw) - raw.index(b'255\n') - 4):]
    orange = sum(1 for i in range(0, len(px) - 2, 3) if abs(px[i] - 0xd9) < 12 and abs(px[i + 1] - 0x82) < 12 and abs(px[i + 2] - 0x2b) < 12)
    print('pages', len(fs), 'orange pixels', orange); sys.exit(orange < 500 or len(fs) != 1)

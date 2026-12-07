"""用 headless Chrome 跑 MindAR 編譯器，產生 projects/boai/scan/targets.mind。
順序即 targetIndex：0=station 1=pagoda 2=tram（要和 js/stops.js 一致）"""
import subprocess, time, sys, os
from playwright.sync_api import sync_playwright
NAMES = ['station', 'pagoda', 'tram']
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page()
        pg.on('console', lambda m: print('[page]', m.text)); pg.on('pageerror', lambda e: print('[err]', e)); pg.on('response', lambda r: print('[404]', r.url) if r.status>=400 else None)
        pg.goto('http://localhost:8765/tools/compile.html')
        pg.wait_for_function('window.ready === true')
        data = pg.evaluate('names => compileTargets(names)', NAMES)
        open(os.path.join(root, 'projects/boai/scan/targets.mind'), 'wb').write(bytes(data))
        print('targets.mind', len(data), 'bytes')
        b.close()
finally:
    srv.terminate()

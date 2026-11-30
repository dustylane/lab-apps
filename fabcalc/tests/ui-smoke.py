"""FabCalc UI smoke test (optional — needs Python + Playwright: pip install playwright && playwright install chromium).

Run from the project folder:   python tests/ui-smoke.py
Checks: no console errors, every tab renders on desktop and phone, templates build, dragging moves a part,
the in-browser test suite passes, and the project survives a page reload. Screenshots go to tests/shots/.
"""
import os, sys, json, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', 'shots')
os.makedirs(SHOTS, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
Handler = functools.partial(Quiet, directory=ROOT)
srv = socketserver.TCPServer(('127.0.0.1', 0), Handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{port}/'

failures = []
def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond: failures.append(msg)

def run(page, label, phone):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(BASE + 'index.html')
    page.wait_for_function('window.FabCalcApp && FabCalcApp.state.calc')
    page.wait_for_timeout(400)
    page.screenshot(path=f'{SHOTS}/{label}-design-3d.png')
    st = page.evaluate('({n: FabCalcApp.state.project.parts.length, total: FabCalcApp.state.calc.totals.total, errs: FabCalcApp.state.calc.errors})')
    check(st['n'] > 10 and st['total'] > 0 and not st['errs'], f'{label}: starter bookshelf priced ({st["n"]} parts, ${st["total"]})')
    # views
    for v in ['front', 'top', 'side']:
        page.click(f'#viewSwitch [data-view={v}]'); page.wait_for_timeout(150)
        page.screenshot(path=f'{SHOTS}/{label}-design-{v}.png')
    # select + drag a part in front view
    page.click('#viewSwitch [data-view=front]'); page.wait_for_timeout(150)
    box = page.locator('#cv').bounding_box()
    pid = page.evaluate('FabCalcApp.state.project.parts[0].id')
    before = page.evaluate('FabCalcApp.state.project.parts[0].pos.slice()')
    cx = page.evaluate(f"(function(){{var s=FabCalcApp.state, cam=s.cams.front, p=s.project.parts[0];var b=FC.model.bbox(p);return [cam.ox+(b.min[0]+b.max[0])/2*cam.scale, cam.oy-(b.min[2]+b.max[2])/2*cam.scale];}})()")
    page.mouse.move(box['x'] + cx[0], box['y'] + cx[1]); page.mouse.down()
    page.mouse.move(box['x'] + cx[0] + 60, box['y'] + cx[1], steps=6); page.mouse.up()
    page.wait_for_timeout(200)
    after = page.evaluate(f"FabCalcApp.state.project.parts.filter(p=>p.id==='{pid}')[0].pos.slice()")
    check(after[0] != before[0], f'{label}: drag moved a part in front view ({before[0]:.2f} → {after[0]:.2f})')
    page.keyboard.press('Control+z'); page.wait_for_timeout(100)
    undone = page.evaluate(f"FabCalcApp.state.project.parts.filter(p=>p.id==='{pid}')[0].pos[0]")
    check(abs(undone - before[0]) < 1e-9, f'{label}: undo restores position')
    if phone:
        page.click('#panelHandle'); page.wait_for_timeout(300)
        page.screenshot(path=f'{SHOTS}/{label}-panel.png')
        page.click('#panelHandle'); page.wait_for_timeout(250)
    # template wizard: add an LED frame
    page.click('#toolbar [data-act=template]'); page.wait_for_timeout(150)
    page.click('[data-tpl=ledframe]'); page.wait_for_timeout(150)
    page.screenshot(path=f'{SHOTS}/{label}-template-form.png')
    page.click('[data-x=go]'); page.wait_for_timeout(500)
    n2 = page.evaluate('FabCalcApp.state.project.parts.length')
    check(n2 > st['n'], f'{label}: LED frame template added parts ({st["n"]} → {n2})')
    page.click('#viewSwitch [data-view="3d"]'); page.wait_for_timeout(200)
    page.screenshot(path=f'{SHOTS}/{label}-design-3d-led.png')
    # tabs
    tabs = ['cuts', 'buy', 'light', 'compare', 'suppliers', 'prices', 'settings']
    for t in tabs:
        page.evaluate(f"FabCalcApp.go('{t}')"); page.wait_for_timeout(700 if t == 'compare' else 250)
        html = page.inner_text(f'#view-{t}')
        check(len(html) > 50 and 'undefined' not in html and 'NaN' not in html, f'{label}: {t} tab renders cleanly')
        page.screenshot(path=f'{SHOTS}/{label}-{t}.png', full_page=False)
    page.evaluate("FabCalcApp.go('design')")
    # persistence
    name = 'Smoke ' + label
    page.fill('#projName', name); page.press('#projName', 'Enter'); page.wait_for_timeout(700)
    page.reload(); page.wait_for_function('window.FabCalcApp && FabCalcApp.state.calc'); page.wait_for_timeout(300)
    check(page.input_value('#projName') == name and page.evaluate('FabCalcApp.state.project.parts.length') == n2, f'{label}: project survives reload')
    # client render
    page.click('#toolbar [data-act=clientshot]'); page.wait_for_timeout(800)
    src = page.get_attribute('#crImg', 'src') or ''
    check(src.startswith('data:image/png') and len(src) > 20000, f'{label}: client render PNG generated ({len(src)//1024} KB)')
    page.screenshot(path=f'{SHOTS}/{label}-render-modal.png')
    page.click('#modalClose')
    real = [e for e in errors if 'favicon' not in e]
    check(not real, f'{label}: no console errors' + ('' if not real else ': ' + ' | '.join(real[:3])))

with sync_playwright() as p:
    b = p.chromium.launch()
    print('Desktop 1440×900')
    run(b.new_page(viewport={'width': 1440, 'height': 900}), 'desktop', False)
    print('Phone 390×844')
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    run(ctx.new_page(), 'phone', True)
    print('Tablet 820×1180')
    run(b.new_page(viewport={'width': 820, 'height': 1180}), 'tablet', True)
    print('In-browser test suite')
    pg = b.new_page(); pg.goto(BASE + 'tests/test.html'); pg.wait_for_function('window.__TEST_RESULT__', timeout=60000)
    r = pg.evaluate('window.__TEST_RESULT__')
    check(r['failed'] == 0, f"browser suite {r['total'] - r['failed']}/{r['total']} passed")
    pg.screenshot(path=f'{SHOTS}/tests.png')
    print('file:// open')
    pg = b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + os.path.join(ROOT, 'index.html')); pg.wait_for_function('window.FabCalcApp && FabCalcApp.state.calc')
    check(not errs, 'opens directly from disk without errors')
    b.close()
srv.shutdown()
print('\n' + ('ALL UI CHECKS PASSED' if not failures else f'{len(failures)} UI CHECK(S) FAILED'))
sys.exit(1 if failures else 0)

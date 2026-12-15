"""3D view: edit in 3D, play, export a vertical 3D video and a PNG, then work offline."""
import asyncio, json, os, subprocess, sys
os.makedirs('e2e/out', exist_ok=True)
from playwright.async_api import async_playwright
URL = os.environ.get('BTS_URL', 'http://localhost:4173/')
OUT = 'e2e/out/'
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail else ''), flush=True)

async def idb(page):
    return await page.evaluate('''() => new Promise(res => { const r = indexedDB.open('basketball-tactics-studio'); r.onsuccess = () => { const g = r.result.transaction('plays').objectStore('plays').getAll(); g.onsuccess = () => { r.result.close(); res(g.result) } } })''')

async def project(page, x, z, h=0):
    return await page.evaluate('''([x, z, h]) => { const s = window.__scene3d; const v = s.camera.position.clone(); v.set(x, h, z); v.project(s.camera);
        const r = s.renderer.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height] }''', [x, z, h])

async def main():
    async with async_playwright() as p:
        exe = os.environ.get('CHROME')
        b = await (p.chromium.launch(executable_path=exe, args=['--no-sandbox', *ARGS]) if exe else p.chromium.launch(channel='chrome', args=ARGS))
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
        page = await ctx.new_page(); errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        await page.goto(URL); await page.wait_for_timeout(700)
        await page.click('[data-testid=templates]'); await page.wait_for_timeout(300)
        await page.click('[data-testid=template-horns]'); await page.wait_for_selector('[data-testid=court]')
        await page.click('[data-testid=view-3d]'); await page.wait_for_selector('[data-testid=court3d]'); await page.wait_for_timeout(2500)
        check('3D view opens with WebGL', await page.evaluate('!!window.__scene3d'))

        play = (await idb(page))[0]
        pid = next(pl['id'] for pl in play['players'] if pl['number'] == '2')
        x0, y0 = play['initial'][pid]['x'], play['initial'][pid]['y']
        a = await project(page, x0, y0, 0.0)
        bpt = await project(page, x0 - 1.5, y0 + 1.0, 0.0)
        await page.click('[data-tool=select]')
        await page.mouse.move(*a); await page.mouse.down(); await page.mouse.move(*bpt, steps=12); await page.mouse.up()
        await page.wait_for_function("document.querySelector('[data-testid=save-status]').textContent.includes('Сохранено')")
        p2 = (await idb(page))[0]['initial'][pid]
        check('drag a player on the 3D floor', abs(p2['x'] - (x0 - 1.5)) < 0.35 and abs(p2['y'] - (y0 + 1.0)) < 0.35, f"{p2}")

        # Draw a movement path from player 3 in 3D
        pid3 = next(pl['id'] for pl in play['players'] if pl['number'] == '3')
        s3 = play['initial'][pid3]
        await page.click('[data-tool=movement]')
        a = await project(page, s3['x'], s3['y'])
        m1 = await project(page, s3['x'] - 1.5, s3['y'] - 1.2)
        m2 = await project(page, s3['x'] - 2.5, s3['y'] - 3.5)
        await page.mouse.move(*a); await page.mouse.down(); await page.mouse.move(*m1, steps=8); await page.mouse.move(*m2, steps=8); await page.mouse.up()
        await page.wait_for_function("document.querySelector('[data-testid=save-status]').textContent.includes('Сохранено')")
        acts = (await idb(page))[0]['steps'][0]['actions']
        mv = [x for x in acts if x['kind'] == 'move' and x['player'] == pid3]
        check('draw a movement path in 3D', len(mv) == 1 and abs(mv[0]['path'][-1]['x'] - (s3['x'] - 2.5)) < 0.4, json.dumps(mv[0]['path'][-1]) if mv else 'none')
        await page.screenshot(path=OUT + '3d-edit.png')

        # Camera presets + playback
        for cam in ['top', 'broadcast', 'tactical']:
            await page.click(f'[data-testid=cam-{cam}]'); await page.wait_for_timeout(900)
            await page.screenshot(path=OUT + f'3d-cam-{cam}.png')
        await page.click('[data-testid=play]'); await page.wait_for_timeout(1500)
        before = await page.evaluate('window.__scene3d.ball.position.toArray()')
        await page.wait_for_timeout(700)
        after = await page.evaluate('window.__scene3d.ball.position.toArray()')
        await page.screenshot(path=OUT + '3d-playing.png')
        check('3D playback moves the ball', sum(abs(x - y) for x, y in zip(before, after)) > 0.2, f'{before} -> {after}')
        await page.click('[data-testid=stop]')

        # Export vertical 3D video
        await page.click('[data-testid=export]')
        await page.click('role=radio[name="9:16 Reels"]')
        await page.click('[data-testid=export-start]')
        await page.wait_for_selector('[data-testid=export-result]', timeout=240000)
        async with page.expect_download() as dl:
            await page.click('[data-testid=export-download]')
        d = await dl.value; video = OUT + '3d-' + d.suggested_filename; await d.save_as(video)
        # PNG in 3D
        await page.click('text=Экспортировать ещё раз')
        await page.click('button:has-text("Картинка")')
        async with page.expect_download(timeout=60000) as dl:
            await page.click('[data-testid=export-start]')
        f = await dl.value; png = OUT + '3d-' + f.suggested_filename; await f.save_as(png)
        await page.keyboard.press('Escape')
        check('no console errors', not errors, ' | '.join(errors[:3]))

        # Offline: service worker caches the app; reload without network
        sw = await page.evaluate("navigator.serviceWorker ? navigator.serviceWorker.ready.then(() => true) : false")
        await page.wait_for_timeout(1500)
        await ctx.set_offline(True)
        await page.goto(URL)
        # The app reopens the last play; 3D stays selected from before.
        await page.wait_for_selector('[data-testid=court3d]', timeout=15000); await page.wait_for_timeout(2500)
        ok3d = await page.evaluate('!!window.__scene3d')
        await page.screenshot(path=OUT + 'offline-3d.png')
        await page.click('[data-testid=back]'); await page.wait_for_timeout(800)
        cards = await page.locator('[data-testid=play-card]').count()
        check('works offline after first visit (editor, 3D, playbook)', sw and cards >= 1 and ok3d, f'sw={sw} cards={cards} 3d={ok3d}')
        await b.close()

    info = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'json', video], capture_output=True, text=True).stdout)
    st = info['streams'][0]
    check('3D video is a vertical H.264 MP4', st['codec_name'] == 'h264' and st['height'] > st['width'], json.dumps(info))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', '4', '-i', video, '-frames:v', '1', OUT + '3d-video-frame.png'])
    mean = subprocess.run(['ffmpeg', '-v', 'info', '-i', OUT + '3d-video-frame.png', '-vf', 'signalstats,metadata=print', '-f', 'null', '-'], capture_output=True, text=True).stderr
    yavg = [l for l in mean.splitlines() if 'YAVG' in l]
    check('3D video frame is not blank', bool(yavg) and float(yavg[0].split('=')[-1]) > 20, yavg[0] if yavg else '')
    print(f'\n{sum(results)}/{len(results)} checks passed')
    sys.exit(0 if all(results) else 1)
asyncio.run(main())

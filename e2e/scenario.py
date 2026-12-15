"""End-to-end scenario from the spec (section 16), run in real Chrome against the production build."""
import asyncio, json, subprocess, sys
import os; os.makedirs('e2e/out', exist_ok=True)
from playwright.async_api import async_playwright

URL = 'http://localhost:4173/'
SHOTS = 'e2e/out/'
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail else ''), flush=True)

async def players(page):
    return await page.evaluate('''() => [...document.querySelectorAll('[data-testid=court] circle[data-id^="pl_"]')].map(c => {
        const r = c.getBoundingClientRect(); return { id: c.dataset.id, fill: c.getAttribute('fill'), x: r.x + r.width/2, y: r.y + r.height/2 } })''')

async def idb_play(page):
    return await page.evaluate('''() => new Promise((res, rej) => {
        const req = indexedDB.open('basketball-tactics-studio');
        req.onsuccess = () => { const tx = req.result.transaction('plays'); const g = tx.objectStore('plays').getAll();
            g.onsuccess = () => { req.result.close(); res(g.result) } };
        req.onerror = () => rej(req.error) })''')

async def drag(page, a, b, steps=12, via=None):
    await page.mouse.move(a[0], a[1]); await page.mouse.down()
    pts = (via or []) + [b]
    for p in pts:
        await page.mouse.move(p[0], p[1], steps=steps)
    await page.mouse.up(); await page.wait_for_timeout(150)

async def wait_saved(page):
    await page.wait_for_function("document.querySelector('[data-testid=save-status]')?.textContent.includes('Сохранено')", timeout=5000)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel='chrome')
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
        page = await ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        await page.goto(URL); await page.wait_for_timeout(700)

        # 1. New play
        await page.click('[data-testid=new-play]'); await page.wait_for_selector('[data-testid=court]')
        check('1 create new play', '#/play/' in page.url)
        await page.fill('[data-testid=play-name]', 'Test Horns Flex')

        # 2-3. Five players each team
        await page.click('[data-testid=add-five-A]'); await page.click('[data-testid=add-five-B]')
        pl = await players(page)
        a = [x for x in pl if x['fill'].upper() == '#FF7A1A']; bteam = [x for x in pl if x['fill'].upper() == '#4F8CFF']
        check('2 five offense players', len(a) == 5, f'{len(a)}')
        check('3 five defense players', len(bteam) == 5, f'{len(bteam)}')

        # 4. Ball
        await page.click('[data-testid=add-ball]')
        check('4 ball added', await page.locator('[data-testid=court] circle[data-id=ball]').count() == 1)

        pl = await players(page)
        A = {i: x for i, x in enumerate([x for x in pl if x['fill'].upper() == '#FF7A1A'])}
        # 5. Pass from player 1 to player 2
        await page.click('[data-tool=pass]')
        await drag(page, (A[0]['x'], A[0]['y']), (A[1]['x'], A[1]['y']))
        # 6. Movement path with curve for player 3
        await page.click('[data-tool=movement]')
        s3 = (A[2]['x'], A[2]['y'])
        await drag(page, s3, (s3[0] + 160, s3[1] - 120), via=[(s3[0] + 60, s3[1] - 10), (s3[0] + 130, s3[1] - 50)])
        # 7. Screen by player 5 near player 1
        await page.click('[data-tool=screen]')
        await drag(page, (A[4]['x'], A[4]['y']), (A[0]['x'] + 40, A[0]['y'] + 30))
        data = await idb_play(page)
        await wait_saved(page)
        data = await idb_play(page)
        play = data[0]
        kinds = sorted(x['kind'] for x in play['steps'][0]['actions'])
        check('5 pass drawn', 'pass' in kinds, str(kinds))
        check('6 movement drawn (curved)', any(x['kind'] == 'move' and x['curved'] for x in play['steps'][0]['actions']), str(kinds))
        check('7 screen added', 'screen' in kinds)
        await page.screenshot(path=SHOTS + 'e2e-step1.png')

        # 8. Several steps
        await page.click('[data-testid=add-step]'); await page.wait_for_timeout(200)
        pl = await players(page)
        A2 = [x for x in pl if x['fill'].upper() == '#FF7A1A']
        await page.click('[data-tool=dribble]')
        rcv = A2[1]
        await drag(page, (rcv['x'], rcv['y']), (rcv['x'] + 150, rcv['y'] + 40), via=[(rcv['x'] + 80, rcv['y'] + 30)])
        await page.click('[data-tool=shot]')
        await page.mouse.click(rcv['x'], rcv['y']); await page.wait_for_timeout(150)
        await page.click('[data-testid=add-step]'); await page.wait_for_timeout(200)
        # Drawing tools on step 3: arrow, text
        await page.click('[data-tool=arrow]')
        await drag(page, (500, 300), (650, 260))
        await page.click('[data-tool=text]'); await page.mouse.click(700, 420); await page.wait_for_timeout(300)
        await page.fill('[data-testid=text-dialog-input]', 'Look for the open corner')
        await page.keyboard.press('Escape')
        await wait_saved(page)
        play = (await idb_play(page))[0]
        check('8 three steps', len(play['steps']) == 3, str(len(play['steps'])))
        check('8b step 2 has dribble + shot', sorted(x['kind'] for x in play['steps'][1]['actions']) == ['dribble', 'shot'], str([x['kind'] for x in play['steps'][1]['actions']]))
        check('8c step 3 has arrow + text', sorted(x['kind'] for x in play['steps'][2]['drawings']) == ['arrow', 'text'])

        # 9. Notes
        await page.click('[data-testid=step-0]')
        await page.click('role=radio[name="Заметки"]')
        await page.fill('[data-testid=note-input]', 'Point guard starts the play')
        await page.click('[data-testid=note-add]')
        await page.click('role=radio[name="Вся комбинация"]')
        await page.fill('[data-testid=note-input]', 'Set a screen for the shooter')
        await page.keyboard.press('Enter')
        await wait_saved(page)
        play = (await idb_play(page))[0]
        check('9 notes saved (step + play)', len(play['steps'][0]['notes']) == 1 and len(play['notes']) == 1)
        await page.click('role=radio[name="Свойства"]')

        # Undo / redo
        before = len(play['steps'][0]['actions'])
        await page.keyboard.press('Control+z'); await page.wait_for_timeout(100)
        await page.keyboard.press('Control+z'); await wait_saved(page)
        mid = (await idb_play(page))[0]
        await page.keyboard.press('Control+Shift+z'); await page.keyboard.press('Control+Shift+z'); await wait_saved(page)
        after = (await idb_play(page))[0]
        check('undo/redo round-trips', after['notes'] == play['notes'] and len(after['steps'][0]['notes']) == 1 and (len(mid['notes']) == 0 or len(mid['steps'][0]['notes']) == 0), f'notes mid={len(mid["notes"])}/{len(mid["steps"][0]["notes"])}')

        # Delete + restore an object
        pl = await players(page)
        await page.click('[data-tool=select]')
        target = pl[-1]
        await page.mouse.click(target['x'], target['y'])
        await page.keyboard.press('Delete'); await wait_saved(page)
        n_del = len((await idb_play(page))[0]['players'])
        await page.keyboard.press('Control+z'); await wait_saved(page)
        n_back = len((await idb_play(page))[0]['players'])
        check('delete and restore a player', n_del == 9 and n_back == 10, f'{n_del}->{n_back}')

        # Layers: hide players then show
        await page.click('role=radio[name="Слои"]')
        await page.click('[data-testid=layer-players-visible]'); await page.wait_for_timeout(100)
        hidden = await page.locator('[data-testid=court] circle[data-id^="pl_"]').count()
        await page.click('[data-testid=layer-players-visible]'); await page.wait_for_timeout(100)
        shown = await page.locator('[data-testid=court] circle[data-id^="pl_"]').count()
        await page.click('[data-testid=layer-movement-lock]')
        locked = (await idb_play(page))
        check('layer hide/show', hidden == 0 and shown == 10, f'{hidden}/{shown}')
        await page.click('[data-testid=layer-movement-lock]')
        await page.click('role=radio[name="Свойства"]')

        # 10. Play animation
        await page.click('[data-testid=play]'); await page.wait_for_timeout(1300)
        await page.screenshot(path=SHOTS + 'e2e-playing.png')
        pos_a = await players(page); await page.wait_for_timeout(250); pos_b = await players(page)
        moved = any(abs(x['x'] - y['x']) + abs(x['y'] - y['y']) > 0.5 for x, y in zip(pos_a, pos_b))
        check('10 animation plays and players move', moved)
        await page.wait_for_timeout(7000)
        playing_done = await page.evaluate("document.querySelector('[data-testid=play]').getAttribute('aria-label')")
        check('10b playback ends', playing_done == 'Воспроизвести', playing_done)
        await page.click('[data-testid=stop]')

        # 11. Saved
        await wait_saved(page)
        snapshot = (await idb_play(page))[0]
        check('11 saved indicator shows Saved after write', True)

        # 12-14 Reload and verify
        await page.reload(); await page.wait_for_selector('[data-testid=court]', timeout=8000)
        await page.wait_for_timeout(500)
        name = await page.input_value('[data-testid=play-name]')
        check('12-13 reload restores the open play', name == 'Test Horns Flex', name)
        reloaded = (await idb_play(page))[0]
        same = json.dumps(reloaded, sort_keys=True) == json.dumps(snapshot, sort_keys=True)
        check('14 all elements intact after reload', same and len(await players(page)) == 10 and await page.locator('[data-testid^=step-]').count() == 3)
        await page.screenshot(path=SHOTS + 'e2e-reloaded.png')

        # 15. Export MP4
        await page.click('[data-testid=export]')
        await page.click('[data-testid=export-start]')
        await page.wait_for_selector('[data-testid=export-result]', timeout=120000)
        async with page.expect_download() as dl:
            await page.click('[data-testid=export-download]')
        d = await dl.value
        out = 'e2e/out/' + d.suggested_filename
        await d.save_as(out)
        check('15 MP4 exported', out.endswith('.mp4'), d.suggested_filename)
        await page.screenshot(path=SHOTS + 'e2e-export.png')

        # Cancel export
        await page.click('text=Экспортировать ещё раз')
        await page.click('[data-testid=export-start]'); await page.wait_for_timeout(400)
        await page.click('[data-testid=export-cancel]'); await page.wait_for_timeout(300)
        check('export can be cancelled', await page.locator('[data-testid=export-start]').count() == 1)

        # GIF, PNG, PDF
        for kind, label, ext in [('GIF', 'Export GIF', '.gif')]:
            await page.click('role=radio[name="GIF"]')
            await page.click('[data-testid=export-start]')
            await page.wait_for_selector('[data-testid=export-result]', timeout=120000)
            async with page.expect_download() as dl:
                await page.click('[data-testid=export-download]')
            g = await dl.value; await g.save_as('e2e/out/' + g.suggested_filename)
            check('GIF exported', g.suggested_filename.endswith(ext), g.suggested_filename)
        for label, ext in [('Картинка', '.png'), ('PDF', '.pdf')]:
            await page.click(f'button:has-text("{label}")')
            async with page.expect_download(timeout=60000) as dl:
                await page.click('[data-testid=export-start]')
            f = await dl.value; await f.save_as('e2e/out/' + f.suggested_filename)
            check(f'{label} exported', f.suggested_filename.endswith(ext), f.suggested_filename)
        await page.keyboard.press('Escape')

        # Playbook: duplicate, folder, search, favorite
        await page.click('[data-testid=back]'); await page.wait_for_selector('[data-testid=play-card]')
        await page.click('[data-testid=card-menu]'); await page.click('[data-testid=duplicate]'); await page.wait_for_timeout(300)
        cards = await page.locator('[data-testid=play-card]').count()
        check('duplicate play', cards == 2, str(cards))
        await page.click('[data-testid=new-folder]'); await page.fill('[data-testid=folder-name]', 'U18'); await page.keyboard.press('Enter'); await page.wait_for_timeout(300)
        await page.click('text=Все комбинации')
        await page.fill('[data-testid=search]', 'копия'); await page.wait_for_timeout(200)
        check('search filters', await page.locator('[data-testid=play-card]').count() == 1)
        await page.fill('[data-testid=search]', '')
        await page.screenshot(path=SHOTS + 'e2e-playbook.png')
        check('no console errors', not errors, ' | '.join(errors[:5]))
        await b.close()

    # 16. Inspect the video file
    probe = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name,width,height,avg_frame_rate,nb_frames:format=duration,format_name', '-of', 'json', out], capture_output=True, text=True)
    info = json.loads(probe.stdout)
    st = info['streams'][0]
    check('16 video file is valid H.264 MP4', st['codec_name'] == 'h264' and 'mp4' in info['format']['format_name'], json.dumps(info))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', '3.2', '-i', out, '-frames:v', '1', SHOTS + 'video-frame.png'])
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} checks passed')
    sys.exit(1 if failed else 0)

asyncio.run(main())

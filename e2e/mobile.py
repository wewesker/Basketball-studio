import asyncio, json
import os; os.makedirs('e2e/out', exist_ok=True)
from playwright.async_api import async_playwright
SH='e2e/out/'
PTR = '''([type, id, x, y]) => { const svg = document.querySelector('[data-testid=court]');
  svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: id === 1, button: 0, buttons: type === 'pointerup' ? 0 : 1 })); }'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel='chrome')
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await ctx.new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto('http://localhost:4173/'); await page.wait_for_timeout(700)
        await page.screenshot(path=SH+'m-playbook.png')
        await page.tap('[data-testid=templates]'); await page.wait_for_timeout(400)
        await page.tap('[data-testid=template-horns]'); await page.wait_for_selector('[data-testid=court]'); await page.wait_for_timeout(500)
        await page.screenshot(path=SH+'m-editor.png')
        # touch-drag player 1 in step 1
        pl = await page.evaluate('''() => [...document.querySelectorAll('[data-testid=court] circle[data-id^="pl_"]')].map(c => { const r = c.getBoundingClientRect(); return [c.dataset.id, r.x + r.width/2, r.y + r.height/2] })''')
        pid, x, y = pl[0]
        await page.evaluate(PTR, ['pointerdown', 1, x, y])
        for i in range(1, 11): await page.evaluate(PTR, ['pointermove', 1, x + i*4, y + i*3])
        await page.evaluate(PTR, ['pointerup', 1, x + 40, y + 30]); await page.wait_for_timeout(200)
        pl2 = await page.evaluate('''(id) => { const c = document.querySelector(`[data-testid=court] circle[data-id="${id}"]`); const r = c.getBoundingClientRect(); return [r.x + r.width/2, r.y + r.height/2] }''', pid)
        print('touch drag moved player:', round(pl2[0]-x), round(pl2[1]-y))
        # pinch zoom on empty court area
        await page.evaluate(PTR, ['pointerdown', 1, 150, 300]); await page.evaluate(PTR, ['pointerdown', 2, 240, 300])
        for i in range(1, 11):
            await page.evaluate(PTR, ['pointermove', 1, 150 - i*6, 300]); await page.evaluate(PTR, ['pointermove', 2, 240 + i*6, 300])
        await page.evaluate(PTR, ['pointerup', 1, 90, 300]); await page.evaluate(PTR, ['pointerup', 2, 300, 300]); await page.wait_for_timeout(200)
        fit = await page.locator('text=Вся площадка').count()
        print('pinch zoomed (Fit court button visible):', fit == 1)
        pl3 = await page.evaluate('''(id) => { const c = document.querySelector(`[data-testid=court] circle[data-id="${id}"]`); const r = c.getBoundingClientRect(); return [r.x, r.y, r.width] }''', pid)
        print('player marker width after zoom px:', round(pl3[2]))
        await page.screenshot(path=SH+'m-zoomed.png')
        # pan mode: one-finger drag pans instead of selecting
        await page.tap('[data-testid=pan-mode]')
        await page.evaluate(PTR, ['pointerdown', 1, 200, 300])
        for i in range(1, 6): await page.evaluate(PTR, ['pointermove', 1, 200 - i*10, 300])
        await page.evaluate(PTR, ['pointerup', 1, 150, 300]); await page.wait_for_timeout(150)
        pl4 = await page.evaluate('''(id) => { const c = document.querySelector(`[data-testid=court] circle[data-id="${id}"]`); const r = c.getBoundingClientRect(); return [r.x, r.y] }''', pid)
        print('pan moved view by px:', round(pl4[0]-pl3[0]))
        await page.tap('text=Вся площадка')
        await page.tap('[data-testid=m-steps]'); await page.wait_for_timeout(500)
        await page.screenshot(path=SH+'m-steps.png')
        await page.mouse.click(195, 100); await page.wait_for_timeout(400)
        await page.tap('[data-testid=m-add]'); await page.wait_for_timeout(500)
        await page.screenshot(path=SH+'m-add.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())

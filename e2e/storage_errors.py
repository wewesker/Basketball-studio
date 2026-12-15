"""Storage failure handling: blocked IndexedDB and failing writes."""
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel='chrome')
        # 1) IndexedDB unavailable (e.g. locked-down private mode)
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800})
        await ctx.add_init_script("Object.defineProperty(window, 'indexedDB', { get() { return undefined } })")
        page = await ctx.new_page(); await page.goto('http://localhost:4173/'); await page.wait_for_timeout(600)
        banner = await page.locator('[role=alert]').inner_text()
        print('PASS' if 'Хранилище недоступно' in banner else 'FAIL', 'banner when IndexedDB is missing:', banner.strip()[:90])
        await ctx.close()
        # 2) Writes start failing mid-session (quota exceeded)
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800})
        page = await ctx.new_page(); await page.goto('http://localhost:4173/'); await page.wait_for_timeout(500)
        await page.click('[data-testid=new-play]'); await page.wait_for_selector('[data-testid=court]'); await page.wait_for_timeout(400)
        await page.evaluate("""() => { IDBObjectStore.prototype.put = function () { throw new DOMException('quota', 'QuotaExceededError') } }""")
        await page.click('[data-testid=add-player-A]')
        await page.wait_for_function("document.querySelector('[data-testid=save-status]').textContent.includes('Ошибка сохранения')", timeout=4000)
        title = await page.get_attribute('[data-testid=save-status]', 'title')
        rescue = await page.evaluate("localStorage.getItem('bts-emergency') !== null")
        print('PASS' if title and 'Память устройства заполнена' in title else 'FAIL', 'save error shown with reason:', title)
        print('PASS' if rescue else 'FAIL', 'emergency copy kept in localStorage:', rescue)
        await b.close()
asyncio.run(main())

"""Many objects: 20 players, 12 steps x 20 actions, 150 drawings — measure playback frame times."""
import asyncio, json, random
import os; os.makedirs('e2e/out', exist_ok=True)
from playwright.async_api import async_playwright
random.seed(1)
def big_play():
    players = [{'id': f'pl_{i}', 'team': 'A' if i < 10 else 'B', 'number': str(i % 10 + 1), 'label': '', 'size': 1} for i in range(20)]
    initial = {p['id']: {'x': random.uniform(1, 13), 'y': random.uniform(-6.5, 6.5)} for p in players}
    steps = []
    for s in range(12):
        acts = []
        for i, p in enumerate(players):
            acts.append({'id': f'a{s}_{i}', 'kind': 'move', 'player': p['id'], 'curved': True, 'start': 0, 'end': 1,
                         'path': [initial[p['id']]] + [{'x': random.uniform(1, 13), 'y': random.uniform(-6.5, 6.5)} for _ in range(3)]})
        draws = [{'id': f'd{s}_{k}', 'kind': 'free', 'color': '#F4F2EC', 'width': 0.06,
                  'points': [{'x': random.uniform(0, 14), 'y': random.uniform(-7, 7)} for _ in range(12)]} for k in range(150 if s == 0 else 5)]
        steps.append({'id': f's{s}', 'title': f'S{s}', 'description': '', 'duration': 1.5, 'actions': acts, 'drawings': draws, 'notes': []})
    return {'schemaVersion': 2, 'id': 'p_big', 'name': 'Stress test', 'players': players, 'initial': initial, 'ball': None, 'steps': steps, 'updatedAt': 1, 'createdAt': 1}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel='chrome')
        page = await (await b.new_context(viewport={'width': 1440, 'height': 900})).new_page()
        await page.goto('http://localhost:4173/'); await page.wait_for_timeout(500)
        await page.evaluate("""(play) => new Promise(res => { const r = indexedDB.open('basketball-tactics-studio'); r.onsuccess = () => { const tx = r.result.transaction('plays', 'readwrite'); tx.objectStore('plays').put(play); tx.oncomplete = () => { r.result.close(); res() } } })""", big_play())
        await page.goto('http://localhost:4173/#/play/p_big'); await page.wait_for_selector('[data-testid=court]'); await page.wait_for_timeout(800)
        await page.evaluate("""() => { window.__ft = []; let last = performance.now(); const f = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 240) requestAnimationFrame(f) }; requestAnimationFrame(f) }""")
        await page.click('[data-testid=play]'); await page.wait_for_timeout(4500)
        ft = await page.evaluate('window.__ft.slice(5)')
        ft.sort(); n = len(ft)
        print(f'frames={n} median={ft[n//2]:.1f}ms p95={ft[int(n*0.95)]:.1f}ms  (~{1000/ft[n//2]:.0f} fps median, headless, 2 vCPU)')
        await page.screenshot(path='e2e/out/perf.png')
        await b.close()
asyncio.run(main())

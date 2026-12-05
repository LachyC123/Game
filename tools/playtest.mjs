// Automated playtest in a real browser (Chromium, software WebGL).
//
//   npm run playtest            (starts its own dev server)
//
// What it does, honestly labelled:
//  - Journeys use the real input path: keyboard events for walking/using, mouse drags for
//    looking, CDP touch events for the phone check. Where a journey needs to *start* somewhere
//    (the bell, the crossing, a cottage) the test places the walker there with the dev
//    teleport; that placement is test staging, not something a player can do.
//  - Steering on long walks (the cave descent, boarding the crossing) is done by setting the
//    view direction each few hundred ms, standing in for a hand on the mouse.
//  - Frame rates here come from SwiftShader (CPU rendering in a container). They say nothing
//    about a laptop or phone GPU; they are reported only so regressions are visible.
// Output: docs/screenshots/*.jpg (device scale 2) and docs/playtest-report.json
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Playwright is not a project dependency (it needs its own browser download); use any install
// reachable from here or from NODE_PATH:  npm i -D playwright && npx playwright install chromium
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shots = join(root, 'docs', 'screenshots');
mkdirSync(shots, { recursive: true });
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const report = { when: new Date().toISOString(), renderer: 'Chromium + SwiftShader (software)', journeys: [], perf: {}, notes: [] };
const ONLY = process.env.ONLY; // e.g. ONLY=24 runs journeys 2 and 4
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (j, name, ok, detail) => { j.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? '  ok ' : '  FAIL'} ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };

const server = await createServer({ root, logLevel: 'error', server: { port: 5199, host: '127.0.0.1', strictPort: false } });
await server.listen();
const URL = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ARGS });

async function open(ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, ...ctxOpts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForFunction(() => window.__game && window.__game.sites, null, { timeout: 120000 });
  return { ctx, page, errors };
}
const G = (page, fn, arg) => page.evaluate(fn, arg);
const pos = (page) => G(page, () => window.__game.player.pos.toArray());
const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
async function begin(page) { await page.click('#bBegin'); await sleep(400); }
async function settle(page, ms = 6000) { await sleep(ms); await G(page, () => { const f = document.getElementById('fade'); f.style.transition = 'none'; f.style.opacity = '0'; }); }
async function stage(page, x, z, yaw, pitch = 0, y, time) {
  // staging skips the opening (drawing raised, the line about the fold) so it does not sit in every shot
  await G(page, (a) => { const g = window.__game; g.opening = -1; g.hands.drawingWant = false; g.hands.drawing = 0; document.getElementById('line').classList.remove('on'); if (a.time !== undefined) g.time = a.time; g.tp(a.x, a.z, a.yaw, a.pitch, a.y); }, { x, z, yaw, pitch, y, time });
}
async function shot(page, name) { await page.screenshot({ path: join(shots, name + '.jpg'), type: 'jpeg', quality: 86 }); }
// Software rendering here runs at a few frames a second and the game never steps more than
// 50 ms per frame, so game time runs slower than the wall clock. Waits that are about the game
// (holding a key for N seconds, waiting for the herd) count game seconds.
const gtime = (page) => G(page, () => window.__game.time);
async function gsleep(page, secs, wallCap = 600000) {
  const t0 = await gtime(page), w0 = Date.now();
  while ((await gtime(page)) - t0 < secs && Date.now() - w0 < wallCap) await sleep(150);
}
/** Hold W for up to `secs` game seconds, re-aiming at a target (a hand on the mouse). */
async function walkToward(page, target, secs, until) {
  await page.keyboard.down('KeyW');
  const t0 = await gtime(page), w0 = Date.now();
  while ((await gtime(page)) - t0 < secs && Date.now() - w0 < 600000) {
    await G(page, (t) => { const g = window.__game; const p = g.player.pos; const q = typeof t === 'function' ? null : t; if (q) g.player.yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z)); }, typeof target === 'function' ? await target() : target);
    if (until && (await until())) break;
    await sleep(300);
  }
  await page.keyboard.up('KeyW');
}

// ---------------------------------------------------------------- 1. first launch
if (!ONLY || ONLY.includes('1')) {
  const j = { name: 'First launch: opening, walking, looking, drawing, settings, save and reload', checks: [] }; report.journeys.push(j);
  console.log(j.name);
  const { ctx, page, errors } = await open();
  check(j, 'start card shown with Begin', await page.isVisible('#bBegin') && (await page.textContent('#bBegin')) === 'Begin');
  await begin(page);
  const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await G(page, fn)) return true; await sleep(250); } return false; };
  await waitFor(() => window.__game.hands.drawing > 0.9, 60000);
  const d1 = await G(page, () => window.__game.hands.drawing);
  check(j, 'the drawing is raised in the opening', d1 > 0.5, { drawing: +d1.toFixed(2) });
  await G(page, () => { const f = document.getElementById('fade'); f.style.transition = 'none'; f.style.opacity = '0'; });
  await waitFor(() => /fold/.test(document.getElementById('line').textContent) && document.getElementById('line').classList.contains('on'), 90000);
  await sleep(1200);
  await shot(page, '01-opening-bank');
  const line = await page.textContent('#line');
  check(j, 'the father speaks one line about the fold', /fold/.test(line ?? ''), line);
  await waitFor(() => window.__game.hands.drawing < 0.05, 180000);
  const d2 = await G(page, () => window.__game.hands.drawing);
  check(j, 'he puts the drawing away', d2 < 0.2, { drawing: +d2.toFixed(2) });
  const a = await pos(page);
  await page.keyboard.down('KeyW'); await gsleep(page, 4); await page.keyboard.up('KeyW');
  const b = await pos(page);
  check(j, 'W walks forward', dist(a, b) > 2.5, { metres: +dist(a, b).toFixed(2) });
  const y0 = await G(page, () => window.__game.player.yaw);
  await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(840, 360, { steps: 8 }); await page.mouse.up();
  const y1 = await G(page, () => window.__game.player.yaw);
  check(j, 'mouse drag turns the view', Math.abs(y1 - y0) > 0.05, { yawChange: +(y1 - y0).toFixed(3) });
  await page.keyboard.press('KeyQ'); await gsleep(page, 1.5);
  check(j, 'Q takes the drawing out again', (await G(page, () => window.__game.hands.drawing)) > 0.8);
  await page.keyboard.press('KeyQ'); await gsleep(page, 0.8);
  await page.keyboard.press('Escape'); await sleep(500);
  check(j, 'Esc opens settings', await page.isVisible('#menu'));
  check(j, 'head bob is off by default', !(await page.isChecked('#sBob')));
  await page.click('#bResume'); await sleep(500);
  // walk a little more, save the way the game does on leaving the page, reload
  await page.keyboard.down('KeyW'); await gsleep(page, 2.5); await page.keyboard.up('KeyW'); await sleep(300);
  const before = await pos(page);
  await G(page, () => window.__game.saveNow('playtest'));
  await sleep(800);
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.sites);
  check(j, 'after reload the start card offers "Walk on"', (await page.textContent('#bBegin')) === 'Walk on');
  check(j, 'and also "Begin a new walk" (never silently deleted)', (await page.textContent('#startBtns')).includes('Begin a new walk'));
  await begin(page); await sleep(1500);
  const after = await pos(page);
  check(j, 'the walker wakes where he stood', dist(before, after) < 1.5, { before: before.map((v) => +v.toFixed(1)), after: after.map((v) => +v.toFixed(1)) });
  // performance at the opening bank (software renderer)
  const samples = [];
  for (let i = 0; i < 10; i++) { await sleep(1000); samples.push(await G(page, () => ({ fps: window.__game.fps.value, ...window.__game.renderInfo() }))); }
  const fpsList = samples.map((s) => s.fps).sort((x, y) => x - y);
  report.perf.desktop1280 = { medianFps: +fpsList[5].toFixed(1), minFps: +fpsList[0].toFixed(1), drawCalls: samples[5].calls, triangles: samples[5].tris, quality: await G(page, () => window.__game.settings.quality) };
  check(j, 'no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------------------------------------------------------------- 2. the buried bell
if (!ONLY || ONLY.includes('2')) {
  const j = { name: 'Walking in under the buried bell', checks: [] }; report.journeys.push(j);
  console.log(j.name);
  const { ctx, page, errors } = await open(); await begin(page);
  // the way in is a squeeze through the rubble at one side of the mouth
  await stage(page, -58.5, -183.55, Math.PI / 2, 0, undefined, 760); await settle(page);
  // two companions walking with you (staged with the developer tool) must follow through the squeeze
  await G(page, () => window.__game.companions.devRecruit(2, window.__game.player));
  const a = await pos(page);
  await walkToward(page, { x: -66.5, z: -183.55 }, 25, async () => (await pos(page))[0] < -65.6);
  const b = await pos(page);
  check(j, 'walked in through the mouth with W', dist(a, b) > 5, { from: a.map((v) => +v.toFixed(1)), to: b.map((v) => +v.toFixed(1)) });
  check(j, 'standing under the bell (roof overhead)', await G(page, () => window.__game.roofOver(8)));
  // on into the bell, so the two behind have room to come through after you
  await walkToward(page, { x: -71.5, z: -183.4 }, 10, async () => (await pos(page))[0] < -71);
  await gsleep(page, 6);
  const fol = await G(page, () => window.__game.companions.followers.map((f) => [+f.body.x.toFixed(1), +f.body.y.toFixed(1), +f.body.z.toFixed(1)]));
  check(j, 'companions followed through the squeeze and stand inside too', fol.length === 2 && fol.every((f) => f[0] < -65.3), fol);
  await walkToward(page, { x: -65.3, z: -183.8 }, 8, async () => (await pos(page))[0] > -66);
  await G(page, () => { const g = window.__game; g.player.yaw = 1.15; g.player.pitch = 0.5; });
  await sleep(1200);
  await shot(page, '02-under-the-bell');
  check(j, 'no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------------------------------------------------------------- 3. an occupied room
if (!ONLY || ONLY.includes('3')) {
  const j = { name: 'Inside a lived-in cottage (generated hamlet)', checks: [] }; report.journeys.push(j);
  console.log(j.name);
  const { ctx, page, errors } = await open(); await begin(page);
  await stage(page, 1791.0, -5716.6, 0.37, -0.2, undefined, 760); await settle(page, 9000);
  const lived = await G(page, () => { const g = window.__game; const pl = g.world.district(4, -15).sites.find((s) => s.id === 'hamlet@4,-15#2'); return pl && pl.params.houses[0].lived; });
  check(j, 'this house is planned as lived in', lived);
  const a = await pos(page);
  await page.keyboard.down('KeyS'); await gsleep(page, 0.9); await page.keyboard.up('KeyS');
  await page.keyboard.down('KeyW'); await gsleep(page, 0.9); await page.keyboard.up('KeyW');
  check(j, 'walls hold: walking about stays inside the room', dist(a, await pos(page)) < 2.5);
  await G(page, () => { const g = window.__game; g.player.yaw = 0.37; g.player.pitch = -0.2; });
  await sleep(1000);
  await shot(page, '03-occupied-room');
  check(j, 'no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------------------------------------------------------------- 4. the lantern crossing
if (!ONLY || ONLY.includes('4')) {
  const j = { name: 'Boarding and riding the lantern crossing', checks: [] }; report.journeys.push(j);
  console.log(j.name);
  const { ctx, page, errors } = await open(); await begin(page);
  await stage(page, 46, 66, 0.6, -0.1, undefined, 962); await settle(page);
  const lead = async () => G(page, () => { const s = window.__game.sites.loaded.get('reach:crossing'); const L = s.group.children[0]; return { x: L.position.x, z: L.position.z }; });
  // three companions (staged with the developer tool) come too: they wade after the herd
  await G(page, () => window.__game.companions.devRecruit(3, window.__game.player));
  // up the ramp and onto the deck itself (the ramps fold away when the beast rises)
  await walkToward(page, lead, 16, async () => G(page, () => /:platform$/.test(window.__game.player.riding?.id ?? '')));
  await walkToward(page, lead, 0.6);
  let riding = await G(page, () => /:platform$/.test(window.__game.player.riding?.id ?? ''));
  for (let i = 0; i < 20 && !riding; i++) { await sleep(500); riding = await G(page, () => /:platform$/.test(window.__game.player.riding?.id ?? '')); }
  const on = await G(page, () => window.__game.player.riding?.id ?? null);
  check(j, 'walked up the ramp onto the moving platform with W', riding || /^reach:crossing:/.test(on ?? ''), { standingOn: on });
  // the lead kneels for half a minute, then rises and wades on
  const a = await pos(page);
  let b = a;
  const ta = await gtime(page);
  while (dist(a, b) < 6 && (await gtime(page)) - ta < 60) { await sleep(1000); b = await pos(page); }
  const still = await G(page, () => window.__game.player.riding?.id ?? null);
  check(j, 'carried across the river while standing still', /:platform$/.test(still ?? '') && dist(a, b) >= 6, { metres: +dist(a, b).toFixed(1), standingOn: still, gameTime: +(await G(page, () => window.__game.time)).toFixed(0) });
  await G(page, () => { const g = window.__game; g.player.yaw = 1.2; g.player.pitch = -0.2; });
  await sleep(800);
  await shot(page, '04-on-the-moving-crossing');
  const wading = await G(page, () => { const g = window.__game, q = g.player.pos; return g.companions.followers.map((f) => +Math.hypot(q.x - f.body.x, q.z - f.body.z).toFixed(1)); });
  check(j, 'companions wade after you, keeping within reach', wading.every((d) => d < 16), { metres: wading });
  check(j, 'no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------------------------------------------------------------- 5. under the reach
if (!ONLY || ONLY.includes('5')) {
  const j = { name: 'Down the sinkhole spiral; the rift from below', checks: [] }; report.journeys.push(j);
  console.log(j.name);
  const { ctx, page, errors } = await open(); await begin(page);
  const route = await G(page, () => window.__game.world.sitesNear(0, -150, 30).find((s) => s.family === 'riftCave').params.cave.route);
  await stage(page, route[0].x, route[0].z, 0, 0, undefined, 800); await settle(page, 9000);
  const y0 = (await pos(page))[1];
  let k = 1;
  await page.keyboard.down('KeyW');
  // budget: 150 s of game time spent walking (time frozen while the cave is still being built does not count)
  let walked = 0, tPrev = await gtime(page); const w0 = Date.now();
  while (walked < 150 && Date.now() - w0 < 1500000 && k < 30) {
    const tNow = await gtime(page); if (!(await G(page, () => window.__game.player.frozen))) walked += tNow - tPrev; tPrev = tNow;
    const p = await pos(page);
    const q = route[k];
    if (Math.hypot(q.x - p[0], q.z - p[2]) < 1.3 && Math.abs(q.y - p[1]) < 2.6) k++;
    if (process.env.TRACE) console.log('   ', k, p.map((v) => v.toFixed(2)).join(' '), 'next', q.x.toFixed(1), q.y.toFixed(1), q.z.toFixed(1), await G(page, () => window.__game.player.frozen));
    // follow the path: aim a little ahead on the current leg
    await G(page, ([a, q]) => { const g = window.__game; const p = g.player.pos; const sx = q.x - a.x, sz = q.z - a.z, L = Math.hypot(sx, sz) || 1; const t = Math.min(1, Math.max(0, ((p.x - a.x) * sx + (p.z - a.z) * sz) / (L * L)) + 1.5 / L); g.player.yaw = Math.atan2(-(a.x + sx * t - p.x), -(a.z + sz * t - p.z)); }, [route[k - 1], route[k]]);
    await sleep(250);
  }
  await page.keyboard.up('KeyW');
  const y1 = (await pos(page))[1];
  check(j, 'walked down the spiral ledge with W', y0 - y1 > 8, { waypoints: k, descended: +(y0 - y1).toFixed(1) });
  await stage(page, 55, -114, Math.atan2(-(59.4 - 55), -(-112.6 + 114)), 0.9, -13.2, 800); await settle(page, 7000);
  await shot(page, '05-rift-looking-back-to-daylight');
  check(j, 'no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------------------------------------------------------------- 7. another searcher
if (!ONLY || ONLY.includes('7')) {
  const j = { name: 'Meeting another searcher; walking on together', checks: [] }; report.journeys.push(j);
  console.log(j.name);
  const { ctx, page, errors } = await open(); await begin(page);
  await stage(page, -1, -25, 0, -0.1, undefined, 760); await settle(page, 8000);
  const s0 = await G(page, () => { const g = window.__game; return [...g.companions['waiters'].values()].map((w) => w.plan).find((p) => p.id === 'searcher@reach#0'); });
  check(j, 'a searcher waits by a fire up the bank from the start', !!s0, s0 && { at: [+s0.x.toFixed(1), +s0.z.toFixed(1)], pose: s0.pose });
  await walkToward(page, { x: s0.x, z: s0.z }, 12, async () => G(page, () => (window.__game.focus?.id ?? '').startsWith('searcher')));
  await G(page, () => { window.__game.player.pitch = -0.3; }); await gsleep(page, 0.3);
  const focus = await G(page, () => window.__game.focus?.id ?? null);
  check(j, 'looking at them offers "speak"', focus === 'searcher@reach#0', { focus });
  await page.keyboard.press('KeyE'); await gsleep(page, 1);
  const said = await page.textContent('#line');
  check(j, 'they speak about their own child, once', /^\u201c.*My .*\u201d$/.test(said), said);
  check(j, 'and join you', (await G(page, () => window.__game.companions.followers.length)) === 1);
  await G(page, () => { window.__game.player.yaw = 0.35; window.__game.player.pitch = 0; });
  await page.keyboard.down('KeyW'); await gsleep(page, 12); await page.keyboard.up('KeyW');
  const gap = await G(page, () => { const g = window.__game, q = g.player.pos, f = g.companions.followers[0].body; return Math.hypot(q.x - f.x, q.z - f.z); });
  check(j, 'they keep up a few steps behind as you walk', gap > 1 && gap < 6, { gap: +gap.toFixed(2) });
  // more companions (staged with the developer tool), then a long walk
  await G(page, () => window.__game.companions.devRecruit(14, window.__game.player));
  await page.keyboard.down('KeyW'); await gsleep(page, 22); await page.keyboard.up('KeyW');
  await G(page, () => { window.__game.player.yaw += Math.PI; window.__game.player.pitch = -0.12; }); await gsleep(page, 1.2);
  await shot(page, '07-walking-together');
  const spread = await G(page, () => { const g = window.__game, q = g.player.pos; return Math.max(...g.companions.followers.map((f) => Math.hypot(q.x - f.body.x, q.z - f.body.z))); });
  check(j, 'fifteen companions follow in a loose column', spread < 30, { farthest: +spread.toFixed(1), n: await G(page, () => window.__game.companions.followers.length) });
  await gsleep(page, 14);
  const sitting = await G(page, () => window.__game.companions.followers.filter((f) => f.body.pose === 'sit').length);
  check(j, 'when you stop, they gather round and most sit down', sitting >= 7, { sitting });
  await G(page, () => { window.__game.player.pitch = -0.3; }); await gsleep(page, 0.6);
  await shot(page, '08-resting-together');
  await G(page, () => window.__game.saveNow('playtest'));
  await sleep(800);
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.sites);
  await begin(page); await sleep(3000);
  const back = await G(page, () => { const g = window.__game, q = g.player.pos; return { n: g.companions.followers.length, far: Math.max(...g.companions.followers.map((f) => Math.hypot(q.x - f.body.x, q.z - f.body.z))) }; });
  check(j, 'after save and reload they are all still with you', back.n === 15 && back.far < 10, back);
  check(j, 'no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------------------------------------------------------------- 6. a phone
if (!ONLY || ONLY.includes('6')) {
  const j = { name: 'Phone (Pixel 7 emulation): touch walk, touch look, buttons, safe areas', checks: [] }; report.journeys.push(j);
  console.log(j.name);
  const { ctx, page, errors } = await open({ ...devices['Pixel 7'] });
  const vp = page.viewportSize();
  await page.tap('#bBegin'); await sleep(12000);
  await G(page, () => { const f = document.getElementById('fade'); f.style.transition = 'none'; f.style.opacity = '0'; });
  check(j, 'touch buttons are shown', await page.isVisible('#tUse') && await page.isVisible('#tDraw'));
  const rects = await G(page, () => [...document.querySelectorAll('#touch .tbtn')].map((e) => { const r = e.getBoundingClientRect(); return [e.id, r.left, r.top, r.right, r.bottom]; }));
  check(j, 'every touch button sits inside the screen', rects.every(([, l, t, r, b]) => l >= 0 && t >= 0 && r <= vp.width && b <= vp.height), rects.map((r) => r.map((v) => (typeof v === 'number' ? Math.round(v) : v))));
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, x, y, id = 1) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id }] });
  const a = await pos(page);
  const sx = vp.width * 0.2, sy = vp.height * 0.75;
  await touch('touchStart', sx, sy);
  for (let i = 0; i < 6; i++) { await touch('touchMove', sx, sy - 10 * (i + 1)); await sleep(60); }
  await gsleep(page, 3.5);
  await touch('touchEnd');
  const b = await pos(page);
  check(j, 'left thumb walks', dist(a, b) > 1.5, { metres: +dist(a, b).toFixed(2) });
  const y0 = await G(page, () => window.__game.player.yaw);
  const lx = vp.width * 0.7, ly = vp.height * 0.4;
  await touch('touchStart', lx, ly, 2);
  for (let i = 0; i < 8; i++) { await touch('touchMove', lx + 12 * (i + 1), ly, 2); await sleep(40); }
  await touch('touchEnd');
  const y1 = await G(page, () => window.__game.player.yaw);
  check(j, 'right side drag looks around', Math.abs(y1 - y0) > 0.05, { yawChange: +(y1 - y0).toFixed(3) });
  await page.tap('#tDraw'); await gsleep(page, 1.5);
  check(j, 'the drawing button raises the drawing', (await G(page, () => window.__game.hands.drawing)) > 0.8);
  await page.tap('#tDraw'); await sleep(800);
  await shot(page, '06-phone-touch');
  const samples = [];
  for (let i = 0; i < 8; i++) { await sleep(1000); samples.push(await G(page, () => window.__game.fps.value)); }
  samples.sort((x, y) => x - y);
  report.perf.phoneEmulation = { medianFps: +samples[4].toFixed(1), quality: await G(page, () => window.__game.settings.quality), viewport: vp };
  await page.tap('#tMenu'); await sleep(500);
  check(j, 'the menu button opens settings', await page.isVisible('#menu'));
  check(j, 'no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

report.notes.push('Frame rates are from software rendering inside a container and are not the laptop/phone targets; those remain unmeasured.');
if (!ONLY) writeFileSync(join(root, 'docs', 'playtest-report.json'), JSON.stringify(report, null, 2));
const all = report.journeys.flatMap((j) => j.checks);
console.log(`\n${all.filter((c) => c.ok).length}/${all.length} checks passed`);
console.log('perf (software renderer):', JSON.stringify(report.perf));
await browser.close();
await server.close();
process.exitCode = all.every((c) => c.ok) ? 0 : 1;

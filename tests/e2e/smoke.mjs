// Rauchtest im echten Browser: baut das Spiel, startet `vite preview`, lädt die Seite auf Desktop und Handy,
// wartet bis die 3D-Welt das erste Bild gezeigt hat, speichert Bildschirmfotos und prüft, dass das Bild
// nicht einfarbig ist (Himmel, Berge, Tal → deutliche Helligkeits-Unterschiede).
//
// Aufruf: npm run e2e        (SKIP_BUILD=1 überspringt den Build, E2E_URL=… testet eine laufende Seite,
//                            E2E_ONLY=name1,name2 nur diese Fälle)
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'artifacts', 'e2e');
const VITE = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const PORT = Number(process.env.E2E_PORT ?? 4791);
const READY_TIMEOUT = Number(process.env.E2E_TIMEOUT ?? 180000);
/** Mindest-Standardabweichung der Helligkeit (0–255) und Mindestzahl verschiedener Farben */
const MIN_STDDEV = 10;
const MIN_COLORS = 64;

const CASES = [
  {
    // Third-Person am Tag: die Figur steht auf dem Dorfplatz, W läuft los
    name: 'desktop',
    query: 'dev=1&skipIntro=1&quality=high&hour=15.5&weather=clear',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    act: async (page) => {
      const before = await page.evaluate(() => window.__wolkental.info().player);
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(3000);
      await page.keyboard.up('KeyW');
      await page.waitForTimeout(600);
      const after = await page.evaluate(() => window.__wolkental.info().player);
      const out = [];
      if (before.control !== 'player') out.push(`Steuerung ${before.control} statt Figur`);
      const moved = Math.hypot(after.x - before.x, after.z - before.z);
      if (!(moved > 0.3)) out.push(`Taste W bewegt die Figur nicht (${moved.toFixed(2)} u)`);
      if (!(after.cameraDistance > 2 && after.cameraDistance < 19)) out.push(`Kamera ${after.cameraDistance.toFixed(1)} u hinter der Figur`);
      return out;
    },
  },
  {
    // Handy: Joystick per Touch, Aktions- und Sprungknopf sichtbar
    name: 'phone',
    query: 'dev=1&skipIntro=1&quality=medium&hour=9&weather=clear',
    context: { ...devices['iPhone 13'] },
    act: async (page) => {
      const out = [];
      const stick = await page.$('.stick');
      if (!stick) return ['Touch-Joystick fehlt'];
      if (!(await page.$('.touch-jump')) || !(await page.$('.touch-action'))) out.push('Sprung- oder Aktionsknopf fehlt');
      const box = await stick.boundingBox();
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const before = await page.evaluate(() => window.__wolkental.info().player);
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
      await touch('touchStart', cx, cy);
      for (let k = 1; k <= 6; k++) await touch('touchMove', cx, cy - k * 8);
      await page.waitForTimeout(3000);
      await touch('touchEnd', cx, cy - 48);
      await page.waitForTimeout(600);
      const after = await page.evaluate(() => window.__wolkental.info().player);
      const moved = Math.hypot(after.x - before.x, after.z - before.z);
      if (!(moved > 0.3)) out.push(`Joystick bewegt die Figur nicht (${moved.toFixed(2)} u)`);
      return out;
    },
  },
  {
    // Third-Person am Abend: Laternen, warmes Licht, die Figur auf dem Platz
    name: 'player-evening',
    query: 'dev=1&skipIntro=1&quality=high&hour=19.6&weather=clear&season=0',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    verify: () => {
      const p = window.__wolkental.info().player;
      return p.control === 'player' ? [] : [`Steuerung ${p.control} statt Figur`];
    },
  },
  {
    // ganz herausgezoomt kurz vor Sonnenuntergang: Himmel, Berge, Tal und Abendrot in einem Bild
    name: 'panorama-sunset',
    query: 'dev=1&skipIntro=1&cam=free&quality=high&weather=clear',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    setup: () => {
      const view = window.__wolkental.view;
      view.dev.hour = view.clock.sunset - 0.2;
      view.cam.jumpTo(view.cam.target.clone(), 170, 1.55, 0.5);
    },
  },
  {
    // Fluss, Bergsee und der Wasserfall an der Nordklippe
    name: 'water',
    query: 'dev=1&skipIntro=1&cam=free&quality=high&weather=clear&hour=16',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    setup: () => {
      const cam = window.__wolkental.view.cam;
      cam.jumpTo(cam.target.clone().set(24, 0, -5), 105, 0.12, 0.42);
    },
  },
  {
    // Herbstwald aus der Nähe: jeder Baum und Felsen des Spielstands steht da, dazu Gras, Blumen und Büsche
    name: 'forest-autumn',
    query: 'dev=1&skipIntro=1&cam=free&quality=high&weather=clear&season=2&hour=14',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    setup: () => {
      const cam = window.__wolkental.view.cam;
      cam.jumpTo(cam.target.clone(), 40, -0.4, 0.62);
    },
    verify: () => {
      const w = window.__wolkental;
      const i = w.info();
      const s = w.game.state;
      const out = [];
      if (i.season !== 2) out.push(`Jahreszeit ${i.season} statt Herbst`);
      if (i.trees !== s.trees.length) out.push(`${i.trees} von ${s.trees.length} Bäumen gezeigt`);
      if (i.rocks !== s.rocks.length) out.push(`${i.rocks} von ${s.rocks.length} Felsen gezeigt`);
      if (i.details < 1000) out.push(`nur ${i.details} Bodendetails`);
      return out;
    },
  },
  {
    // Gebäude-Schau am Abend: jedes Gebäude in mehreren Optik-Stufen, Felder mit Pflanzen, Baustelle und Gerüst,
    // Licht in den Fenstern
    name: 'buildings-evening',
    query: 'dev=buildings&quality=high&weather=clear&season=0&hour=20',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    setup: () => {
      const cam = window.__wolkental.view.cam;
      cam.jumpTo(cam.target.clone().set(-25, 0, -8), 40, 0.35, 0.5);
    },
    verify: () => {
      const w = window.__wolkental;
      const i = w.info();
      const all = w.game.state.buildings.length;
      const out = [];
      if (all < 100) out.push(`Schau hat nur ${all} Gebäude`);
      if (i.buildings !== all) out.push(`${i.buildings} von ${all} Gebäuden gezeigt`);
      return out;
    },
  },
  {
    // Bewohner am Abend: Tagesablauf (Treffpunkt), Figuren nah, die alte Brücke über den Fluss
    name: 'villagers-evening',
    query: 'dev=1&skipIntro=1&cam=free&quality=high&weather=clear&season=0&hour=18.5',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    settle: 4000,
    setup: () => {
      const w = window.__wolkental;
      const th = w.game.state.buildings.find((b) => b.type === 'townhall');
      const cam = w.view.cam;
      // Treffpunkt vor der Tür der Dorfhalle (Tür nach Süden), Kamera schräg von Südwesten
      const x = th ? (th.i - 32) * 2 + 3 : 0;
      const z = th ? (th.j - 32) * 2 + 8 : 0;
      const y = cam.groundHeight ? Math.max(0, cam.groundHeight(x, z)) : 0;
      cam.jumpTo(cam.target.clone().set(x, y + 0.8, z), 13, -0.6, 0.45);
    },
    verify: () => {
      const i = window.__wolkental.info();
      const out = [];
      if (!(i.villagers >= 3)) out.push(`nur ${i.villagers} Bewohner sichtbar`);
      if (!i.bridge) out.push('Brücke fehlt');
      return out;
    },
  },
  {
    // Das gigantische Schloss auf dem Burgberg im Norden, mit leuchtenden Fenstern am Abend
    name: 'castle-dusk',
    query: 'dev=1&skipIntro=1&cam=free&quality=high&weather=clear&hour=19.5',
    context: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    settle: 3000,
    setup: () => {
      const w = window.__wolkental;
      const k = w.info().castle;
      const cam = w.view.cam;
      const eye = cam.target.clone();
      cam.limits = false;
      cam.jumpTo(cam.target.clone().set(k.x, k.y + 60, k.z), 240, Math.atan2(eye.x - k.x, eye.z - k.z) - 0.3, 0.12);
    },
    verify: () => {
      const w = window.__wolkental;
      const k = w.info().castle;
      const out = [];
      if (!k) return ['Schloss fehlt'];
      if (!(k.top - k.y > 140)) out.push(`Schloss nur ${(k.top - k.y).toFixed(0)} u hoch`);
      const mesh = w.view.scene.getObjectByName('castle');
      if (!mesh || !mesh.visible) out.push('Schloss nicht in der Szene');
      // Burgwiese: flach unter dem Hof
      const g = w.view.cam.groundHeight(k.x + 40, k.z);
      if (Math.abs(g - (k.y - 0.5)) > 0.3) out.push(`Burgwiese nicht flach (${g.toFixed(1)} statt ${(k.y - 0.5).toFixed(1)})`);
      return out;
    },
  },
];

function log(...a) {
  console.log('[e2e]', ...a);
}

async function waitForServer(url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* Server startet noch */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server unter ${url} antwortet nicht`);
}

/** Helligkeits-Statistik eines PNG, im Browser dekodiert (keine Zusatzpakete nötig) */
async function imageStats(page, png) {
  const dataUrl = 'data:image/png;base64,' + png.toString('base64');
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = Math.min(img.width, 640);
    const h = Math.round((img.height * w) / img.width);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let sum = 0;
    let sum2 = 0;
    const colors = new Set();
    const n = w * h;
    for (let p = 0; p < d.length; p += 4) {
      const l = 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2];
      sum += l;
      sum2 += l * l;
      colors.add(((d[p] >> 3) << 10) | ((d[p + 1] >> 3) << 5) | (d[p + 2] >> 3));
    }
    const mean = sum / n;
    return { mean, stddev: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), colors: colors.size };
  }, dataUrl);
}

async function runCase(browser, base, c) {
  const context = await browser.newContext(c.context);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`Konsole: ${m.text()}`);
  });
  const url = `${base}/?${c.query}`;
  log(c.name, '→', url);
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__wolkental?.ready === true, null, { timeout: READY_TIMEOUT, polling: 250 });
  log(c.name, `bereit nach ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (c.setup) {
    await page.evaluate(c.setup);
    await page.waitForTimeout(c.settle ?? 1500);
  }
  if (c.act) problems.push(...(await c.act(page)));
  if (c.verify) problems.push(...(await page.evaluate(c.verify)));
  const info = await page.evaluate(() => window.__wolkental.info?.());
  const png = await page.screenshot();
  writeFileSync(path.join(outDir, `${c.name}.png`), png);
  const stats = await imageStats(page, png);
  log(c.name, 'Bild:', JSON.stringify(stats), 'Info:', JSON.stringify(info));
  if (stats.stddev < MIN_STDDEV) problems.push(`Bild fast einfarbig (Standardabweichung ${stats.stddev.toFixed(1)})`);
  if (stats.colors < MIN_COLORS) problems.push(`zu wenige Farben (${stats.colors})`);
  await context.close();
  return problems;
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  let server = null;
  let base = process.env.E2E_URL;
  if (!base) {
    if (!process.env.SKIP_BUILD) {
      log('baue …');
      const b = spawnSync(process.execPath, [VITE, 'build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
      if (b.status !== 0) throw new Error('Build fehlgeschlagen');
    }
    // vite direkt starten (nicht über npx), damit das Beenden den Server wirklich stoppt
    server = spawn(process.execPath, [VITE, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
      cwd: root,
      stdio: 'ignore',
    });
    base = `http://127.0.0.1:${PORT}`;
    await waitForServer(base, 30000);
  }
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  let failed = false;
  try {
    const only = process.env.E2E_ONLY?.split(',');
    for (const c of only ? CASES.filter((x) => only.includes(x.name)) : CASES) {
      const problems = await runCase(browser, base, c);
      if (problems.length) {
        failed = true;
        for (const p of problems) console.error(`[e2e] ${c.name}: ${p}`);
      } else log(c.name, 'OK');
    }
  } finally {
    await browser.close();
    server?.kill('SIGTERM');
  }
  if (failed) {
    console.error('[e2e] FEHLGESCHLAGEN');
    process.exit(1);
  }
  log('alle Fälle bestanden – Bilder in', path.relative(root, outDir));
}

main().catch((e) => {
  console.error('[e2e]', e?.message ?? e);
  process.exit(1);
});

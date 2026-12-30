// Captura del oráculo de la fase UI de Zen-Blood.
//
// Sirve el Storybook estático del oráculo fijado (~/workspace/zen-oracle-ui,
// worktree de Zen-refresh @ 57bf2eb3) y fotografía cada story en el lienzo
// canónico de la puerta: 412×915 CSS px, DPR 1, tema oscuro y diccionario
// español (ambos los fija el preview de Storybook, como en la app).
//
// Uso:
//   node capture-oracle.mjs [--out DIR] [--only SUBSTR ...] [--list]
//
// Salida: <out>/<story-id>.png (por defecto ~/workspace/zen-blood/captures/oracle).
// Las capturas NO se versionan: son evidencia regenerable del arnés.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { homedir } from 'node:os';

const ORACLE_DIR = join(homedir(), 'workspace/zen-oracle-ui/storybook-static');
const CHROME = join(
  homedir(),
  '.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell',
);
export const CANVAS = { width: 412, height: 915 };

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

function serveStatic(root) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://x');
        let path = normalize(join(root, decodeURIComponent(url.pathname)));
        if (!path.startsWith(root)) throw new Error('fuera de raíz');
        if (existsSync(path) && !extname(path)) path = join(path, 'index.html');
        const data = await readFile(path);
        res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end('no');
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

export async function storyIds() {
  const idx = JSON.parse(await readFile(join(ORACLE_DIR, 'index.json'), 'utf8'));
  return Object.values(idx.entries)
    .filter((e) => e.type === 'story')
    .map((e) => e.id)
    .sort();
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list')) {
    console.log((await storyIds()).join('\n'));
    return;
  }
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 ? args[outIdx + 1] : join(homedir(), 'workspace/zen-blood/captures/oracle');
  const only = [];
  for (let i = 0; i < args.length; i++) if (args[i] === '--only') only.push(args[i + 1]);

  const server = await serveStatic(ORACLE_DIR);
  const port = server.address().port;
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const page = await browser.newPage({
    viewport: { ...CANVAS },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });

  let ids = await storyIds();
  if (only.length) ids = ids.filter((id) => only.some((o) => id.includes(o)));
  const { mkdirSync } = await import('node:fs');
  mkdirSync(outDir, { recursive: true });

  for (const id of ids) {
    const url = `http://127.0.0.1:${port}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
    await page.goto(url, { waitUntil: 'networkidle' });
    // Las fuentes empaquetadas (Syne/Inter) y el fundido de entrada de los
    // diálogos (100 ms) deben estar asentados antes de la foto.
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(outDir, `${id}.png`) });
    console.log('ok', id);
  }
  await browser.close();
  server.close();
}

if (import.meta.url === `file://${process.argv[1]}`) main();

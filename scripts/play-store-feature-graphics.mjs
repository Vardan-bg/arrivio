#!/usr/bin/env node
/**
 * Render localized Google Play feature graphics (1024×500) from the
 * already-translated store-listing copy.
 *
 * Reads `.tmp/play-store/store-listing-translations.json` produced by
 * `scripts/play-store-listing-translations.mjs` and writes
 * `.tmp/play-store/feature/<play-locale>.png`.
 *
 * Usage:
 *   node scripts/play-store-feature-graphics.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const INPUT = join(ROOT, '.tmp', 'play-store', 'store-listing-translations.json');
const OUT_DIR = join(ROOT, '.tmp', 'play-store', 'feature');
const LOGO = join(ROOT, 'assets', 'images', 'attndio-logo-1024-transparent.png');

const RTL = new Set(['ar', 'fa-IR', 'iw-IL', 'ur']);

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function html({ tagline, rtl, logo }) {
  return `<!doctype html>
<html lang="en" dir="${rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1024px; height: 500px; overflow: hidden; }
  body {
    background: #272528;
    font-family: 'Segoe UI', 'Nirmala UI', 'Noto Sans', 'Microsoft YaHei', 'Yu Gothic', 'Malgun Gothic', Arial, sans-serif;
    color: #fff;
  }
  .glow {
    position: absolute; inset: 0;
    background:
      radial-gradient(circle at 18% 62%, rgba(34, 211, 238, .30), transparent 42%),
      radial-gradient(circle at 35% 72%, rgba(132, 204, 22, .22), transparent 34%),
      linear-gradient(100deg, rgba(15,118,110,.22), transparent 55%);
  }
  .logo { position: absolute; left: -54px; top: -62px; width: 620px; height: 620px; }
  .logo img { width: 100%; height: 100%; object-fit: contain; }
  .copy {
    position: absolute; left: 438px; right: 64px; top: 142px;
    text-align: ${rtl ? 'right' : 'left'};
  }
  .brand {
    font-size: 84px; line-height: 1; font-weight: 700; letter-spacing: -3px;
    margin-bottom: 24px;
  }
  .tagline {
    font-size: 38px; line-height: 1.18; font-weight: 500;
    color: #5eead4; text-wrap: balance;
  }
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="logo"><img src="${logo}" alt=""></div>
  <div class="copy">
    <div class="brand">attnd.io</div>
    <div class="tagline" id="tagline">${escapeHtml(tagline)}</div>
  </div>
  <script>
    (() => {
      const el = document.getElementById('tagline');
      let size = 38;
      while (size > 24 && (el.scrollWidth > el.clientWidth || el.scrollHeight > 150)) {
        size -= 1;
        el.style.fontSize = size + 'px';
      }
    })();
  </script>
</body>
</html>`;
}

async function main() {
  const rows = JSON.parse(readFileSync(INPUT, 'utf8'));
  mkdirSync(OUT_DIR, { recursive: true });
  const logo = `data:image/png;base64,${readFileSync(LOGO).toString('base64')}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 } });
  for (const row of rows) {
    await page.setContent(html({ tagline: row.short, rtl: RTL.has(row.locale), logo }));
    await page.screenshot({
      path: join(OUT_DIR, `${row.locale}.png`),
      type: 'png',
    });
    process.stdout.write(`${row.locale} `);
  }
  await browser.close();
  process.stdout.write(`\nWrote ${rows.length} feature graphics to ${OUT_DIR}\n`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

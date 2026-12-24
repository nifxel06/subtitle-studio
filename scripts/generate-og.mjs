import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const OUT_PATH = path.join(ROOT, "src/app/opengraph-image.png");
const WIDTH = 1200;
const HEIGHT = 630;

const DARK_LOGO_SVG = `<svg width="116" height="116" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="og-bg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#131C31" />
      <stop offset="100%" stop-color="#090D16" />
    </linearGradient>
    <linearGradient id="og-accent" x1="12" y1="16" x2="54" y2="48" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="100%" stop-color="#818CF8" />
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#og-bg)" stroke="#334155" stroke-opacity="0.75" stroke-width="1.5" />
  <rect x="12" y="16" width="40" height="32" rx="7" fill="#0F172A" fill-opacity="0.78" stroke="url(#og-accent)" stroke-width="3.2" />
  <rect x="18.5" y="28.5" width="18" height="4.2" rx="2.1" fill="#F8FAFC" />
  <rect x="39" y="28.5" width="6.5" height="4.2" rx="2.1" fill="#F8FAFC" fill-opacity="0.85" />
  <rect x="18.5" y="36.3" width="10.5" height="4.2" rx="2.1" fill="url(#og-accent)" />
  <rect x="31.5" y="36.3" width="14" height="4.2" rx="2.1" fill="url(#og-accent)" />
  <circle cx="49" cy="16" r="7" fill="#0E1525" />
  <path d="M49 9.5C49.5 13.4 51.6 15.5 55.5 16C51.6 16.5 49.5 18.6 49 22.5C48.5 18.6 46.4 16.5 42.5 16C46.4 15.5 48.5 13.4 49 9.5Z" fill="#38BDF8" />
</svg>`;

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }
      html, body {
        width: ${WIDTH}px;
        height: ${HEIGHT}px;
        overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        background: linear-gradient(145deg, #090D16 0%, #0D1424 48%, #131C31 100%);
        color: #F8FAFC;
        position: relative;
      }
      .grid {
        position: absolute;
        inset: 0;
        background-image:
          linear-gradient(to right, rgba(148, 163, 184, 0.06) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(148, 163, 184, 0.06) 1px, transparent 1px);
        background-size: 48px 48px;
        mask-image: radial-gradient(ellipse 80% 80% at 50% 48%, #000 35%, transparent 100%);
      }
      .glow-left {
        position: absolute;
        top: -120px;
        left: 160px;
        width: 520px;
        height: 520px;
        border-radius: 9999px;
        background: radial-gradient(circle, rgba(56, 189, 248, 0.18) 0%, rgba(56, 189, 248, 0) 68%);
      }
      .glow-right {
        position: absolute;
        bottom: -140px;
        right: 160px;
        width: 540px;
        height: 540px;
        border-radius: 9999px;
        background: radial-gradient(circle, rgba(129, 140, 248, 0.18) 0%, rgba(129, 140, 248, 0) 68%);
      }
      .frame {
        position: absolute;
        inset: 24px;
        border-radius: 24px;
        border: 1px solid rgba(51, 65, 85, 0.55);
        background: linear-gradient(180deg, rgba(15, 23, 42, 0.35) 0%, rgba(9, 13, 22, 0.45) 100%);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 48px 88px;
        text-align: center;
      }
      .logo-wrap {
        margin-bottom: 24px;
        filter: drop-shadow(0 14px 36px rgba(56, 189, 248, 0.22));
      }
      .headline {
        font-size: 62px;
        font-weight: 800;
        letter-spacing: -0.03em;
        line-height: 1.08;
        color: #F8FAFC;
        margin-bottom: 16px;
      }
      .tagline {
        max-width: 780px;
        font-size: 25px;
        font-weight: 500;
        line-height: 1.35;
        color: #CBD5E1;
        margin-bottom: 32px;
      }
      .tagline strong {
        color: #38BDF8;
        font-weight: 600;
      }
      .pills {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 14px;
        flex-wrap: wrap;
      }
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 10px 18px;
        border-radius: 9999px;
        border: 1px solid rgba(56, 189, 248, 0.28);
        background: rgba(15, 23, 42, 0.78);
        font-size: 16px;
        font-weight: 600;
        color: #E2E8F0;
        letter-spacing: 0.01em;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 9999px;
        background: #38BDF8;
      }
      .dot-indigo {
        background: #818CF8;
      }
      .dot-emerald {
        background: #34D399;
      }
      .corner-url {
        position: absolute;
        right: 36px;
        bottom: 26px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 15px;
        font-weight: 500;
        color: #94A3B8;
        letter-spacing: 0.02em;
      }
      .corner-badge {
        position: absolute;
        left: 36px;
        bottom: 26px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 14px;
        font-weight: 500;
        color: #64748B;
      }
    </style>
  </head>
  <body>
    <div class="grid"></div>
    <div class="glow-left"></div>
    <div class="glow-right"></div>
    <div class="frame">
      <div class="logo-wrap">${DARK_LOGO_SVG}</div>
      <h1 class="headline">Subtitle Studio</h1>
      <p class="tagline">
        Local-First Subtitle Editor &amp; <strong>126-Language</strong> AI/MT Translation
      </p>
      <div class="pills">
        <span class="pill"><span class="dot"></span>SRT · VTT · ASS · TTML</span>
        <span class="pill"><span class="dot dot-indigo"></span>BYOK &amp; Free MT</span>
        <span class="pill"><span class="dot dot-emerald"></span>100% Local-First</span>
      </div>
      <div class="corner-badge">Zero Uploads · Open Source</div>
      <div class="corner-url">subtitlestudio.nifael06.site</div>
    </div>
  </body>
</html>`;

async function main() {
  const browser = await chromium.launch();
  try {
    fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
    const page = await browser.newPage({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });

    await page.setContent(HTML, { waitUntil: "load" });
    await page.screenshot({
      path: OUT_PATH,
      type: "png",
      omitBackground: false,
    });
    await page.close();

    // Verify PNG IHDR dimensions directly
    const buf = fs.readFileSync(OUT_PATH);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width !== WIDTH || height !== HEIGHT) {
      throw new Error(
        `Expected ${WIDTH}x${HEIGHT} for ${OUT_PATH}, got ${width}x${height}`
      );
    }
    console.log(
      `Generated ${path.relative(ROOT, OUT_PATH)} (${width}x${height}, ${buf.byteLength} bytes)`
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

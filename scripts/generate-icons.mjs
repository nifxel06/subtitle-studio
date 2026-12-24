import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const MASTER_SVG_PATH = path.join(ROOT, "src/app/icon.svg");
const masterSvg = fs.readFileSync(MASTER_SVG_PATH, "utf8");

function buildFullBleedSvg(innerScale) {
  // Full-bleed solid #090D16 background with the master logo centered at innerScale
  const innerContent = masterSvg
    .replace(/<svg[^>]*>/i, "")
    .replace(/<\/svg>/i, "");
  const offset = (64 * (1 - innerScale)) / 2;

  return `<svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="64" height="64" fill="#090D16" />
  <g transform="translate(${offset.toFixed(3)} ${offset.toFixed(3)}) scale(${innerScale})">
    ${innerContent}
  </g>
</svg>`;
}

const TARGETS = [
  {
    outPath: path.join(ROOT, "src/app/apple-icon.png"),
    size: 180,
    svg: buildFullBleedSvg(0.92),
    omitBackground: false,
  },
  {
    outPath: path.join(ROOT, "public/icons/icon-192.png"),
    size: 192,
    svg: masterSvg,
    omitBackground: true,
  },
  {
    outPath: path.join(ROOT, "public/icons/icon-512.png"),
    size: 512,
    svg: masterSvg,
    omitBackground: true,
  },
  {
    outPath: path.join(ROOT, "public/icons/icon-512-maskable.png"),
    size: 512,
    svg: buildFullBleedSvg(0.72),
    omitBackground: false,
  },
];

async function main() {
  const browser = await chromium.launch();
  try {
    for (const target of TARGETS) {
      fs.mkdirSync(path.dirname(target.outPath), { recursive: true });
      const page = await browser.newPage({
        viewport: { width: target.size, height: target.size },
        deviceScaleFactor: 1,
      });

      const html = `<!doctype html>
<html>
  <head>
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: ${target.size}px;
        height: ${target.size}px;
        overflow: hidden;
        background: ${target.omitBackground ? "transparent" : "#090D16"};
      }
      svg {
        display: block;
        width: ${target.size}px;
        height: ${target.size}px;
      }
    </style>
  </head>
  <body>${target.svg}</body>
</html>`;

      await page.setContent(html, { waitUntil: "load" });
      await page.screenshot({
        path: target.outPath,
        type: "png",
        omitBackground: target.omitBackground,
      });
      await page.close();

      // Read PNG IHDR dimensions directly to verify exact pixel size
      const buf = fs.readFileSync(target.outPath);
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width !== target.size || height !== target.size) {
        throw new Error(
          `Expected ${target.size}x${target.size} for ${target.outPath}, got ${width}x${height}`
        );
      }
      console.log(
        `Generated ${path.relative(ROOT, target.outPath)} (${width}x${height}, ${buf.byteLength} bytes)`
      );
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

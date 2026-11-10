// Renders public/icons/icon.svg to the PNG sizes needed by the manifest and iOS (uses Playwright's Chromium).
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

// Playwright is pre-installed globally in CI images / dev machines: `npm i -D playwright` otherwise.
const { chromium } = createRequire(import.meta.url)("playwright");

const svg = await readFile(new URL("../public/icons/icon.svg", import.meta.url), "utf8");
const targets = [
  ["icon-192.png", 192, false],
  ["icon-512.png", 512, false],
  ["icon-maskable-512.png", 512, true],
  ["apple-touch-icon.png", 180, true],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, fullBleed] of targets) {
  // Maskable / iOS icons: full-bleed background, content in the safe zone.
  const body = fullBleed
    ? `<div style="width:${size}px;height:${size}px;background:#1F5FAD;display:flex;align-items:center;justify-content:center">
         <div style="width:${size * 0.8}px;height:${size * 0.8}px">${svg.replace('rx="24"', 'rx="0"')}</div></div>`
    : `<div style="width:${size}px;height:${size}px">${svg}</div>`;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
  await page.locator("svg").first().evaluate((el) => el.setAttribute("width", "100%"));
  await page.screenshot({ path: new URL(`../public/icons/${name}`, import.meta.url).pathname, omitBackground: !fullBleed });
  console.log("wrote", name);
}
await browser.close();

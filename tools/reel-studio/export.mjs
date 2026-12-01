import { createRequire } from "node:module";
import { resolve } from "node:path";

const [story, media, output, audio] = process.argv.slice(2);
if (!story || !media || !output) {
  console.error("Usage: node tools/reel-studio/export.mjs story.json media.mp4 output.mp4 [custom-audio.mp3]");
  process.exit(1);
}

const require = createRequire(new URL("../../openvaartha-web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const browser = await chromium.launch({ channel: process.env.REEL_BROWSER || "chrome" });
try {
  const page = await browser.newPage({ acceptDownloads: true });
  await page.goto(`http://127.0.0.1:${process.env.REEL_PORT || 4317}`);
  await page.locator("#story").setInputFiles(resolve(story));
  await page.waitForFunction(() => {
    const field = document.getElementById("story");
    return !field.files.length;
  });
  if (await page.locator("#status").textContent()) throw Error(await page.locator("#status").textContent());
  await page.locator("#media").setInputFiles(resolve(media));
  if (audio) await page.locator("#audio").setInputFiles(resolve(audio));
  await page.getByRole("button", { name: "Render MP4" }).click();
  await page.waitForFunction(() => !document.getElementById("render").disabled, null, { timeout: 200000 });
  const link = page.getByRole("link", { name: "Download MP4" });
  if (!await link.isVisible()) throw Error(await page.locator("#status").textContent() || "Check the input fields.");
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  await download.saveAs(resolve(output));
  console.log(resolve(output));
} finally {
  await browser.close();
}

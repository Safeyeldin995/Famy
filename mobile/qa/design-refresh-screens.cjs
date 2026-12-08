/**
 * Lightweight Expo-web screenshots for PR #846 (local mock, no Supabase).
 * Usage: npx expo export -p web && node qa/design-refresh-screens.mjs dist <artifact-dir>
 */
const { chromium } = require("../../node_modules/@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { waitForLaunchGateGone, screenshotWithoutLaunchOverlay } = require("./waitLaunchGate.cjs");

const exportDir = path.resolve(process.argv[2] || "dist");
const artifacts = path.resolve(process.argv[3] || "/opt/cursor/artifacts/pr846-screenshots");
fs.mkdirSync(artifacts, { recursive: true });

const routes = [
  ["onboarding", "/onboarding"],
  ["login", "/login"],
];

async function main() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url?.split("?")[0] || "/");
    const asset = path.join(exportDir, p.replace(/^\//, ""));
    if (p !== "/" && fs.existsSync(asset) && fs.statSync(asset).isFile()) {
      res.writeHead(200);
      res.end(fs.readFileSync(asset));
      return;
    }
    const body = fs.readFileSync(path.join(exportDir, "index.html"));
    res.writeHead(200, { "content-type": "text/html" });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const [name, route] of routes) {
    await page.goto(base + route);
    await waitForLaunchGateGone(page);
    await page.evaluate(() => document.fonts.ready);
    const file = path.join(artifacts, `${name}.png`);
    await screenshotWithoutLaunchOverlay(page, file, name);
    console.log("wrote", file);
  }
  await browser.close();
  server.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
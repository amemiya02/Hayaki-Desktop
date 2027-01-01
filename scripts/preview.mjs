// Development only: renders the built interface in a headless browser on the
// real core, drives it, saves screenshots and counts the core calls each step
// makes. Nothing appears on screen, and no profile of yours is opened.
//
//   npm run build
//   (cd src-tauri && cargo run --example seed -- /tmp/preview/collection.anki2)
//   (cd src-tauri && cargo run --example preview -- /tmp/preview)   # leave running
//   node scripts/preview.mjs <out-dir> '<json steps>'
//
// Steps: {"click": "<selector>"}, {"press": "Space"}, {"type": "text"},
//        {"hover": "<selector>"}, {"wait": 500}, {"waitFor": "<selector>"},
//        {"eval": "js"}, {"size": {"width": 880, "height": 600}},
//        {"drag": [[x1, y1], [x2, y2]]},
//        {"dark": true}, {"shot": "name"}, {"open": "?window=settings"},
//        {"calls": "label"} prints the core calls made since the last one,
//        {"fail": ["deckTree"]} makes those core calls fail and
//        {"hold": ["deckTree"]} leaves them unanswered, from now on and after
//        an "open", to look at error and loading states; [] ends it.
//        Both take the shell's shared_guids_count and shared_guids_repair too.
//
// With PREVIEW_CDP=http://127.0.0.1:9222 the same steps drive the running app
// on Windows instead; start it with
// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222.
//
// Environment: PREVIEW_PORT (1430), PREVIEW_DIST (dist), PREVIEW_CHROME (a
// browser to use when Playwright's own is not installed), PREVIEW_LANG (en).
import { mkdirSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

const [outDir = ".", stepsJson = "[]"] = process.argv.slice(2);
const steps = JSON.parse(stepsJson);
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = process.env.PREVIEW_DIST ?? join(root, "dist");
const server = `http://127.0.0.1:${process.env.PREVIEW_PORT ?? 1430}`;
mkdirSync(outDir, { recursive: true });

// `Service.method` names, from the generated table.
const source = readFileSync(join(root, "src/lib/anki/generated/core.ts"), "utf8");
const names = Object.fromEntries([...source.matchAll(/^ {2}(\w+): \[(\d+), (\d+)\],$/gm)].map(([, name, service, method]) => [`${service}/${method}`, name]));

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webp": "image/webp" };

const attached = process.env.PREVIEW_CDP;
const browser = attached
  ? await chromium.connectOverCDP(attached)
  : await chromium.launch(process.env.PREVIEW_CHROME ? { executablePath: process.env.PREVIEW_CHROME } : {});
const page = attached
  ? browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => !candidate.url().startsWith("devtools"))
  : await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2, colorScheme: "light" });
if (!page) throw new Error("The app has no page to drive.");
page.on("console", (m) => m.type() === "error" && console.log("console error:", m.text()));
page.on("pageerror", (e) => console.log("page error:", e.message));
if (!attached) await serveApp();

/** Answers the built interface's requests, and stands in for the shell around it. */
async function serveApp() {
  // The interface comes from the preview server's own origin, so the browser lets it call the core.
  await page.route((url) => url.origin === server && !/^\/(core|shell)\//.test(url.pathname), (route) => {
    const path = normalize(decodeURIComponent(new URL(route.request().url()).pathname));
    const file = path === "/" ? "/index.html" : path;
    try {
      return route.fulfill({ body: readFileSync(join(dist, file)), contentType: MIME[extname(file)] ?? "application/octet-stream" });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
  await page.route("http://media.localhost/**", async (route) => {
    const reply = await fetch(`${server}/media${new URL(route.request().url()).pathname}`);
    return route.fulfill({ status: reply.status, body: Buffer.from(await reply.arrayBuffer()), contentType: reply.headers.get("content-type") ?? "text/plain" });
  });
  await page.addInitScript(shell, { langs: (process.env.PREVIEW_LANG ?? "en").split(",") });
  await page.goto(`${server}/`);
}

/** Stands in for the Tauri shell: core calls go to the preview server, the rest get a plain answer. */
function shell({ langs }) {
  const profile = { id: "preview", name: "Preview", folder: "/preview", collectionPath: "/preview/collection.anki2", mediaFolder: "/preview/collection.media", backupFolder: "/preview/backups" };
  const answers = {
    app_info: { version: "0.0.0-preview", ankiVersion: "26.09.4", dataDir: "/preview", langs, platform: "macos" },
    // The Settings and Add windows open beside a main window that has the profile open.
    profiles_list: { profiles: [{ id: "preview", name: "Preview", created: 0 }], lastOpened: "preview", current: location.search.includes("window=") ? profile : null },
    profile_open: profile,
    sync_account_get: null,
    sync_prefs_get: { autoSync: false, syncMedia: true },
    backup_restored: false,
    backups_list: [],
    data_folder_get: { path: "/preview", defaultPath: "/preview", isDefault: true },
    plugins_list: { plugins: [], paused: false, stopped: [] },
    ankiconnect_get: { config: { enabled: false, port: 8765, origins: [], apiKey: "" }, status: { state: "off" } },
    update_check: null,
  };
  const calls = (window.__coreCalls = []);
  let nextId = 1;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => nextId++,
    unregisterCallback() {},
    convertFileSrc: (path, protocol = "asset") => `http://${protocol}.localhost/${encodeURIComponent(path)}`,
    async invoke(command, args, options) {
      // These work on the collection as core calls do, and the preview server answers them as well.
      const shellWork = command.startsWith("shared_guids_");
      if (command === "core_call" || shellWork) {
        const call = { method: shellWork ? command : `${options.headers["x-service"]}/${options.headers["x-method"]}`, at: performance.now(), ms: null };
        calls.push(call);
        const { fail = [], hold = [] } = JSON.parse(sessionStorage.getItem("preview") ?? "{}");
        if (hold.includes(call.method)) return new Promise(() => undefined);
        // A status byte for "failed", then a BackendError holding only its message.
        const message = new TextEncoder().encode("The collection could not be read.");
        if (fail.includes(call.method)) {
          if (shellWork) throw "The collection could not be read.";
          return new Uint8Array([1, 0x0a, message.length, ...message]).buffer;
        }
        const reply = await fetch(shellWork ? `/shell/${command}` : `/core/${call.method}`, { method: "POST", body: shellWork ? JSON.stringify(args ?? {}) : args });
        if (!reply.ok) throw await reply.text();
        const answer = await (command === "shared_guids_count" ? reply.json() : reply.arrayBuffer());
        call.ms = performance.now() - call.at;
        return answer;
      }
      if (command in answers) return structuredClone(answers[command]);
      if (command.startsWith("plugin:event|listen")) return nextId++;
      return null;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}
async function reportCalls(label) {
  const made = await page.evaluate(() => window.__coreCalls.splice(0).map(({ method, ms }) => ({ method, ms })));
  const byName = new Map();
  for (const { method } of made) byName.set(names[method] ?? method, (byName.get(names[method] ?? method) ?? 0) + 1);
  const list = [...byName].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name}×${n}`);
  console.log(`calls ${label}: ${made.length} (${list.join(", ")})`);
}

const methods = Object.fromEntries([...Object.entries(names), ...["shared_guids_count", "shared_guids_repair"].map((name) => [name, name])].map(([method, name]) => [name, method]));
/** Kept in the page's session, so it lasts through a reload. */
async function disturb(change) {
  await page.evaluate((next) => {
    const now = JSON.parse(sessionStorage.getItem("preview") ?? "{}");
    sessionStorage.setItem("preview", JSON.stringify({ ...now, ...next }));
  }, change);
}

for (const step of steps) {
  for (const kind of ["fail", "hold"]) {
    if (!step[kind]) continue;
    const unknown = step[kind].filter((name) => !methods[name]);
    if (unknown.length) throw new Error(`No such core call: ${unknown.join(", ")}`);
    await disturb({ [kind]: step[kind].map((name) => methods[name]) });
  }
  if (step.open !== undefined) await page.goto(new URL(step.open, page.url()).href);
  if (step.size) await page.setViewportSize(step.size);
  if (step.dark !== undefined) await page.emulateMedia({ colorScheme: step.dark ? "dark" : "light" });
  if (step.waitFor) await page.locator(step.waitFor).first().waitFor({ timeout: 20_000 });
  if (step.click) await page.locator(step.click).first().click({ timeout: 10_000 });
  if (step.hover) await page.locator(step.hover).first().hover({ timeout: 10_000 });
  if (step.drag) {
    const [[x1, y1], [x2, y2]] = step.drag;
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 4 });
    await page.mouse.move(x2, y2, { steps: 4 });
    await page.mouse.up();
  }
  if (step.type) await page.keyboard.type(step.type);
  if (step.press) await page.keyboard.press(step.press);
  if (step.wait) await page.waitForTimeout(step.wait);
  if (step.eval) console.log(JSON.stringify(await page.evaluate(step.eval)));
  if (step.shot) {
    const path = join(outDir, `${step.shot}.png`);
    await page.screenshot({ path });
    console.log("shot", path);
  }
  if (step.calls) await reportCalls(step.calls);
}
await browser.close();

// Exercise only the local production bundle, on an ephemeral loopback port.
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import app from "../.vercel/output/functions/__server.func/index.mjs";
const routes = [
  "/",
  "/resultats",
  "/emplois",
  "/moyenne",
  "/login",
  "/student",
  "/community",
  "/membership",
  "/membership-admin",
  "/card-admin",
  "/verify-card",
  "/scan-card",
];
const server = createServer(async (req, res) => {
  try {
    const response = await app.fetch(new Request("http://localhost" + req.url));
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
try {
  for (const path of routes) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    const page = await response.text();
    const hasSignature = ["/", "/emplois", "/resultats", "/community"].includes(path);
    const action = '<script src="/mda-action.js?v=2027" defer></script>';
    assert.equal(page.includes(action), hasSignature, path);
    assert.equal(
      page.replace(action,""),
      readFileSync("src/legacy/" + (path === "/" ? "app" : path.slice(1)) + ".html", "utf8"),
      path,
    );
    console.log("OK", path, Buffer.byteLength(page));
  }
  for (const path of ["/admin-logins", "/admin-rooms", "/admin-footer"]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("cache-control"), /private, no-store/);
    assert.match(await response.text(), /admin-page\.js/);
  }
  const workers = Number(process.env.WORKERS || 12),
    iterations = Number(process.env.RUNS || 20);
  const start = performance.now(),
    times = [];
  let total = 0;
  await Promise.all(
    Array.from({ length: workers }, async (_, i) => {
      for (let n = 0; n < iterations; n++) {
        const t = performance.now();
        const r = await fetch(origin + routes[(i + n) % 6]);
        assert.equal(r.status, 200);
        total += (await r.arrayBuffer()).byteLength;
        times.push(performance.now() - t);
      }
    }),
  );
  const seconds = (performance.now() - start) / 1000;
  times.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      parallel: workers,
      requests: times.length,
      bytes: total,
      rps: +(times.length / seconds).toFixed(1),
      p50: +times[Math.ceil(times.length * 0.5) - 1].toFixed(1),
      p95: +times[Math.ceil(times.length * 0.95) - 1].toFixed(1),
      p99: +times[Math.ceil(times.length * 0.99) - 1].toFixed(1),
    }),
  );
} finally {
  server.close();
  server.closeAllConnections();
}

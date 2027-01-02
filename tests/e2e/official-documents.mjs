import { read, closeBrowser } from "./helpers.mjs";
import { loadApp } from "./load-app.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The local fixture comes from an actual monitor pass. No student grades are constructed.
const base = process.env.ISCAE_LOCAL;
if (!base) throw Error("ISCAE_LOCAL must point to the private output of monitor.py --local");
const docs = JSON.parse(readFileSync(join(base, "schedules.json")));
const file = docs.findIndex((d) => d.effective_date === "2026-11-02");
assert.ok(file >= 0, "November 2 timetable required");
const input = docs[file];
assert.equal(input.page_index.length, 36);
const extraRoutes = async (r, u) => {
  if (u.pathname === "/api/public/official") {
    const isSchedule = u.searchParams.get("kind") === "schedules";
    await r.fulfill({ json: isSchedule ? docs : [] });
    return true;
  }
};
try {
  const pg = await loadApp(read("src/legacy/emplois.html"), { extraRoutes });
  const box = pg.locator("#official-publications");
  await box.waitFor({ state: "visible", timeout: 5000 });
  for (const lang of ["ar", "fr"]) {
    if ((await pg.locator("html").getAttribute("lang")) !== lang) await pg.click("#langBtn");
    await pg.waitForFunction(
      (l) => document.querySelector("#official-publications").lang === l,
      lang,
    );
    await box.locator(".of-picker").selectOption(String(file));
    assert.equal(await box.locator(".of-profile option").count(), 37);
    await box.locator(".of-profile").selectOption("10");
    assert.match(await box.locator(".of-profile option:checked").textContent(), /IG.*L1.*S1.*G3/);
    assert.equal(await box.locator(".of-open").getAttribute("href"), input.source_url + "#page=10");
    for (const width of [320, 390, 768, 1366]) {
      await pg.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await pg.waitForTimeout(180);
      const size = await box.evaluate((e) => [
        e.clientWidth,
        e.scrollWidth,
        document.documentElement.scrollWidth,
        innerWidth,
      ]);
      console.log(lang, size);
      assert.ok(size[1] <= size[0] + 1);
      assert.ok(size[2] <= size[3] + 1);
      if (process.env.CAPTURE && [390, 1366].includes(width))
        await pg.screenshot({
          path: join(process.env.CAPTURE, "timetable-" + lang + width + ".png"),
        });
    }
    await box.locator(".of-profile").selectOption("");
    assert.equal(await box.locator(".of-open").getAttribute("href"), input.source_url);
  }
  assert.deepEqual(pg.errors, []);
  const results = await loadApp(read("src/legacy/resultats.html"), { extraRoutes });
  assert.ok(await results.locator("#official-publications").isHidden());
  if (process.env.CAPTURE)
    await results.screenshot({ path: join(process.env.CAPTURE, "results.png") });
  assert.deepEqual(results.errors, []);
  console.log("PASS 8 schedule layouts, original PDF page selection, empty results feed");
} finally {
  await closeBrowser();
}

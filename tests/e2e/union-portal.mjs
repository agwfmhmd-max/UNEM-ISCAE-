import assert from "node:assert/strict";
import { read, closeBrowser } from "./helpers.mjs";
import { loadApp } from "./load-app.mjs";
try {
  const pg = await loadApp(read("src/legacy/app.html"));
  await pg.locator(".union-cover").waitFor();
  assert.equal(await pg.locator(".union-cover img, .union-art").count(), 0);
  assert.match(await pg.locator("#union-name").innerText(), /الاتحاد الوطني/);
  for (const lang of ["ar", "fr"]) {
    if ((await pg.locator("html").getAttribute("lang")) !== lang) await pg.click("#lang-toggle");
    await pg.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 430, 700, 768, 1024, 1366]) {
      await pg.setViewportSize({ width, height: width < 700 ? 844 : 940 });
      await pg.waitForTimeout(180);
      const layout = await pg.evaluate(() => {
        const cards = Array.from(document.querySelectorAll(".portal-deck .semester-card")).filter(
          (el) => el.offsetWidth > 0,
        );
        function overlap(card) {
          const icon = card.querySelector(".icon-box").getBoundingClientRect();
          const heading = card.querySelector("h3").getBoundingClientRect();
          return (
            icon.bottom > heading.top + 1 &&
            icon.top < heading.bottom - 1 &&
            icon.left < heading.right - 1 &&
            icon.right > heading.left + 1
          );
        }
        const clipping = [
          ...document.querySelectorAll(
            ".hdr-bar, .union-actions, .union-cover, .portal-section, .portal-deck h3, .portal-deck p",
          ),
        ].filter((el) => el.offsetWidth > 0 && el.scrollWidth > el.clientWidth + 1).length;
        return [
          document.documentElement.dir,
          document.documentElement.scrollWidth <= innerWidth + 1,
          clipping,
          cards.some(overlap),
        ];
      });
      assert.deepEqual(
        layout,
        [lang === "ar" ? "rtl" : "ltr", true, 0, false],
        lang + " " + width + " " + JSON.stringify(layout),
      );
    }
    await pg.click(".union-learn");
    await pg.locator("#union-modal-overlay").waitFor({ state: "visible", timeout: 3000 });
    await pg.evaluate(() => closeUnionModal());
    await pg.click(".portal-nav button:nth-child(2)");
    assert.ok(await pg.locator("#study-cycle-selection").isVisible());
    await pg.click(".portal-index");
    assert.ok(await pg.locator(".union-cover").isVisible());
  }
  await pg.click("#theme-toggle");
  assert.ok(await pg.locator("body").evaluate((el) => el.classList.contains("dark-mode")));
  assert.deepEqual(pg.errors, []);
  console.log("PASS 14 layouts + navigation, language, dark mode");
} finally {
  await closeBrowser();
}

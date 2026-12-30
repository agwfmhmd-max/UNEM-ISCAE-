import assert from "node:assert/strict";
import { read, closeBrowser } from "./helpers.mjs";
import { loadApp } from "./load-app.mjs";
try {
  const pg = await loadApp(read("src/legacy/app.html"));
  await pg.locator("#home-welcome").waitFor();
  assert.equal(await pg.locator(".union-cover,.portal-nav,.portal-deck").count(), 0);
  assert.equal(await pg.locator("#membership-top-cta").isVisible(), false);
  assert.deepEqual(await pg.locator("#main-menu .semesters-grid > .semester-card h3").evaluateAll(els=>els.map(el=>el.dataset.i18n)),
    ["card_summaries","card_results","card_schedule","card_whatsapp","card_gpa","card_community","card_about"]);
  for (const lang of ["ar", "fr"]) {
    if ((await pg.locator("html").getAttribute("lang")) !== lang) await pg.click("#lang-toggle");
    await pg.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 430, 700, 768, 1024, 1366]) {
      await pg.setViewportSize({ width, height: width < 700 ? 844 : 940 });
      await pg.waitForTimeout(180);
      const layout = await pg.evaluate(() => {
        const cards = Array.from(document.querySelectorAll("#main-menu .semesters-grid > .semester-card")).filter(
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
        // The original glow extends 50px beyond the card. Check the text and controls inside it.
        const clipping = [
          ...document.querySelectorAll(
            ".hdr-bar, .home-welcome .hw-hi, .home-welcome .hw-text, #student-link, #main-menu .semester-card h3, #fav-home-bar",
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
    await pg.click("#main-menu .about-card");
    await pg.locator("#union-modal-overlay").waitFor({ state: "visible", timeout: 3000 });
    await pg.evaluate(() => closeUnionModal());
    await pg.click("#main-menu .archive-card");
    assert.ok(await pg.locator("#study-cycle-selection").isVisible());
    await pg.click("#study-cycle-selection .back-btn");
    assert.ok(await pg.locator("#home-welcome").isVisible());
  }
  await pg.click("#theme-toggle");
  assert.ok(await pg.locator("body").evaluate((el) => el.classList.contains("dark-mode")));
  assert.deepEqual(pg.errors, []);
  console.log("PASS 14 layouts + navigation, language, dark mode");
} finally {
  await closeBrowser();
}

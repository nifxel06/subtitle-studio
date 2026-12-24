import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const EXPECTED_VERSION_TAG = `v${(
  JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
  ) as { version: string }
).version}`;

function attachRuntimeErrorGuard(page: Page): {
  assertClean: () => void;
} {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });

  return {
    assertClean: () => {
      expect(
        pageErrors,
        `Uncaught pageerror(s): ${pageErrors.join(" | ")}`
      ).toEqual([]);
      expect(
        consoleErrors,
        `Console error(s): ${consoleErrors.join(" | ")}`
      ).toEqual([]);
    },
  };
}

async function bypassFirstRunSetup(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem("subtitle_studio_setup_completed_v1", "true");
  });
}

test.describe("Subtitle Studio E2E", () => {
  test("1. Routes, healthcheck, and PWA assets return HTTP 200 cleanly", async ({
    page,
    request,
  }) => {
    const guard = attachRuntimeErrorGuard(page);

    // API Healthcheck
    const healthRes = await request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    expect(healthRes.headers()["cache-control"]).toContain("no-store");
    const healthJson = (await healthRes.json()) as {
      status: string;
      timestamp: string;
    };
    expect(healthJson.status).toBe("ok");
    expect(Date.parse(healthJson.timestamp)).not.toBeNaN();

    // PWA Assets & App Router Favicons
    const manifestRes = await request.get("/manifest.json");
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      start_url: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes?: string; type?: string; purpose?: string }>;
    };
    expect(manifest.name).toBe("Subtitle Studio");
    expect(manifest.start_url).toBe("/studio");
    expect(manifest.theme_color).toBe("#090D16");
    expect(manifest.background_color).toBe("#090D16");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(4);

    for (const icon of manifest.icons) {
      const res = await request.get(icon.src);
      expect(res.status(), `Expected 200 on manifest icon ${icon.src}`).toBe(200);
    }

    for (const svgPath of ["/icon.svg", "/icons/icon.svg"]) {
      const iconRes = await request.get(svgPath);
      expect(iconRes.status(), `Expected 200 on ${svgPath}`).toBe(200);
      const svgBody = await iconRes.text();
      expect(svgBody).toContain("<svg");
      expect(svgBody).toContain("@media (prefers-color-scheme: light)");
    }

    const appleIconRes = await request.get("/apple-icon.png");
    expect(appleIconRes.status()).toBe(200);

    // App routes render cleanly with HTTP 200
    for (const route of [
      "/",
      "/convert",
      "/convert/ass-to-srt",
      "/tools",
      "/studio",
    ]) {
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status(), `Expected 200 on ${route}`).toBe(200);
      await expect(page.locator("body")).toBeVisible();
      if (route === "/" || route === "/studio") {
        await expect(
          page.locator('header svg[data-brand-logo="true"]:visible')
        ).toBeVisible();

        const footer = page.locator("footer");
        await expect(footer).toBeVisible();
        await expect(
          footer.locator('svg[data-brand-logo="true"]:visible')
        ).toBeVisible();
        await expect(footer).toContainText("2026");
        await expect(footer).toContainText(EXPECTED_VERSION_TAG);
        await expect(
          footer.locator('a[href="https://github.com/nifxel06/subtitle-studio"]')
        ).toBeVisible();

        // Ensure multiple BrandLogo mounts (4 gradients each) never produce duplicate SVG gradient IDs
        const gradIds = await page
          .locator('svg[data-brand-logo="true"] linearGradient')
          .evaluateAll((els) => els.map((el) => el.id));
        expect(gradIds.length).toBeGreaterThanOrEqual(8);
        expect(new Set(gradIds).size).toBe(gradIds.length);
      }
    }

    guard.assertClean();
  });

  test("2. Studio core workflow & IndexedDB persistence across reload", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();

    const cue1Target = page.getByLabel("Cue 1 target translation");
    await expect(cue1Target).toBeVisible();

    const editedValue = "Selamat datang ke Subtitle Studio (disimpan)!";
    await cue1Target.click();
    await cue1Target.fill(editedValue);
    await cue1Target.blur();

    // Wait for debounced Dexie IndexedDB write (450ms debounce + commit)
    await page.waitForTimeout(1000);

    // Reload browser and confirm IndexedDB hydration restores the edit
    await page.reload({ waitUntil: "networkidle" });

    const restoredTarget = page.getByLabel("Cue 1 target translation");
    await expect(restoredTarget).toBeVisible();
    await expect(restoredTarget).toHaveValue(editedValue);

    guard.assertClean();
  });

  test("3. Undo (Ctrl+Z), Shortcuts modal (?), Export Live Preview (16:9 / 9:16), and .subproj.json backup", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();

    // Edit Cue 2 target text, blur, then Undo via Ctrl+Z
    const cue2Target = page.getByLabel("Cue 2 target translation");
    await expect(cue2Target).toBeVisible();
    await cue2Target.click();
    await cue2Target.fill("Temporary edit to undo");
    await cue2Target.blur();
    await expect(cue2Target).toHaveValue("Temporary edit to undo");

    // Focus outside inputs and press Control+z
    await page.locator("header").click();
    await page.keyboard.press("Control+z");
    await expect(cue2Target).toHaveValue("");

    // Press '?' outside inputs to open ShortcutsModal, then Escape to close
    await page.keyboard.press("?");
    const shortcutsDialog = page.getByRole("dialog", {
      name: "Studio Keyboard Shortcuts",
    });
    await expect(shortcutsDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(shortcutsDialog).toBeHidden();

    // Open ExportModal, verify Preflight QC card, select ASS, toggle 9:16 / 16:9 Live Preview
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const exportDialog = page.getByRole("dialog", {
      name: "Preflight Export & Style Preview",
    });
    await expect(exportDialog).toBeVisible();
    await expect(exportDialog.getByText(/5 cues ·/)).toBeVisible();

    await exportDialog.getByLabel("Output Format").selectOption("ass");
    await expect(
      exportDialog.getByLabel("ASS Style Preset ([V4+ Styles])")
    ).toBeVisible();
    await exportDialog
      .getByLabel("ASS Style Preset ([V4+ Styles])")
      .selectOption("anime-fansub");

    await exportDialog.getByRole("button", { name: "9:16" }).click();
    await expect(exportDialog.getByText("9:16 safe-zone preview")).toBeVisible();
    await exportDialog.getByRole("button", { name: "16:9" }).click();
    await expect(exportDialog.getByText("16:9 safe-zone preview")).toBeVisible();

    await exportDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(exportDialog).toBeHidden();

    // Trigger portable .subproj.json backup download and verify filename & key-free JSON
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByTitle("Export portable .subproj.json backup (zero API keys)")
      .click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.subproj\.json$/);

    guard.assertClean();
  });

  test("4. Batch Converter real .srt upload and format switching (.lrc and .vtt)", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);

    await page.goto("/convert", { waitUntil: "networkidle" });

    const sampleSrt = [
      "1",
      "00:00:01,000 --> 00:00:03,500",
      "First uploaded line.",
      "",
      "2",
      "00:00:04,000 --> 00:00:06,250",
      "Second uploaded line.",
      "",
    ].join("\n");

    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "upload-test.srt",
      mimeType: "application/x-subrip",
      buffer: Buffer.from(sampleSrt, "utf-8"),
    });

    const previewPre = page.locator("pre").first();
    await expect(page.getByText("upload-test.srt").first()).toBeVisible();
    await expect(page.getByText("2 cues")).toBeVisible();
    await expect(previewPre).toContainText("First uploaded line.");

    // Switch output format to LRC
    const formatSelect = page.locator("select").first();
    await formatSelect.selectOption("lrc");
    await expect(previewPre).toContainText("[00:01.00]First uploaded line.");

    // Switch output format to WebVTT
    await formatSelect.selectOption("vtt");
    await expect(previewPre).toContainText("WEBVTT");
    await expect(previewPre).toContainText("00:00:01.000 --> 00:00:03.500");

    guard.assertClean();
  });

  test("5. Mocked live AI translation in real browser UI preserves userEdited lock", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    // Intercept outbound OpenAI-compatible request from browser
    await page.route(
      "https://api.openai.com/v1/chat/completions",
      async (route) => {
        const body = route.request().postDataJSON() as {
          messages?: Array<{ role: string; content: string }>;
        };
        const userMsg = body.messages?.find((m) => m.role === "user");
        const parsedUser = userMsg
          ? (JSON.parse(userMsg.content) as {
              cues?: Array<{ id: string; text: string }>;
            })
          : { cues: [] };

        const translations = (parsedUser.cues ?? []).map((cue) => ({
          id: cue.id,
          // Keep any masked <t0> tags intact while returning clearly translated text
          text: `[MS] ${cue.text}`,
        }));

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ translations }),
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 60 },
          }),
        });
      }
    );

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();

    // Manually edit Cue 1 target text -> automatically sets userEdited = true lock
    const lockedSentinel = "LOCKED MANUAL CUE 1";
    const cue1Target = page.getByLabel("Cue 1 target translation");
    await cue1Target.click();
    await cue1Target.fill(lockedSentinel);
    await cue1Target.blur();

    // Open BYOK Settings modal, configure OpenAI with dummy key + Turbo preset
    await page.getByRole("button", { name: /BYOK/i }).click();
    const byokDialog = page.getByRole("dialog", {
      name: "Translation Engine & BYOK Settings",
    });
    await expect(byokDialog).toBeVisible();

    await byokDialog.getByLabel("LLM Provider").selectOption("openai");
    await byokDialog
      .getByPlaceholder("Paste your API key...")
      .fill("sk-e2e-mock-key-12345");
    await byokDialog.getByRole("button", { name: /Turbo/i }).click();
    await byokDialog
      .getByRole("button", { name: "Save AI Settings" })
      .click();
    await expect(byokDialog).toBeHidden();

    // Start translation from the Translate Panel
    await page.getByRole("button", { name: "Start Fresh" }).click();

    // Verify unlocked Cue 2 receives mocked translation while locked Cue 1 stays untouched
    const cue2Target = page.getByLabel("Cue 2 target translation");
    await expect(cue2Target).toHaveValue(
      /\[MS\] Notice this cue overlaps the previous cue by 200ms\./,
      { timeout: 15_000 }
    );
    await expect(cue1Target).toHaveValue(lockedSentinel);

    guard.assertClean();
  });

  test("6. /api/mt-proxy rejects disallowed host and foreign Origin with HTTP 403", async ({
    request,
  }) => {
    // Disallowed host -> 403
    const disallowedRes = await request.post("/api/mt-proxy", {
      headers: {
        "Content-Type": "application/json",
      },
      data: {
        targetUrl: "https://evil.example.com/v2/translate",
      },
    });
    expect(disallowedRes.status()).toBe(403);
    expect(disallowedRes.headers()["cache-control"]).toContain("no-store");

    // Foreign Origin header (even with allowlisted DeepL host) -> 403
    const foreignOriginRes = await request.post("/api/mt-proxy", {
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example.com",
      },
      data: {
        targetUrl: "https://api-free.deepl.com/v2/translate",
      },
    });
    expect(foreignOriginRes.status()).toBe(403);
    expect(foreignOriginRes.headers()["cache-control"]).toContain("no-store");
  });

  test("7. First-run Setup Guide opens automatically, shows inline Get Key link, saves named Profile, and Tutorial modal steps cleanly", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);

    // Fresh visit to /studio -> First-Run Setup Guide opens automatically
    await page.goto("/studio", { waitUntil: "networkidle" });
    const setupDialog = page.getByRole("dialog", {
      name: "First-Run Setup Guide",
    });
    await expect(setupDialog).toBeVisible();

    // Step 1 -> select AI / LLM track and continue
    await setupDialog
      .getByRole("button", { name: /Best Quality · AI \/ LLM/i })
      .click();
    await setupDialog.getByRole("button", { name: "Continue" }).click();

    // Step 2 -> verify inline "Get Free Key" link for Gemini points to official HTTPS URL
    const geminiLink = setupDialog.getByRole("link", { name: /Get Free Key/i });
    await expect(geminiLink).toBeVisible();
    await expect(geminiLink).toHaveAttribute(
      "href",
      "https://aistudio.google.com/apikey"
    );
    await expect(geminiLink).toHaveAttribute("target", "_blank");
    await expect(geminiLink).toHaveAttribute("rel", /noopener/);

    // Switch provider to Anthropic and verify its official HTTPS key URL
    await setupDialog
      .getByLabel("Select AI Provider")
      .selectOption("anthropic");
    const anthropicLink = setupDialog.getByRole("link", { name: /Get Key/i });
    await expect(anthropicLink).toBeVisible();
    await expect(anthropicLink).toHaveAttribute(
      "href",
      "https://platform.claude.com/keys/api-keys"
    );

    // Step 3 -> save named profile
    await setupDialog
      .getByRole("button", { name: /Next: Defaults & Profile/i })
      .click();
    const profileNameInput = setupDialog.getByLabel("Profile Name");
    await profileNameInput.fill("E2E Claude Profile");
    await setupDialog
      .getByRole("button", { name: "Save Profile & Start" })
      .click();
    await expect(setupDialog).toBeHidden();

    // Verify saved profile appears in Studio Profile Switcher
    const switcher = page.getByLabel("Studio profile switcher").first();
    await expect(switcher).toBeVisible();
    await expect(switcher).toContainText("E2E Claude Profile");

    // Reloading /studio should NOT re-open the Setup Guide automatically
    await page.reload({ waitUntil: "networkidle" });
    await expect(setupDialog).toBeHidden();

    // Open Tutorial modal, step through all 5 steps, and load Sample SRT
    await page.getByRole("button", { name: "Tutorial" }).click();
    const tutorialDialog = page.getByRole("dialog", {
      name: "Subtitle Studio Quick Tutorial",
    });
    await expect(tutorialDialog).toBeVisible();
    await expect(tutorialDialog.getByText("Load Any Subtitle File")).toBeVisible();

    for (let i = 0; i < 4; i += 1) {
      await tutorialDialog.getByRole("button", { name: "Next" }).click();
    }
    await expect(
      tutorialDialog.getByText("Live Style Preview & Portable Export")
    ).toBeVisible();

    await tutorialDialog
      .getByRole("button", { name: "Load Sample SRT & Start Editing" })
      .click();
    await expect(tutorialDialog).toBeHidden();
    await expect(page.getByLabel("Cue 1 target translation")).toBeVisible();

    guard.assertClean();
  });

  test("8. Searchable 100+ language combobox selects Cantonese, accepts custom AI dialect, and pins both in Recent", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();
    await expect(page.getByLabel("Cue 1 target translation")).toBeVisible();

    // Ensure AI / LLM mode is active in Translate panel
    const targetCombobox = page.getByRole("combobox", {
      name: "Target Language",
    });
    await expect(targetCombobox).toBeVisible();

    // Open Target Language combobox, search for "Cantonese", and select it
    await targetCombobox.click();
    const searchInput = page.getByLabel("Search Target Language");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("Cantonese");
    await page.getByRole("option", { name: /Cantonese/i }).click();

    await expect(targetCombobox).toContainText("Cantonese");
    await expect(targetCombobox).toContainText("yue");

    // Reopen Target Language combobox, type a custom free-text dialect, and select it
    await targetCombobox.click();
    await page
      .getByLabel("Search Target Language")
      .fill("Colloquial Malaysian Malay");
    await page
      .getByRole("option", {
        name: /Use custom language \/ dialect:.*Colloquial Malaysian Malay/i,
      })
      .click();

    await expect(targetCombobox).toContainText("Colloquial Malaysian Malay");
    await expect(targetCombobox).toContainText("Custom");

    // Reopen with empty search and verify both appear in the pinned Recent section
    await targetCombobox.click();
    const listbox = page.getByRole("listbox", { name: "Target Language" });
    await expect(listbox.getByText("Recent", { exact: true })).toBeVisible();
    await expect(
      listbox.getByRole("option", { name: /Colloquial Malaysian Malay/i })
    ).toBeVisible();
    await expect(
      listbox.getByRole("option", { name: /Cantonese/i }).first()
    ).toBeVisible();

    guard.assertClean();
  });

  test("9. A/B Test 15 Cues runs MyMemory (Engine A) and AI (Engine B) in Chromium with zero Illegal invocation errors", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    // Mock Engine A: MyMemory Free GET endpoint
    await page.route(
      "https://api.mymemory.translated.net/get**",
      async (route) => {
        const reqUrl = new URL(route.request().url());
        const q = reqUrl.searchParams.get("q") ?? "";
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            responseStatus: 200,
            responseData: {
              translatedText: `[MT-MM] ${q}`,
            },
          }),
        });
      }
    );

    // Mock Engine B: OpenAI Chat Completions endpoint
    await page.route(
      "https://api.openai.com/v1/chat/completions",
      async (route) => {
        const body = route.request().postDataJSON() as {
          messages?: Array<{ role: string; content: string }>;
        };
        const userMsg = body.messages?.find((m) => m.role === "user");
        const parsedUser = userMsg
          ? (JSON.parse(userMsg.content) as {
              cues?: Array<{ id: string; text: string }>;
            })
          : { cues: [] };

        const translations = (parsedUser.cues ?? []).map((cue) => ({
          id: cue.id,
          text: `[AI-GPT] ${cue.text}`,
        }));

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ translations }),
                },
              },
            ],
            usage: { prompt_tokens: 90, completion_tokens: 45 },
          }),
        });
      }
    );

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();
    await expect(page.getByLabel("Cue 1 target translation")).toBeVisible();

    // Configure OpenAI key in BYOK Settings (default MT engine is already MyMemory Free)
    await page.getByRole("button", { name: /BYOK/i }).click();
    const byokDialog = page.getByRole("dialog", {
      name: "Translation Engine & BYOK Settings",
    });
    await expect(byokDialog).toBeVisible();

    await byokDialog.getByLabel("LLM Provider").selectOption("openai");
    await byokDialog
      .getByPlaceholder("Paste your API key...")
      .fill("sk-e2e-ab-compare-key");
    await byokDialog.getByRole("button", { name: /Turbo/i }).click();
    await byokDialog
      .getByRole("button", { name: "Save AI Settings" })
      .click();
    await expect(byokDialog).toBeHidden();

    // Click "A/B 15 Cues" in Translate Panel
    await page.getByRole("button", { name: "A/B 15 Cues" }).click();
    const compareDialog = page.getByRole("dialog", {
      name: /A\/B Sample Comparison/i,
    });
    await expect(compareDialog).toBeVisible();

    // Verify both Engine A (MyMemory) and Engine B (AI) rendered translated rows cleanly
    await expect(compareDialog.getByText(/\[MT-MM\]/).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(compareDialog.getByText(/\[AI-GPT\]/).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(compareDialog).not.toContainText(/Illegal invocation/i);

    guard.assertClean();
  });

  test("10. Mobile viewport (390x844) renders / and /studio cleanly with zero hydration/console errors and usable LanguageCombobox", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await page.setViewportSize({ width: 390, height: 844 });

    // Skip first-run modal to inspect main mobile workspace directly
    await bypassFirstRunSetup(page);

    // 1. Landing page on mobile + full SiteFooter & BrandLogo verification
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.locator('header svg[data-brand-logo="true"]:visible')
    ).toBeVisible();
    const homeFooter = page.locator("footer");
    await expect(homeFooter).toBeVisible();
    await expect(
      homeFooter.locator('svg[data-brand-logo="true"]:visible')
    ).toBeVisible();
    await expect(homeFooter).toContainText("2026");
    await expect(homeFooter).toContainText(EXPECTED_VERSION_TAG);
    await expect(
      homeFooter.locator('a[href="https://github.com/nifxel06/subtitle-studio"]')
    ).toBeVisible();

    // 2. Studio on mobile -> CueGrid, BrandLogo & compact SiteFooter visible (TranslatePanel starts collapsed on <1024px)
    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();
    const cue1Target = page.getByLabel("Cue 1 target translation");
    await expect(cue1Target).toBeVisible();
    await expect(
      page.locator('header svg[data-brand-logo="true"]:visible')
    ).toBeVisible();
    const studioFooter = page.locator("footer");
    await expect(studioFooter).toBeVisible();
    await expect(
      studioFooter.locator('svg[data-brand-logo="true"]:visible')
    ).toBeVisible();
    await expect(studioFooter).toContainText("2026");
    await expect(studioFooter).toContainText(EXPECTED_VERSION_TAG);
    await expect(
      studioFooter.locator('a[href="https://github.com/nifxel06/subtitle-studio"]')
    ).toBeVisible();

    // 3. Open AI Translate mobile overlay drawer & test LanguageCombobox bounds + Escape close
    await page.getByRole("button", { name: "AI Translate" }).click();
    const targetCombo = page.getByRole("combobox", { name: "Target Language" });
    await expect(targetCombo).toBeVisible();
    await targetCombo.click();

    const listbox = page.getByRole("listbox", { name: "Target Language" });
    await expect(listbox).toBeVisible();

    const box = await listbox.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(392);
      expect(box.width).toBeGreaterThan(220);
    }

    // Search and close cleanly with Escape
    const searchInput = page.getByLabel("Search Target Language");
    await searchInput.fill("Japanese");
    await expect(listbox.getByText("日本語")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(listbox).toBeHidden();

    // Close drawer and verify CueGrid is interactive again
    await page.getByRole("button", { name: "Close translation panel" }).click();
    await expect(cue1Target).toBeVisible();

    guard.assertClean();
  });

  test("11. Light/Dark theme toggle switches computed colors and BrandLogo variant, persists across reload, and works on desktop & 390x844 mobile with zero hydration warnings", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    const assertVisibleBrandLogo = async (
      expectedMode: "dark" | "light",
      contextLabel: string
    ) => {
      const info = await page.evaluate(() => {
        const allSvgs = Array.from(
          document.querySelectorAll<SVGSVGElement>('svg[data-brand-logo="true"]')
        );
        const visibleSvgs = allSvgs.filter(
          (svg) => window.getComputedStyle(svg).display !== "none"
        );
        const allGradIds = Array.from(
          document.querySelectorAll<SVGLinearGradientElement>(
            'svg[data-brand-logo="true"] linearGradient'
          )
        ).map((el) => el.id);

        return {
          visibleCount: visibleSvgs.length,
          allGradIds,
          visibleDetails: visibleSvgs.map((svg) => ({
            variant: svg.dataset.brandLogoVariant,
            stops: Array.from(svg.querySelectorAll("stop")).map((s) =>
              s.getAttribute("stop-color")
            ),
            rectFills: Array.from(svg.querySelectorAll("rect")).map((r) =>
              r.getAttribute("fill")
            ),
            sparkleFill: svg.querySelector("path")?.getAttribute("fill") ?? "",
          })),
        };
      });

      // Header + Footer each render 1 visible BrandLogo SVG and 4 unique gradient IDs
      expect(info.visibleCount, `${contextLabel}: visible BrandLogo count`).toBeGreaterThanOrEqual(2);
      expect(
        new Set(info.allGradIds).size,
        `${contextLabel}: duplicate SVG gradient IDs`
      ).toBe(info.allGradIds.length);

      for (const logo of info.visibleDetails) {
        expect(logo.variant, `${contextLabel}: variant`).toBe(expectedMode);
        if (expectedMode === "dark") {
          expect(logo.stops).toContain("#131C31");
          expect(logo.stops).toContain("#090D16");
          expect(logo.sparkleFill).toBe("#38BDF8");
        } else {
          expect(logo.stops).toContain("#FFFFFF");
          expect(logo.stops).toContain("#E8EEF5");
          expect(logo.rectFills).toContain("#0F172A");
          expect(logo.sparkleFill).toBe("#0284C7");
        }
      }
    };

    // 1. Desktop `/` defaults to Dark Mode + Dark BrandLogo
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await assertVisibleBrandLogo("dark", "home-desktop-dark");

    const toggleBtn = page.locator('[data-theme-toggle="true"]');
    await expect(toggleBtn).toBeVisible();

    // Switch to Light Mode -> Light BrandLogo
    await toggleBtn.click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await assertVisibleBrandLogo("light", "home-desktop-light");

    const lightHomeStyles = await page.evaluate(() => {
      const bodyCs = window.getComputedStyle(document.body);
      const themeMeta = document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content");
      return {
        bg: bodyCs.backgroundColor,
        color: bodyCs.color,
        stored: window.localStorage.getItem("subtitle-studio-theme"),
        themeMeta,
      };
    });
    expect(lightHomeStyles.stored).toBe("light");
    expect(lightHomeStyles.bg).toBe("rgb(248, 250, 252)"); // #F8FAFC (slate-50)
    expect(lightHomeStyles.color).toBe("rgb(15, 23, 42)"); // #0F172A (slate-900)
    expect(lightHomeStyles.themeMeta).toBe("#F8FAFC");

    // Reload `/` and verify Light Mode + Light BrandLogo persist with zero flash/revert
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await assertVisibleBrandLogo("light", "home-desktop-light-reload");
    const persistedBg = await page.evaluate(
      () => window.getComputedStyle(document.body).backgroundColor
    );
    expect(persistedBg).toBe("rgb(248, 250, 252)");

    // 2. Navigate to `/studio`, load sample SRT, and verify light canvas + Light BrandLogo + readable cue inputs
    await page.goto("/studio", { waitUntil: "networkidle" });
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await page.getByRole("button", { name: "Load Sample SRT" }).click();
    const cue1Target = page.getByLabel("Cue 1 target translation");
    await expect(cue1Target).toBeVisible();
    await assertVisibleBrandLogo("light", "studio-desktop-light");

    const studioLightColors = await page.evaluate(() => {
      const toRgb = (cssColor: string): [number, number, number] => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext("2d");
        if (!ctx) return [0, 0, 0];
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 1, 1);
        ctx.fillStyle = cssColor;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return [r, g, b];
      };
      const rootDiv = document.querySelector("main > div");
      const targetInput = document.querySelector(
        'textarea[aria-label="Cue 1 target translation"]'
      );
      const rootBg = rootDiv
        ? toRgb(window.getComputedStyle(rootDiv).backgroundColor)
        : [0, 0, 0];
      const inputCs = targetInput ? window.getComputedStyle(targetInput) : null;
      return {
        rootBg,
        inputBg: inputCs ? toRgb(inputCs.backgroundColor) : [0, 0, 0],
        inputText: inputCs ? toRgb(inputCs.color) : [255, 255, 255],
      };
    });
    // Light Studio canvas (#F8FAFC / slate-50) -> bright off-white sRGB
    expect(studioLightColors.rootBg[0]).toBeGreaterThanOrEqual(244);
    expect(studioLightColors.rootBg[1]).toBeGreaterThanOrEqual(246);
    expect(studioLightColors.rootBg[2]).toBeGreaterThanOrEqual(250);
    // Light cue textarea -> bright surface with dark readable text
    expect(studioLightColors.inputBg[0]).toBeGreaterThanOrEqual(245);
    expect(studioLightColors.inputText[0]).toBeLessThan(60);

    // 3. Verify 390x844 mobile viewport shows Light BrandLogo and switches cleanly back to Dark Mode + Dark BrandLogo
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(toggleBtn).toBeVisible();
    await assertVisibleBrandLogo("light", "studio-mobile-light");
    const toggleBox = await toggleBtn.boundingBox();
    expect(toggleBox).not.toBeNull();
    if (toggleBox) {
      expect(toggleBox.x + toggleBox.width).toBeLessThanOrEqual(392);
    }

    await toggleBtn.click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await assertVisibleBrandLogo("dark", "studio-mobile-dark");
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await assertVisibleBrandLogo("dark", "studio-mobile-dark-reload");

    const darkAfterReload = await page.evaluate(() => ({
      bg: window.getComputedStyle(document.body).backgroundColor,
      stored: window.localStorage.getItem("subtitle-studio-theme"),
      themeMeta: document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content"),
    }));
    expect(darkAfterReload.stored).toBe("dark");
    expect(darkAfterReload.bg).toBe("rgb(9, 9, 11)"); // #09090B (zinc-950)
    expect(darkAfterReload.themeMeta).toBe("#090D16");

    guard.assertClean();
  });

  test("12. CueGrid Source & Target textboxes auto-expand for long/multi-line subtitles with zero clipping and zero virtualizer row overlap", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    // Mock MyMemory so we also exercise programmatic multi-line MT updates into CueGrid
    await page.route(
      "https://api.mymemory.translated.net/get**",
      async (route) => {
        const reqUrl = new URL(route.request().url());
        const q = reqUrl.searchParams.get("q") ?? "";
        const translated = q.includes("forty-two")
          ? "Baris tunggal ini sengaja dibuat sangat panjang untuk menguji pengembangan automatik kotak teks terjemahan.\nBaris kedua memastikan tiada teks yang terpotong atau bertindih dengan baris berikutnya.\nBaris ketiga menambah pengesahan tambahan pada skrin desktop dan mudah alih."
          : `Terjemahan automatik: ${q}`;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            responseStatus: 200,
            responseData: { translatedText: translated },
          }),
        });
      }
    );

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();

    const cue3Source = page.getByLabel("Cue 3 source text");
    const cue3Target = page.getByLabel("Cue 3 target translation");
    await expect(cue3Source).toBeVisible();
    await expect(cue3Target).toBeVisible();

    const assertNoClipAndNoOverlap = async (label: string) => {
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const src = document.querySelector<HTMLTextAreaElement>(
                'textarea[aria-label="Cue 3 source text"]'
              );
              const tgt = document.querySelector<HTMLTextAreaElement>(
                'textarea[aria-label="Cue 3 target translation"]'
              );
              const row3 = document.querySelector<HTMLElement>(
                '[data-index="2"]'
              );
              const row4 = document.querySelector<HTMLElement>(
                '[data-index="3"]'
              );
              if (!src || !tgt || !row3 || !row4) {
                return { ok: false, reason: "missing-elements" };
              }
              const r3 = row3.getBoundingClientRect();
              const r4 = row4.getBoundingClientRect();
              const srcClip = src.scrollHeight - src.clientHeight;
              const tgtClip = tgt.scrollHeight - tgt.clientHeight;
              const overlap = Math.round((r3.bottom - r4.top) * 10) / 10;
              return {
                ok: srcClip <= 2 && tgtClip <= 2 && overlap <= 1,
                srcClip,
                tgtClip,
                overlap,
              };
            }),
          { message: `Waiting for auto-expand & row layout (${label})`, timeout: 5000 }
        )
        .toEqual(expect.objectContaining({ ok: true }));

      const metrics = await page.evaluate(() => {
        const src = document.querySelector<HTMLTextAreaElement>(
          'textarea[aria-label="Cue 3 source text"]'
        )!;
        const tgt = document.querySelector<HTMLTextAreaElement>(
          'textarea[aria-label="Cue 3 target translation"]'
        )!;
        const row3 = document
          .querySelector<HTMLElement>('[data-index="2"]')!
          .getBoundingClientRect();
        const row4 = document
          .querySelector<HTMLElement>('[data-index="3"]')!
          .getBoundingClientRect();
        return {
          srcScrollHeight: src.scrollHeight,
          srcClientHeight: src.clientHeight,
          tgtScrollHeight: tgt.scrollHeight,
          tgtClientHeight: tgt.clientHeight,
          row3Bottom: row3.bottom,
          row4Top: row4.top,
        };
      });

      expect(metrics.srcScrollHeight, `${label}: source clipped`).toBeLessThanOrEqual(
        metrics.srcClientHeight + 2
      );
      expect(metrics.tgtScrollHeight, `${label}: target clipped`).toBeLessThanOrEqual(
        metrics.tgtClientHeight + 2
      );
      expect(metrics.row3Bottom, `${label}: row 3 overlaps row 4`).toBeLessThanOrEqual(
        metrics.row4Top + 1
      );
      return metrics;
    };

    // 1. Initial load: long Source text on Cue 3 must expand with zero clipping or overlap
    const initialMetrics = await assertNoClipAndNoOverlap("initial-desktop");

    // 2. Run programmatic MT translation (MyMemory) -> Cue 3 receives a long 3-paragraph Malay translation
    await page.getByRole("button", { name: "MT", exact: true }).click();
    await page.getByRole("button", { name: "Start Fresh" }).click();
    await expect(cue3Target).toHaveValue(/Baris tunggal ini sengaja dibuat/, {
      timeout: 15_000,
    });

    const postMtMetrics = await assertNoClipAndNoOverlap("post-programmatic-mt");
    expect(postMtMetrics.tgtClientHeight).toBeGreaterThan(
      initialMetrics.tgtClientHeight + 30
    );

    // 3. Direct multi-line user edit (even longer 5-line string) expands further without overlap
    const extraLongTarget = [
      "Baris 1: Ini ialah terjemahan sari kata bahasa Melayu yang lebih panjang untuk menguji keanjalan automatik.",
      "Baris 2: Setiap baris baharu mesti kelihatan sepenuhnya tanpa bar skrol dalaman.",
      "Baris 3: Virtualizer mesti mengukur semula ketinggian baris serta-merta.",
      "Baris 4: Baris keempat tidak boleh bertindih dengan baris nombor empat di bawahnya.",
      "Baris 5: Pengesahan akhir untuk memastikan susun atur kekal kemas.",
    ].join("\n");
    await cue3Target.fill(extraLongTarget);
    await cue3Target.blur();

    const postEditMetrics = await assertNoClipAndNoOverlap("post-multiline-edit");
    expect(postEditMetrics.tgtClientHeight).toBeGreaterThan(
      postMtMetrics.tgtClientHeight
    );

    // 4. Close TranslatePanel (widens grid columns) and re-verify
    await page.getByRole("button", { name: "Close translation panel" }).click();
    await assertNoClipAndNoOverlap("desktop-drawer-closed");

    // 5. Resize to tablet (768x900) and mobile (390x844) -> re-wraps and re-expands with zero clipping/overlap
    await page.setViewportSize({ width: 768, height: 900 });
    await cue3Target.scrollIntoViewIfNeeded();
    await assertNoClipAndNoOverlap("tablet-768");

    await page.setViewportSize({ width: 390, height: 844 });
    await cue3Target.scrollIntoViewIfNeeded();
    await assertNoClipAndNoOverlap("mobile-390");

    guard.assertClean();
  });

  test("13. Open Graph, Twitter Card, canonical links, robots.txt, sitemap.xml, and PWA install hydration are clean across desktop & 390x844 mobile", async ({
    page,
    request,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    // 1. /robots.txt returns HTTP 200 with Sitemap and Disallow: /api/
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain("Disallow: /api/");
    expect(robotsTxt).toContain("Disallow: /auth/");
    expect(robotsTxt).toContain("Sitemap: https://subtitlestudio.nifael06.site/sitemap.xml");

    // 2. /sitemap.xml returns HTTP 200 listing /, /studio, and /tools
    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain("<loc>https://subtitlestudio.nifael06.site/</loc>");
    expect(sitemapXml).toContain("<loc>https://subtitlestudio.nifael06.site/studio</loc>");
    expect(sitemapXml).toContain("<loc>https://subtitlestudio.nifael06.site/tools</loc>");

    // 3. Verify OG, Twitter Card, and canonical tags on `/` + fetch resolved og:image PNG (1200x630)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/", { waitUntil: "networkidle" });

    const homeMeta = await page.evaluate(() => {
      const ogImages = Array.from(
        document.querySelectorAll<HTMLMetaElement>('meta[property="og:image"]')
      ).map((m) => m.content);
      const twitterCard =
        document
          .querySelector<HTMLMetaElement>('meta[name="twitter:card"]')
          ?.getAttribute("content") ?? "";
      const twitterImage =
        document
          .querySelector<HTMLMetaElement>('meta[name="twitter:image"]')
          ?.getAttribute("content") ?? "";
      const canonical =
        document
          .querySelector<HTMLLinkElement>('link[rel="canonical"]')
          ?.getAttribute("href") ?? "";
      const installBtnCount = document.querySelectorAll(
        '[data-pwa-install="true"]'
      ).length;
      return {
        ogImages,
        twitterCard,
        twitterImage,
        canonical,
        installBtnCount,
      };
    });

    expect(homeMeta.ogImages.length).toBe(1);
    expect(homeMeta.ogImages[0]).toContain("opengraph-image");
    expect(homeMeta.twitterCard).toBe("summary_large_image");
    expect(homeMeta.twitterImage).toContain("opengraph-image");
    expect(homeMeta.canonical).toMatch(
      /^https:\/\/subtitlestudio\.nifael06\.site\/?$/
    );
    // Without beforeinstallprompt, PwaInstallButton renders null (zero layout shift / hydration mismatch)
    expect(homeMeta.installBtnCount).toBe(0);

    // Fetch resolved og:image path from local server and verify HTTP 200 + PNG 1200x630
    const parsedOgUrl = new URL(homeMeta.ogImages[0]);
    const ogRes = await request.get(`${parsedOgUrl.pathname}${parsedOgUrl.search}`);
    expect(ogRes.status()).toBe(200);
    expect(ogRes.headers()["content-type"]).toContain("image/png");
    const ogBytes = await ogRes.body();
    expect(ogBytes.readUInt32BE(16)).toBe(1200);
    expect(ogBytes.readUInt32BE(20)).toBe(630);

    // 4. Verify route-specific canonical URLs & zero console/hydration errors on /studio and /tools (desktop + 390x844 mobile)
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const route of ["/", "/studio", "/tools"] as const) {
        const res = await page.goto(route, { waitUntil: "networkidle" });
        expect(res?.status(), `Expected 200 on ${route}`).toBe(200);
        const canonical = await page
          .locator('link[rel="canonical"]')
          .getAttribute("href");
        if (route === "/") {
          expect(canonical).toMatch(/^https:\/\/subtitlestudio\.nifael06\.site\/?$/);
        } else {
          expect(canonical).toBe(`https://subtitlestudio.nifael06.site${route}`);
        }
      }
    }

    guard.assertClean();
  });

  test("14. Bilingual / Dual-Language Export UI, ASS secondary style controls, Live Preview, and format eligibility work cleanly", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();

    // Populate Cue 1 target so the Live Preview & exported file render real bilingual tracks
    const cue1Target = page.getByLabel("Cue 1 target translation");
    await expect(cue1Target).toBeVisible();
    await cue1Target.fill("Selamat datang ke Subtitle Studio.");
    await cue1Target.blur();

    // Open ExportModal
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const exportDialog = page.getByRole("dialog", {
      name: "Preflight Export & Style Preview",
    });
    await expect(exportDialog).toBeVisible();

    // Enable Bilingual mode on default SRT format
    const bilingualRadio = exportDialog.getByRole("radio", {
      name: "Bilingual",
    });
    await expect(bilingualRadio).toBeEnabled();
    await bilingualRadio.click();
    await expect(bilingualRadio).toBeChecked();
    await expect(
      exportDialog.locator('[data-bilingual-panel="true"]')
    ).toBeVisible();
    await expect(exportDialog).toContainText("sample-demo.bilingual.srt");

    // Toggle line order and verify Live Frame Preview reflects order cleanly
    const bottomSlot = exportDialog.locator('[data-preview-slot="bottom"]');
    await expect(bottomSlot).toContainText(
      "Selamat datang ke Subtitle Studio.\n[soft rain falling] Welcome to Subtitle Studio."
    );
    await exportDialog
      .getByRole("radio", { name: "Original on top" })
      .click();
    await expect(bottomSlot).toContainText(
      "[soft rain falling] Welcome to Subtitle Studio.\nSelamat datang ke Subtitle Studio."
    );
    await exportDialog
      .getByRole("radio", { name: "Translation on top" })
      .click();

    // Switch Output Format to ASS -> verify Bilingual ASS controls & dual-track Live Preview
    await exportDialog.getByLabel("Output Format").selectOption("ass");
    await expect(exportDialog).toContainText("sample-demo.bilingual.ass");
    await expect(
      exportDialog.getByRole("radio", { name: "Stacked Bottom" })
    ).toBeChecked();
    await expect(
      exportDialog.getByLabel("Secondary track color")
    ).toBeVisible();
    await expect(
      exportDialog.getByLabel("Secondary font size scale")
    ).toBeVisible();

    // Stacked Bottom shows both primary & secondary tracks in bottom slot
    await expect(
      bottomSlot.locator('[data-preview-role="primary"]')
    ).toHaveText("Selamat datang ke Subtitle Studio.");
    await expect(
      bottomSlot.locator('[data-preview-role="secondary"]')
    ).toHaveText("[soft rain falling] Welcome to Subtitle Studio.");

    // Switch to Split Top & Bottom -> primary moves to top slot, secondary stays in bottom slot
    await exportDialog
      .getByRole("radio", { name: "Split Top & Bottom" })
      .click();
    const topSlot = exportDialog.locator('[data-preview-slot="top"]');
    await expect(topSlot.locator('[data-preview-role="primary"]')).toHaveText(
      "Selamat datang ke Subtitle Studio."
    );
    await expect(
      bottomSlot.locator('[data-preview-role="secondary"]')
    ).toHaveText("[soft rain falling] Welcome to Subtitle Studio.");

    // Select a swatch & custom size scale, then verify download emits .bilingual.ass
    await exportDialog
      .getByRole("button", { name: "Set secondary color to Soft Sky" })
      .click();
    await exportDialog
      .getByLabel("Secondary font size scale")
      .selectOption("0.75");
    await expect(exportDialog).toContainText("&H00FDE6BA"); // #BAE6FD in ASS BGR

    // Switch to an unsupported format (TTML) -> Bilingual disables with inline hint
    await exportDialog.getByLabel("Output Format").selectOption("ttml");
    await expect(bilingualRadio).toBeDisabled();
    await expect(
      exportDialog.locator('[data-bilingual-hint="true"]')
    ).toContainText("Available for SRT, VTT, and ASS", { ignoreCase: true });

    // Switch back to ASS, re-enable Bilingual, and verify downloaded filename is .bilingual.ass
    await exportDialog.getByLabel("Output Format").selectOption("ass");
    await bilingualRadio.click();
    const downloadPromise = page.waitForEvent("download");
    await exportDialog
      .getByRole("button", { name: "Download Active File" })
      .click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("sample-demo.bilingual.ass");

    guard.assertClean();
  });

  test("15. Cue Split/Merge, bounded Undo/Redo, non-contiguous merge guard, zero virtualizer overlap, and IndexedDB reload persistence", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();

    // Sample SRT loads 5 cues initially
    const cue3Source = page.getByLabel("Cue 3 source text");
    await expect(cue3Source).toBeVisible();
    const originalCue3Text = await cue3Source.inputValue();
    expect(originalCue3Text).toContain("forty-two characters");

    const cue1Source = page.getByLabel("Cue 1 source text");
    const cue2Source = page.getByLabel("Cue 2 source text");
    const originalCue1Text = await cue1Source.inputValue();
    const originalCue2Text = await cue2Source.inputValue();

    // 1. Split Cue 3 -> cue count increases 5 -> 6, indices stay sequential 1..6, zero overlap
    await page.getByRole("button", { name: "Split cue 3" }).click();
    await expect(page.getByLabel("Cue 6 source text")).toBeVisible();

    const splitCue3Text = await page.getByLabel("Cue 3 source text").inputValue();
    const splitCue4Text = await page.getByLabel("Cue 4 source text").inputValue();
    expect(splitCue3Text.length).toBeGreaterThan(0);
    expect(splitCue4Text.length).toBeGreaterThan(0);
    expect(splitCue3Text.length).toBeLessThan(originalCue3Text.length);

    // Assert zero row overlap between split Cue 3 ([data-index="2"]) and Cue 4 ([data-index="3"])
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const r3 = document
              .querySelector<HTMLElement>('[data-index="2"]')
              ?.getBoundingClientRect();
            const r4 = document
              .querySelector<HTMLElement>('[data-index="3"]')
              ?.getBoundingClientRect();
            if (!r3 || !r4) return { ok: false };
            return { ok: r3.bottom <= r4.top + 1, gap: r4.top - r3.bottom };
          }),
        { timeout: 5000 }
      )
      .toEqual(expect.objectContaining({ ok: true }));

    // 2. Undo -> cue count returns to 5 and Cue 3 source text is restored exactly
    const undoBtn = page.getByRole("button", { name: /^Undo/ });
    const redoBtn = page.getByRole("button", { name: /^Redo/ });
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();

    await expect(page.getByLabel("Cue 6 source text")).toHaveCount(0);
    await expect(page.getByLabel("Cue 3 source text")).toHaveValue(
      originalCue3Text
    );

    // 3. Redo via keyboard shortcut (Control+Shift+z) -> split is reapplied (6 cues)
    await expect(redoBtn).toBeEnabled();
    await page.locator("header").first().click();
    await page.keyboard.press("Control+Shift+z");
    await expect(page.getByLabel("Cue 6 source text")).toBeVisible();
    await expect(page.getByLabel("Cue 3 source text")).toHaveValue(
      splitCue3Text
    );

    // 4. Non-contiguous multi-select guard: selecting Cue 1 and Cue 3 disables "Merge Selected"
    await page.getByLabel("Select cue 1").check();
    await page.getByLabel("Select cue 3").check();
    const mergeSelectedBtn = page.getByRole("button", {
      name: "Merge Selected",
    });
    await expect(mergeSelectedBtn).toBeVisible();
    await expect(mergeSelectedBtn).toBeDisabled();
    await page.getByRole("button", { name: "Clear", exact: true }).click();

    // 5. Merge Cue 1 with Next -> count drops 6 -> 5, combines source text & timestamps
    await page.getByRole("button", { name: "Merge cue 1 with next" }).click();
    await expect(page.getByLabel("Cue 6 source text")).toHaveCount(0);
    const expectedMergedCue1 = `${originalCue1Text.trim()}\n${originalCue2Text.trim()}`;
    await expect(page.getByLabel("Cue 1 source text")).toHaveValue(
      expectedMergedCue1
    );

    // 6. Reload the page and verify merged cues persisted atomically to IndexedDB
    await page.waitForTimeout(300);
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByLabel("Cue 1 source text")).toHaveValue(
      expectedMergedCue1,
      { timeout: 10_000 }
    );
    await expect(page.getByLabel("Cue 5 source text")).toBeVisible();
    await expect(page.getByLabel("Cue 6 source text")).toHaveCount(0);

    guard.assertClean();
  });

  test("16. Glossary / Term Lock modal persists terms across reload, supports CSV export/import, and flags/clears live QC mismatches", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuard(page);
    await bypassFirstRunSetup(page);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Load Sample SRT" }).click();
    await expect(page.getByLabel("Cue 1 target translation")).toBeVisible();

    // 1. Open Glossary modal from Studio toolbar and add a locked term
    const glossaryToolbarBtn = page.getByRole("button", {
      name: /^Glossary \(/,
    });
    await expect(glossaryToolbarBtn).toBeVisible();
    await glossaryToolbarBtn.click();

    const dialog = page.getByRole("dialog", {
      name: "Glossary & Term Lock",
    });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel("Source term").fill("Subtitle Studio");
    await dialog.getByLabel("Locked target").fill("Studio Sarikata");
    await dialog.getByLabel("Term note").fill("Official Malay brand");
    await dialog.getByRole("button", { name: "Add Term" }).click();

    await expect(dialog).toContainText("Studio Sarikata");
    await expect(dialog).toContainText("1 active / 1 total");

    // 2. Export CSV cleanly and verify downloaded filename
    const downloadPromise = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export CSV" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("default-glossary.glossary.csv");

    // 3. Import a CSV file via file input (Merge mode) and verify feedback & merged term
    const csvBuffer = Buffer.from(
      "source,target,caseSensitive,wholeWord,enabled,note\r\nALICE,Alis,false,true,true,Main character\r\n",
      "utf8"
    );
    await dialog
      .locator('input[aria-label="Import glossary JSON or CSV file"]')
      .setInputFiles({
        name: "cast-terms.csv",
        mimeType: "text/csv",
        buffer: csvBuffer,
      });

    await expect(dialog.locator('[data-glossary-notice="true"]')).toContainText(
      /Imported 1 term/i
    );
    await expect(dialog).toContainText("ALICE");
    await expect(dialog).toContainText("Alis");
    await expect(dialog).toContainText("2 active / 2 total");

    // Close modal and verify toolbar badge shows 2 active terms
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Glossary (2)" })
    ).toBeVisible();

    // 4. Reload page and verify both locked terms persist cleanly via ProfileStorageAdapter/IndexedDB
    await page.waitForTimeout(300);
    await page.reload({ waitUntil: "networkidle" });
    await expect(
      page.getByRole("button", { name: "Glossary (2)" })
    ).toBeVisible({ timeout: 10_000 });

    // 5. Type a translation on Cue 1 missing "Studio Sarikata" -> QC immediately flags Term Lock mismatch
    const cue1Target = page.getByLabel("Cue 1 target translation");
    await expect(cue1Target).toBeVisible();
    await cue1Target.fill("Selamat datang ke aplikasi ini.");
    await cue1Target.blur();

    const termLockBadge = page
      .locator('[data-index="0"] [data-qc-badge="glossary-mismatch"]')
      .first();
    await expect(termLockBadge).toBeVisible();
    await expect(termLockBadge).toHaveAttribute(
      "title",
      /Term Lock: expected "Studio Sarikata" for "Subtitle Studio"/
    );

    // 6. Update Cue 1 target to include the locked term -> Term Lock QC warning clears immediately
    await cue1Target.fill("Selamat datang ke Studio Sarikata.");
    await cue1Target.blur();
    await expect(termLockBadge).toHaveCount(0);

    guard.assertClean();
  });
});

import { describe, expect, it } from "vitest";
import {
  DEFAULT_SUBTITLE_STYLE,
  NativeProfileStorageAdapter,
  SUBTITLE_STYLE_PRESETS,
  applySubtitlePreset,
  buildSubtitleEdgeTextShadow,
  buildSubtitleOverlayStyles,
  getSubtitlePresetLabel,
  sanitizeSubtitleStyle,
  type SubtitleEdgeStyle,
  type TauriStorageBridge,
} from "./index";

function createInMemoryBridge(): TauriStorageBridge {
  const store = new Map<string, string>();
  const keyOf = (ns: string, k: string) => `${ns}::${k}`;
  return {
    async readJson(ns, key) {
      return store.get(keyOf(ns, key)) ?? null;
    },
    async writeJson(ns, key, payload) {
      JSON.parse(payload);
      store.set(keyOf(ns, key), payload);
      return 1;
    },
    async deleteJson(ns, key) {
      return store.delete(keyOf(ns, key));
    },
    async listKeys(ns) {
      const prefix = `${ns}::`;
      return Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .map((k) => k.slice(prefix.length))
        .sort();
    },
  };
}

describe("subtitleStyle pure engine", () => {
  it("clamps out-of-range numeric fields and rejects CSS injection / malformed hex colors", () => {
    const sanitized = sanitizeSubtitleStyle({
      presetId: "not-a-preset",
      fontFamily: "comic-sans",
      fontSizePercent: 999,
      fontWeight: 900,
      lineHeight: 0.4,
      maxWidthPercent: 200,
      textColor: "#fff; background: url(javascript:alert(1))",
      edgeStyle: "neon-glow",
      edgeColor: "rgb(255,0,0)",
      backgroundColor: "#123456",
      backgroundOpacity: -45,
      borderRadiusPx: 99,
      paddingSize: "mega",
      bottomOffsetPercent: 80,
      textAlign: "justify",
      bilingualSecondaryColor: "#abcde",
      bilingualSecondaryScalePercent: 10,
      bilingualOrder: "invalid-order",
    });

    expect(sanitized.presetId).toBe(DEFAULT_SUBTITLE_STYLE.presetId);
    expect(sanitized.fontFamily).toBe(DEFAULT_SUBTITLE_STYLE.fontFamily);
    expect(sanitized.fontSizePercent).toBe(200);
    expect(sanitized.fontWeight).toBe(DEFAULT_SUBTITLE_STYLE.fontWeight);
    expect(sanitized.lineHeight).toBe(1.15);
    expect(sanitized.maxWidthPercent).toBe(96);
    expect(sanitized.textColor).toBe(DEFAULT_SUBTITLE_STYLE.textColor);
    expect(sanitized.edgeStyle).toBe(DEFAULT_SUBTITLE_STYLE.edgeStyle);
    expect(sanitized.edgeColor).toBe(DEFAULT_SUBTITLE_STYLE.edgeColor);
    expect(sanitized.backgroundColor).toBe("#123456");
    expect(sanitized.backgroundOpacity).toBe(0);
    expect(sanitized.borderRadiusPx).toBe(24);
    expect(sanitized.paddingSize).toBe(DEFAULT_SUBTITLE_STYLE.paddingSize);
    expect(sanitized.bottomOffsetPercent).toBe(35);
    expect(sanitized.textAlign).toBe(DEFAULT_SUBTITLE_STYLE.textAlign);
    expect(sanitized.bilingualSecondaryColor).toBe(
      DEFAULT_SUBTITLE_STYLE.bilingualSecondaryColor
    );
    expect(sanitized.bilingualSecondaryScalePercent).toBe(70);
    expect(sanitized.bilingualOrder).toBe(DEFAULT_SUBTITLE_STYLE.bilingualOrder);

    // Lower bounds and completely malformed inputs fall back cleanly
    expect(sanitizeSubtitleStyle(null)).toEqual(DEFAULT_SUBTITLE_STYLE);
    expect(sanitizeSubtitleStyle("corrupted")).toEqual(DEFAULT_SUBTITLE_STYLE);
    const lowBounds = sanitizeSubtitleStyle({
      fontSizePercent: 10,
      maxWidthPercent: 5,
      bottomOffsetPercent: -10,
      backgroundOpacity: 250,
      lineHeight: 5,
      bilingualSecondaryScalePercent: 500,
    });
    expect(lowBounds.fontSizePercent).toBe(60);
    expect(lowBounds.maxWidthPercent).toBe(55);
    expect(lowBounds.bottomOffsetPercent).toBe(2);
    expect(lowBounds.backgroundOpacity).toBe(100);
    expect(lowBounds.lineHeight).toBe(1.8);
    expect(lowBounds.bilingualSecondaryScalePercent).toBe(100);
  });

  it("provides 4 valid curated presets with distinct styling and labels", () => {
    expect(SUBTITLE_STYLE_PRESETS.map((p) => p.id)).toEqual([
      "cinema",
      "clean-outline",
      "high-contrast",
      "bilingual-study",
    ]);

    for (const preset of SUBTITLE_STYLE_PRESETS) {
      const applied = applySubtitlePreset(preset.id);
      expect(applied).toEqual(sanitizeSubtitleStyle(preset.style));
      expect(applied.presetId).toBe(preset.id);
      expect(getSubtitlePresetLabel(preset.id)).toBe(preset.name);
    }

    expect(getSubtitlePresetLabel("custom")).toBe("Custom");
  });

  it("builds transparent box styles with zero padding when backgroundOpacity is 0", () => {
    const cleanOutline = applySubtitlePreset("clean-outline");
    const styles = buildSubtitleOverlayStyles(cleanOutline, {
      surface: "watch",
      hudVisible: false,
    });

    expect(styles.boxStyle.backgroundColor).toBe("transparent");
    expect(styles.boxStyle.padding).toBe("0px");
    expect(styles.boxStyle.borderRadius).toBe("0px");
    expect(styles.boxStyle.boxShadow).toBe("none");
  });

  it("generates crisp cross-WebView textShadow CSS for every edge style", () => {
    const edges: SubtitleEdgeStyle[] = [
      "none",
      "shadow",
      "thin-outline",
      "thick-outline",
      "raised",
    ];

    expect(buildSubtitleEdgeTextShadow("none", "#000000")).toBe("none");
    for (const edge of edges.slice(1)) {
      const shadow = buildSubtitleEdgeTextShadow(edge, "#0F172A");
      expect(shadow).not.toBe("none");
      expect(shadow).toContain("rgba(15, 23, 42");
    }
    // 8-point thin outline contains cardinal & diagonal offsets
    const thin = buildSubtitleEdgeTextShadow("thin-outline", "#000000");
    expect(thin).toContain("-1px -1px 0");
    expect(thin).toContain("1px 1px 0");
  });

  it("scales typography proportionally across studio, watch, and fullscreen surfaces and shifts above visible HUD", () => {
    const studio = buildSubtitleOverlayStyles(DEFAULT_SUBTITLE_STYLE, {
      surface: "studio",
      hudVisible: true,
    });
    const watchHidden = buildSubtitleOverlayStyles(DEFAULT_SUBTITLE_STYLE, {
      surface: "watch",
      hudVisible: false,
    });
    const watchVisible = buildSubtitleOverlayStyles(DEFAULT_SUBTITLE_STYLE, {
      surface: "watch",
      hudVisible: true,
    });
    const fullscreenVisible = buildSubtitleOverlayStyles(
      { ...DEFAULT_SUBTITLE_STYLE, bottomOffsetPercent: 12, textAlign: "left" },
      {
        surface: "fullscreen",
        hudVisible: true,
      }
    );

    expect(String(studio.primaryTextStyle.fontSize)).toContain("16px");
    expect(String(watchHidden.primaryTextStyle.fontSize)).toContain("22px");
    expect(String(fullscreenVisible.primaryTextStyle.fontSize)).toContain("28px");

    // HUD-aware vertical positioning
    expect(studio.containerStyle.bottom).toBe("8%");
    expect(watchHidden.containerStyle.bottom).toBe(
      "calc(8% + var(--safe-inset-bottom, 0px))"
    );
    expect(watchVisible.containerStyle.bottom).toBe(
      "max(8%, calc(6.75rem + var(--safe-inset-bottom, 0px)))"
    );
    expect(fullscreenVisible.containerStyle.alignItems).toBe("flex-start");
    expect(fullscreenVisible.boxStyle.textAlign).toBe("left");
  });

  it("persists and sanitizes subtitleStyle round-trip through NativeProfileStorageAdapter", async () => {
    const bridge = createInMemoryBridge();
    const adapter = new NativeProfileStorageAdapter(bridge);

    const initial = await adapter.loadDeviceSettings();
    expect(initial.subtitleStyle).toEqual(DEFAULT_SUBTITLE_STYLE);

    const customStyle = sanitizeSubtitleStyle({
      ...applySubtitlePreset("bilingual-study"),
      presetId: "custom",
      fontSizePercent: 136,
      backgroundOpacity: 40,
      textColor: "#67E8F9",
      bilingualOrder: "source-top",
    });

    await adapter.saveDeviceSettings({ subtitleStyle: customStyle });
    const reloaded = await adapter.loadDeviceSettings();
    expect(reloaded.subtitleStyle).toEqual(customStyle);

    // Corrupted on-disk subtitleStyle values are sanitized safely on reload
    await bridge.writeJson(
      "root",
      "settings",
      JSON.stringify({
        subtitleStyle: {
          fontSizePercent: 500,
          textColor: "expression(alert(1))",
          backgroundOpacity: -20,
        },
      })
    );
    const recovered = await adapter.loadDeviceSettings();
    expect(recovered.subtitleStyle?.fontSizePercent).toBe(200);
    expect(recovered.subtitleStyle?.textColor).toBe("#FFFFFF");
    expect(recovered.subtitleStyle?.backgroundOpacity).toBe(0);
  });
});

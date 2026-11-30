import { describe, expect, it } from "vitest";
import { LOADED_FONTS, resolveFont } from "./typography";

describe("resolveFont", () => {
  it("sets everything in IBM Plex Mono", () => {
    expect(resolveFont({})).toEqual({
      fontFamily: "IBMPlexMono_400Regular", fontWeight: "normal", fontStyle: "normal", fontVariant: ["tabular-nums"],
    });
    expect(resolveFont({ fontSize: 26 })?.fontFamily).toBe("IBMPlexMono_500Medium");
    expect(resolveFont({ fontWeight: "800" })?.fontFamily).toBe("IBMPlexMono_600SemiBold");
    expect(resolveFont({ fontWeight: "bold" })?.fontFamily).toBe("IBMPlexMono_600SemiBold");
    expect(resolveFont({ fontStyle: "italic" })?.fontFamily).toBe("IBMPlexMono_400Regular_Italic");
    expect(resolveFont({ fontStyle: "italic", fontWeight: "700" })?.fontFamily).toBe("IBMPlexMono_600SemiBold_Italic");
  });

  it("keeps specific files and leaves other families alone", () => {
    expect(resolveFont({ fontFamily: "IBMPlexMono_600SemiBold", fontSize: 30 })?.fontFamily).toBe("IBMPlexMono_600SemiBold");
    expect(resolveFont({ fontFamily: "Ionicons" })).toBeNull();
    expect(resolveFont({ fontFamily: "Sora" })).toBeNull();
    expect(resolveFont({ fontFamily: "Sora_600SemiBold" })).toBeNull();
  });

  it("only ever picks fonts that are loaded", () => {
    const loaded = new Set<string>(LOADED_FONTS);
    for (const fontSize of [12, 15, 20, 40]) {
      for (const fontWeight of ["300", "400", "500", "600", "700", "800", "900", "bold", undefined]) {
        for (const fontStyle of ["normal", "italic"]) {
          expect(loaded.has(resolveFont({ fontSize, fontWeight, fontStyle })!.fontFamily)).toBe(true);
        }
      }
    }
  });
});

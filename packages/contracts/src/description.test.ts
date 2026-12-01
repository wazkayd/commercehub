import { describe, expect, it } from "vitest";
import { parseDescription, shortSummary } from "./description";

describe("parseDescription", () => {
  it("separates the summary, further paragraphs and feature lines", () => {
    const parsed = parseDescription("Great headphones.\n\nMore detail\nover two lines.\n\n- Noise cancelling\n- 40 hours\n");

    expect(parsed).toEqual({
      summary: "Great headphones.",
      paragraphs: ["More detail over two lines."],
      features: ["Noise cancelling", "40 hours"],
    });
  });

  it("copes with empty text and with features only", () => {
    expect(parseDescription("")).toEqual({ summary: "", paragraphs: [], features: [] });
    expect(parseDescription("- One\r\n- Two")).toEqual({ summary: "", paragraphs: [], features: ["One", "Two"] });
  });

  it("does not treat a hyphenated word or a negative number as a feature", () => {
    expect(parseDescription("A well-made, -5 degree rated bag.").features).toEqual([]);
  });
});

describe("shortSummary", () => {
  it("returns a short summary unchanged", () => {
    expect(shortSummary("Slim leather wallet.\n\nMore.")).toBe("Slim leather wallet.");
  });

  it("cuts a long summary at a word boundary", () => {
    const short = shortSummary("An adjustable desk lamp with three colour temperatures and a weighted base that stays put on any desk.", 50);

    expect(short.length).toBeLessThanOrEqual(51);
    expect(short.endsWith("…")).toBe(true);
    expect(short).not.toMatch(/\s…$/);
  });
});

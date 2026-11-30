import { describe, expect, it } from "vitest";
import { parseMeetLink } from "./meetLink";

describe("parseMeetLink", () => {
  it("accepts full links, links without https, with query strings, and bare codes", () => {
    const want = { code: "abc-defg-hij", url: "https://meet.google.com/abc-defg-hij" };
    expect(parseMeetLink("https://meet.google.com/abc-defg-hij")).toEqual(want);
    expect(parseMeetLink("  meet.google.com/ABC-DEFG-HIJ?authuser=1 ")).toEqual(want);
    expect(parseMeetLink("Join: https://meet.google.com/abc-defg-hij#x")).toEqual(want);
    expect(parseMeetLink("abc-defg-hij")).toEqual(want);
  });

  it("rejects anything that isn't a Meet link", () => {
    expect(parseMeetLink("")).toBeNull();
    expect(parseMeetLink("https://zoom.us/j/123")).toBeNull();
    expect(parseMeetLink("https://evil.example/meet.google.com/abc-defg-hij")).toBeNull();
    expect(parseMeetLink("meet.google.com/abc-defg-hijk")).toBeNull();
    expect(parseMeetLink("hello abc-defg-hij")).toBeNull();
  });
});

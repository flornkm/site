import { fileLink, linkRuns, parseLinks } from "@/features/gifts/print/links";
import { describe, expect, test } from "bun:test";

describe("parseLinks", () => {
  test("leaves plain text alone", () => {
    expect(parseLinks("A gift card, code: AB-12")).toEqual({
      text: "A gift card, code: AB-12",
      links: [],
    });
  });

  test("prints the words of a named link", () => {
    const { text, links } = parseLinks("Here: [Open your gift](https://example.com/a?b=1).");
    expect(text).toBe("Here: Open your gift.");
    expect(links).toMatchObject([{ href: "https://example.com/a?b=1", label: "Open your gift" }]);
  });

  test("keeps the sentence's punctuation out of a bare address", () => {
    const { text, links } = parseLinks("See https://example.com/x.");
    expect(text).toBe("See https://example.com/x.");
    expect(links[0].href).toBe("https://example.com/x");
  });

  test("only links web addresses", () => {
    expect(parseLinks("[no](javascript:alert(1)) example.com").links).toEqual([]);
  });
});

describe("linkRuns", () => {
  const slices = (lines: string[], source: string) =>
    parseLinks(source).links.map((link) =>
      linkRuns(lines, link).map(({ line, from, to }) => lines[line].slice(from, to)),
    );

  test("finds a link that wraps between words", () => {
    expect(
      slices(["Here: Open your", "gift. Enjoy"], "Here: [Open your gift](https://a.co). Enjoy"),
    ).toEqual([["Open your", "gift"]]);
  });

  test("finds an address broken in the middle, and the link after it", () => {
    expect(
      slices(
        ["https://exam", "ple.com and", "more"],
        "https://example.com and [more](https://b.co)",
      ),
    ).toEqual([["https://exam", "ple.com"], ["more"]]);
  });

  test("links every line of the text that opens a file", () => {
    const { links } = fileLink("Open your voucher here");
    expect(linkRuns(["Open your", "voucher here"], links[0])).toEqual([
      { line: 0, from: 0, to: 9 },
      { line: 1, from: 0, to: 12 },
    ]);
  });
});

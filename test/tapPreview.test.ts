import { describe, expect, it } from "vitest";
import { TapPreview } from "../src/navigator/tapPreview";

describe("TapPreview", () => {
	it("previews on the first tap and opens on the second tap of the same target", () => {
		const tap = new TapPreview<string>();
		expect(tap.tap("a")).toBe("preview");
		expect(tap.current).toBe("a");
		expect(tap.tap("a")).toBe("open");
		expect(tap.current).toBeNull();
	});

	it("moves the preview to another target instead of opening", () => {
		const tap = new TapPreview<string>();
		tap.tap("a");
		expect(tap.tap("b")).toBe("preview");
		expect(tap.current).toBe("b");
		expect(tap.tap("b")).toBe("open");
	});

	it("starts over after a reset", () => {
		const tap = new TapPreview<string>();
		tap.tap("a");
		expect(tap.reset()).toBe(true);
		expect(tap.reset()).toBe(false);
		expect(tap.tap("a")).toBe("preview");
	});

	it("previews again after opening", () => {
		const tap = new TapPreview<string>();
		tap.tap("a");
		tap.tap("a");
		expect(tap.tap("a")).toBe("preview");
	});
});

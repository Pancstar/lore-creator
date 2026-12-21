import { describe, expect, it } from "vitest";
import { shortenToWidth, textWidth } from "../src/textWidth";

describe("textWidth", () => {
	it("counts Latin letters as one and wide letters as two", () => {
		expect(textWidth("Mira")).toBe(4);
		expect(textWidth("Şükrü")).toBe(5);
		expect(textWidth("灯台守")).toBe(6);
		expect(textWidth("등대")).toBe(4);
		expect(textWidth("ｍｉｒａ")).toBe(8);
	});

	it("counts an emoji as two however many code points it is made of", () => {
		expect(textWidth("🌊")).toBe(2);
		expect(textWidth("👩‍🚀")).toBe(2);
		expect(textWidth("❤️")).toBe(2);
		expect(textWidth("e\u0301")).toBe(1);
	});
});

describe("shortenToWidth", () => {
	it("leaves text that fits", () => {
		expect(shortenToWidth("Mira", 4)).toBe("Mira");
	});

	it("cuts by width, the ellipsis counted, and never through a letter", () => {
		expect(shortenToWidth("Lighthouse keeper", 8)).toBe("Lightho…");
		expect(shortenToWidth("灯台守の娘です", 8)).toBe("灯台守…");
		expect(shortenToWidth("👩‍🚀👩‍🚀👩‍🚀", 4)).toBe("👩‍🚀…");
	});
});

describe("letters that are more than one code point", () => {
	it("keeps a flag and a skin tone with their emoji", () => {
		expect(textWidth("🇹🇷🇯🇵")).toBe(4);
		expect(textWidth("👍🏽")).toBe(2);
		expect(shortenToWidth("🇹🇷🇯🇵🇰🇷", 4)).toBe("🇹🇷…");
	});
});

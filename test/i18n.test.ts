import { describe, expect, it } from "vitest";
import { en, tr } from "../src/i18n";
import { ISSUE_KINDS } from "../src/audit";

describe("i18n tables", () => {
	it("hold the same keys in English and Turkish", () => {
		const enKeys = Object.keys(en).sort();
		const trKeys = Object.keys(tr).sort();
		expect(trKeys).toEqual(enKeys);
	});

	it("name every issue kind, long and short, in both languages", () => {
		for (const kind of ISSUE_KINDS) {
			for (const table of [en, tr]) {
				expect(table[`audit.${kind}`], `audit.${kind}`).toBeTruthy();
				expect(table[`audit.chip.${kind}`], `audit.chip.${kind}`).toBeTruthy();
			}
		}
	});
});

describe("I18n.t", () => {
	it("fills every placeholder literally, keeps unknown ones", async () => {
		const { I18n } = await import("../src/i18n");
		const i18n = new I18n() as unknown as { table: Record<string, string>; t: (k: string, ...a: string[]) => string };
		i18n.table = { x: "{0} and {0}, then {1} and {2}" };
		expect(i18n.t("x", "a$&b", "$1")).toBe("a$&b and a$&b, then $1 and {2}");
	});
});

describe("I18n.t (review)", () => {
	it("does not fill placeholders that came in through an argument", async () => {
		const { I18n } = await import("../src/i18n");
		const i18n = new I18n() as unknown as { table: Record<string, string>; t: (k: string, ...a: string[]) => string };
		i18n.table = { x: "{0} and {0}, then {1} and {2}" };
		expect(i18n.t("x", "{1}", "B")).toBe("{1} and {1}, then B and {2}");
	});
});

describe("applyLang", () => {
	const fakeElement = () => {
		const attrs: Record<string, string> = {};
		return { attrs, setAttribute: (name: string, value: string) => (attrs[name] = value) };
	};

	it("marks an element with the language in effect, auto already resolved", async () => {
		const { I18n, applyLang } = await import("../src/i18n");
		const i18n = new I18n();

		i18n.setLanguage("en", "tr");
		const english = fakeElement();
		applyLang(english as unknown as HTMLElement);
		expect(english.attrs.lang).toBe("en");

		i18n.setLanguage("auto", "tr-TR");
		const turkish = fakeElement();
		applyLang(turkish as unknown as HTMLElement);
		expect(turkish.attrs.lang).toBe("tr");

		i18n.setLanguage("auto", "de");
		const fallback = fakeElement();
		applyLang(fallback as unknown as HTMLElement);
		expect(fallback.attrs.lang).toBe("en");
	});
});

describe("applyContentLang (review)", () => {
	it("gives the author's words Obsidian's language, not the plugin's", async () => {
		const { I18n, applyContentLang } = await import("../src/i18n");
		new I18n().setLanguage("en", "tr");
		const attrs: Record<string, string> = {};
		const heading = {
			ownerDocument: { documentElement: { lang: "tr" } },
			setAttribute: (name: string, value: string) => (attrs[name] = value),
		};
		applyContentLang(heading as unknown as HTMLElement);
		expect(attrs.lang).toBe("tr");
	});
});

describe("I18n.t plurals", () => {
	const make = async () => {
		const { I18n } = await import("../src/i18n");
		return new I18n() as unknown as { table: Record<string, string>; t: (k: string, ...a: string[]) => string };
	};

	it("picks the singular for exactly one and the plural otherwise", async () => {
		const i18n = await make();
		i18n.table = { x: "{0} {0:note carries|notes carry} a label" };
		expect(i18n.t("x", "1")).toBe("1 note carries a label");
		expect(i18n.t("x", "0")).toBe("0 notes carry a label");
		expect(i18n.t("x", "12")).toBe("12 notes carry a label");
	});

	it("reads the count from the named argument and leaves a missing one as written", async () => {
		const i18n = await make();
		i18n.table = { x: "{0} gets {1} {1:page|pages}", y: "{3:a|b}" };
		expect(i18n.t("x", "Mira", "1")).toBe("Mira gets 1 page");
		expect(i18n.t("y")).toBe("{3:a|b}");
	});

	it("only English uses plural forms; every Turkish text reads the same for any count", async () => {
		const { en, tr } = await import("../src/i18n");
		const plural = /\{\d+:[^{}|]*\|[^{}]*\}/;
		expect(Object.values(tr).some((text) => plural.test(text))).toBe(false);
		expect(Object.values(en).some((text) => plural.test(text))).toBe(true);
		// No English count is left saying "1 notes".
		const counted = /\{(\d+)\} (?:[a-z]+ )?(?:notes|pages|files|versions)\b/;
		expect(Object.entries(en).filter(([, text]) => counted.test(text)).map(([key]) => key)).toEqual([]);
	});
});

import { describe, expect, it } from "vitest";
import { whenText } from "../src/when";

const format = (value: number) => `Year ${value}`;

describe("whenText", () => {
	it("is empty without a time", () => {
		expect(whenText({ time: null, timeEnd: 8, label: "Dawn", uncertain: true }, format)).toBe("");
	});

	it("prefers the written label for the start", () => {
		expect(whenText({ time: 5, timeEnd: null, label: "Dawn", uncertain: false }, format)).toBe("Dawn");
		expect(whenText({ time: 5, timeEnd: null, label: "", uncertain: false }, format)).toBe("Year 5");
	});

	it("adds the end of a period and marks an approximate moment", () => {
		expect(whenText({ time: 5, timeEnd: 8, label: "", uncertain: false }, format)).toBe("Year 5 – Year 8");
		expect(whenText({ time: 5, timeEnd: 8, label: "Dawn", uncertain: true }, format)).toBe("~ Dawn – Year 8");
	});
});

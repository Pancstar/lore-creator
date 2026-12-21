import { describe, expect, it } from "vitest";
import { TimelineModel } from "../src/timeline/model";
import { makeApp } from "./fakeApp";

function model(notes: Record<string, Record<string, unknown>>) {
	TimelineModel.invalidate();
	return new TimelineModel(makeApp(notes).app);
}

describe("TimelineModel.placeNames", () => {
	const notes = {
		"Keepers.md": { type: "timeline", "timeline-id": "example", flows: ["keeper: Mira", "village: Village"] },
		"Storm.md": { type: "event", timeline: "example", flow: "village" },
	};

	it("names the timeline and the flow as their notes call them", () => {
		expect(model(notes).placeNames("example", "village", "Storm.md")).toEqual({ timeline: "Keepers", flow: "Village" });
	});

	it("accepts a link to the timeline note", () => {
		expect(model(notes).placeNames("[[Keepers]]", "keeper", "Storm.md")).toEqual({ timeline: "Keepers", flow: "Mira" });
	});

	it("keeps the written text when there is no such timeline or flow", () => {
		expect(model(notes).placeNames("lost", "nowhere", "Storm.md")).toEqual({ timeline: "lost", flow: "nowhere" });
		expect(model(notes).placeNames("example", "sea", "Storm.md")).toEqual({ timeline: "Keepers", flow: "sea" });
	});

	it("leaves an empty flow empty", () => {
		expect(model(notes).placeNames("example", "", "Storm.md")).toEqual({ timeline: "Keepers", flow: "" });
	});
});

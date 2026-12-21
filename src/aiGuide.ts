/**
 * The AI guide: a note that tells an AI agent opening this vault how Lore
 * Creator keeps its notes, written from the vault's own settings, types,
 * time system and timelines. Built here without Obsidian so it can be tested;
 * `aiGuideWriter.ts` reads the vault and writes the files.
 *
 * The guide is in English whatever the vault's language: agents read English
 * best, and the note is for them, not for the author.
 */
import type { FieldDefinition, TypeDefinition } from "./types";
import type { Time } from "./universe";

export interface AiGuideTimeline {
	id: string;
	name: string;
	path: string;
	kind: "primary" | "parallel";
	flows: { id: string; name: string }[];
	divergesFrom: string;
}

export interface AiGuideInput {
	pluginVersion: string;
	universeName: string;
	universeFile: string;
	registryFile: string;
	templatesFolder: string;
	versionsFolder: string;
	versionSetsFile: string;
	exportFolder: string;
	guideFile: string;
	time: Time;
	types: TypeDefinition[];
	timelines: AiGuideTimeline[];
}

const GUIDE_MARK_KEY = "lore-creator";
const GUIDE_MARK_VALUE = "ai-guide";

/** Whether a note is a guide this plugin wrote, and so one it may rewrite. */
export function isAiGuide(text: string): boolean {
	const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
	return new RegExp(`^${GUIDE_MARK_KEY}:\\s*${GUIDE_MARK_VALUE}\\s*$`, "m").test(frontmatter);
}

export const POINTER_BEGIN = "<!-- lore-creator:begin -->";
export const POINTER_END = "<!-- lore-creator:end -->";

/** The file name the guide gets when the settings leave its path empty. */
export const AI_GUIDE_NAME = "Lore Creator AI guide.md";

/** Where the guide goes: the setting, or next to the type registry. */
export function aiGuidePath(setting: string, registryFile: string): string {
	const set = setting.trim();
	// Without the extension Obsidian would not take the file for a note.
	if (set) return /\.md$/i.test(set) ? set : `${set}.md`;
	const slash = registryFile.lastIndexOf("/");
	return slash === -1 ? AI_GUIDE_NAME : `${registryFile.slice(0, slash)}/${AI_GUIDE_NAME}`;
}

const code = (text: string) => `\`${text.replace(/`/g, "'")}\``;
/**
 * A vault path, as code rather than a wikilink: an agent reads a path best,
 * and the author's graph and backlinks stay free of the plugin's own note.
 */
const linkTo = (path: string) => code(path);
/** A table cell: a bar would end the cell. */
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

const KIND_HELP: Record<FieldDefinition["kind"], string> = {
	text: "text",
	number: "number",
	link: 'one link, `"[[Note]]"`',
	links: 'list of links, `["[[A]]", "[[B]]"]`',
	list: "list of words",
	time: "a `time` number",
	select: "one of the options",
	boolean: "`true` / `false`",
	aliases: "other names, a list",
};

function fieldList(type: TypeDefinition): string {
	if (type.fields.length === 0) return "—";
	return type.fields
		.map((field) => {
			const options = field.kind === "select" && field.options?.length ? ` (${field.options.join(", ")})` : "";
			return `${code(field.name)}: ${KIND_HELP[field.kind] ?? field.kind}${options}`;
		})
		.join("; ");
}

function timeSection(time: Time): string[] {
	const unit = time.timeUnit.trim() || "unit";
	const named = [time.timeName.trim(), time.timeUnit.trim()].filter(Boolean).join(" ");
	const lines = [
		"## Time",
		"",
		`The universe has one time system, stored in the universe note's properties (\`time-name\`, \`time-unit\`, \`time-days\`, \`time-epoch\`, \`time-earth-epoch\`, \`time-earth-ratio\`, \`time-async\`). Here: ${named ? `"${named}"` : "no name or unit set"}, ${time.timeDays} days per ${unit}.`,
		"",
		`- \`time\` is one sortable number: the whole part is the ${unit}; at \`time-precision: date\` the fraction is the day, \`(day - 1) / ${time.timeDays}\`; at \`datetime\` the minutes of that day are added on top. At \`year\` precision (the default when missing) the number is used as written.`,
		"- `time-end` makes a period; it is never before `time`.",
		"- `time-label` is a human label for the start. Leave it out unless the author asks for wording of their own: the plugin shows the formatted time when it is missing.",
		"- `time-uncertain: true` marks an approximate moment (shown with `~`).",
	];
	if (time.async) {
		lines.push(
			"- This time system is marked asynchronous: there is no fixed conversion to Earth time, so a note that needs one carries its Earth year in `earth-time`, written by hand.",
		);
	} else if (time.earthEpoch !== null) {
		lines.push(
			`- Earth time: \`time\` ${time.timeEpoch} is Earth year ${time.earthEpoch}, and one ${unit} lasts ${time.earthRatio} Earth years. The plugin computes it; \`earth-time\` on a note overrides it and is only for when the author asks.`,
		);
	}
	lines.push("- Change the time system only through the plugin's \"Edit time system\" command: it rewrites dates and labels in step.");
	return lines;
}

function timelinesSection(timelines: AiGuideTimeline[]): string[] {
	const lines = ["## Timelines", ""];
	if (timelines.length === 0) {
		lines.push("No timeline notes yet. A timeline note has `type: timeline`, a `timeline-id` and a `flows` list.");
		return lines;
	}
	lines.push(
		"A note sits on a timeline through `timeline` (the timeline's id, or a link to its note) and `flow` (the id of a row). Use the ids below exactly.",
		"",
		"| Timeline | id | kind | flows (id: name) | note |",
		"| --- | --- | --- | --- | --- |",
	);
	for (const timeline of timelines) {
		const flows = timeline.flows.length ? timeline.flows.map((flow) => `${flow.id}: ${flow.name}`).join(", ") : "—";
		const kind = timeline.kind === "parallel" && timeline.divergesFrom ? `parallel, from ${timeline.divergesFrom}` : timeline.kind;
		lines.push(`| ${cell(timeline.name)} | ${code(timeline.id)} | ${cell(kind)} | ${cell(flows)} | ${linkTo(timeline.path)} |`);
	}
	return lines;
}

/** The whole guide note. The same input always gives the same text. */
export function buildAiGuide(input: AiGuideInput): string {
	const types = input.types.filter((type) => type.id !== "system");
	const lines: string[] = [
		"---",
		"type: system",
		`${GUIDE_MARK_KEY}: ${GUIDE_MARK_VALUE}`,
		"---",
		"",
		`> [!warning] Generated by Lore Creator ${input.pluginVersion}. Do not edit: the plugin rewrites this note when the vault's settings, types, time system or timelines change.`,
		"",
		"# Lore Creator: guide for AI agents",
		"",
		`This vault is a fictional universe${input.universeName ? `, **${input.universeName}**,` : ""} kept with the Obsidian plugin Lore Creator. Every story element is a Markdown note; what kind of note it is and how it connects live in its properties (YAML frontmatter). Read this before creating or changing notes, and keep to it, so the plugin's timeline, banners, versions and consistency report keep working.`,
		"",
		"## Where things are",
		"",
		`- Universe note (name and time system): ${linkTo(input.universeFile)}`,
		`- Type registry (note types and their fields): ${linkTo(input.registryFile)}`,
		`- Templates: \`${input.templatesFolder}/\` — blueprints for new notes, not part of the story. Never treat them as lore.`,
		`- Archived versions: \`${input.versionsFolder}/\``,
		`- Version sets: ${linkTo(input.versionSetsFile)}`,
		`- Exports: \`${input.exportFolder}/\` — generated output, not lore.`,
		`- This guide: ${linkTo(input.guideFile)}`,
		"",
		"Notes with `type: system` (the universe note, the registry, the version sets, this guide) belong to the plugin. Do not change them unless the author asks.",
		"",
		"## Note types",
		"",
		"Every lore note has `type:` set to one of these ids. Put a new note in the type's folder and start it from its template when there is one.",
		"",
		"| id | name | icon | folder | template | on timeline | own fields |",
		"| --- | --- | --- | --- | --- | --- | --- |",
	];
	for (const type of types) {
		lines.push(
			`| ${code(type.id)} | ${cell(type.en)} / ${cell(type.tr)} | ${cell(type.icon)} | ${type.folder ? code(type.folder) : "—"} | ${type.template ? code(`${input.templatesFolder}/${type.template}.md`) : "—"} | ${type.timeline ? "yes" : "no"} | ${cell(fieldList(type))} |`,
		);
	}
	lines.push(
		"",
		"## Properties every note may carry",
		"",
		"| property | meaning |",
		"| --- | --- |",
		"| `type` | type id from the table above |",
		"| `status` | `draft`, `partial` (shown as \"Unfinished\") or `done`; missing means draft. Timeline and system notes have none. |",
		"| `icon`, `icon-type` | an emoji (`icon-type: emoji`) or a Lucide icon name (`icon-type: lucide`) |",
		"| `aliases` | other names of the note |",
		"| `related` | links to related notes |",
		"| `timeline`, `flow` | which timeline and which row the note sits on |",
		"| `time`, `time-end`, `time-precision`, `time-label`, `time-uncertain` | when it happens; see Time |",
		"| `earth-time` | the matching Earth year, written by hand; see Time |",
		"| `prev`, `next` | links along the story; lists are allowed for branches |",
		"| `laws`, `breaks-law` | links to law notes this note is bound by / breaks |",
		"| `version`, `version-name`, `version-note` | the note's current version (`v3`), its name and a description |",
		"| `version-of` | only on archived versions: the live note |",
		"| `idea-for` | on a draft: the note it is an idea for |",
		"| `promoted-from`, `promoted-to` | records of a draft turned into a real note |",
		"",
		"Links in properties are quoted wikilinks: `location: \"[[Harbour]]\"`, `related: [\"[[Mira]]\", \"[[Tobin]]\"]`. When two notes share a name, link by path: `\"[[Characters/Mira]]\"`.",
		"",
		...timeSection(input.time),
		"",
		...timelinesSection(input.timelines),
		"",
		"A parallel timeline names where it split from in `diverges-from` and `divergence-point`.",
		"",
		"## Versions",
		"",
		`A note can have versions. The live one is always the note at its own path; earlier or alternative versions are archived in \`${input.versionsFolder}/\` as \`Name — vN.md\` with \`version-of\` pointing at the live note. Version sets (${linkTo(input.versionSetsFile)}) record which version of each note belongs together.`,
		"",
		"- Edit the live note, never an archive, unless the author asks for that version.",
		"- Do not create, rename or move archives by hand. The plugin's version menu does it and keeps the records right.",
		"",
		"## Laws and drafts",
		"",
		"- A law note (`type: law`) states a rule of the universe. `scope: universe` (default) or `scope: local` with `applies-to` links; `timeline-scope` limits it to timelines.",
		"- A draft (`type: draft`) is an idea, not yet lore. `idea-for` says what it is an idea for. Do not count drafts as canon.",
		"",
		"## Rules for agents",
		"",
		"- Keep every existing property and its format; add only what the task needs.",
		"- Use type ids, timeline ids and flow ids exactly as listed here. Never invent a type: ask the author to add it to the registry.",
		"- Link notes with wikilinks, not file paths or URLs.",
		"- Do not write `time-label` unless the author wants their own wording, nor `earth-time` unless the time system is asynchronous or the author asks.",
		"- Do not edit templates, archives, exports or system notes unless asked.",
		"- Renaming or moving a note: do it in Obsidian (or update every link to it), so links and version records follow.",
		"- When unsure what a field means, read the type registry and the templates before guessing.",
		"",
	);
	return lines.join("\n");
}

/** The block the root AGENTS.md / CLAUDE.md carries, pointing at the guide. */
export function pointerBlock(guideFile: string): string {
	return [
		POINTER_BEGIN,
		"## Lore Creator",
		"",
		`This Obsidian vault is managed with the Lore Creator plugin. Before reading or changing notes, read \`${guideFile}\`: it explains the note types, properties, time system, timelines and versions, and what to leave alone. That file is generated; this block is updated by the plugin.`,
		POINTER_END,
	].join("\n");
}

/**
 * `existing` with the plugin's block put in or replaced, everything outside
 * the block kept as it was. A missing file gets the block alone.
 */
export function withPointer(existing: string | null, guideFile: string): string {
	const block = pointerBlock(guideFile);
	if (existing === null || existing.trim() === "") return `${block}\n`;
	const count = (marker: string) => existing.split(marker).length - 1;
	const start = existing.indexOf(POINTER_BEGIN);
	const end = existing.indexOf(POINTER_END);
	// One whole block: replaced where it stands.
	if (count(POINTER_BEGIN) === 1 && count(POINTER_END) === 1 && start < end) {
		return existing.slice(0, start) + block + existing.slice(end + POINTER_END.length);
	}
	// A broken one (a marker deleted or doubled): only the marker lines go, so
	// none of the author's text between them is lost, and a fresh block follows.
	const kept = existing
		.split("\n")
		.filter((line) => line.trim() !== POINTER_BEGIN && line.trim() !== POINTER_END)
		.join("\n");
	return `${kept.replace(/\s*$/, "")}\n\n${block}\n`;
}

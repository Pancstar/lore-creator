import { App, TFile } from "obsidian";
import { asNumberOrNull, asString } from "./frontmatter";
import { TimePrecision, formatTime, isTimePrecision } from "./time";
import { loreFiles } from "./scope";
import type { Time } from "./universe";

/** A note whose `time-label` is exactly what the plugin writes for its time. */
export interface AutoLabel {
	file: TFile;
	/** The label as found. */
	label: string;
	value: number;
	precision: TimePrecision;
	/** The day wording it was written with (`time.dayLabel` of its language). */
	template: string;
	/** An archived version (`version-of`): relabeled too, but counted apart. */
	archived: boolean;
	/** The label the plugin would write for `value` (by default the current one) under `next`. */
	nextLabel(next: Time, value?: number): string;
}

function precisionOf(frontmatter: Record<string, unknown>): TimePrecision {
	const precision = frontmatter["time-precision"];
	return isTimePrecision(precision) ? precision : "year";
}

/**
 * Notes whose label the plugin generated rather than the author wrote: the
 * label equals what the plugin writes for the note's time under `time`, in
 * one of the interface languages (`templates`, each a `time.dayLabel`).
 * Only these follow the time system when it changes.
 */
export function findAutoLabels(app: App, time: Time, templates: string[]): AutoLabel[] {
	const found: AutoLabel[] = [];
	for (const file of loreFiles(app)) {
		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) continue;
		const label = asString(frontmatter["time-label"]);
		const value = asNumberOrNull(frontmatter.time);
		if (!label || value === null) continue;

		const precision = precisionOf(frontmatter);
		const template = templates.find((candidate) => formatTime(value, time, precision, candidate) === label);
		if (template === undefined) continue;

		found.push({
			file,
			label,
			value,
			precision,
			template,
			archived: Boolean(frontmatter["version-of"]),
			nextLabel: (next, at = value) => formatTime(at, next, precision, template),
		});
	}
	return found;
}

/**
 * How many labels sit on notes the author works with and how many on archived
 * versions, so a question about "12 notes" does not surprise someone who sees 8.
 */
export function countLabels(labels: AutoLabel[]): { notes: number; archives: number } {
	const archives = labels.filter((entry) => entry.archived).length;
	return { notes: labels.length - archives, archives };
}

/**
 * The question's text: how many notes the author sees, then the archived
 * versions apart; only the archive when no visible note is affected.
 */
export function labelQuestion(
	counts: { notes: number; archives: number },
	t: (key: string, ...args: string[]) => string,
): string {
	if (counts.notes === 0 && counts.archives > 0) return t("time.labels.bodyArchived", String(counts.archives));
	const body = t("time.labels.body", String(counts.notes));
	return counts.archives > 0 ? `${body} ${t("time.labels.archives", String(counts.archives))}` : body;
}

export interface RelabelResult {
	updated: number;
	failed: TFile | null;
	error: unknown;
}

/**
 * Rewrites each found label for `next`, reading the note's time as it is now
 * (a rescale may just have moved it). A note whose label changed since it was
 * found keeps the author's edit. All or nothing: if a write fails, the labels
 * already rewritten are put back.
 */
export async function relabelNotes(app: App, labels: AutoLabel[], next: Time): Promise<RelabelResult> {
	const done: { file: TFile; label: string }[] = [];

	for (const entry of labels) {
		try {
			await app.fileManager.processFrontMatter(entry.file, (frontmatter: Record<string, unknown>) => {
				// The author may have edited the note since: then it is theirs.
				if (asString(frontmatter["time-label"]) !== entry.label) return;
				if (precisionOf(frontmatter) !== entry.precision) return;
				const value = asNumberOrNull(frontmatter.time);
				if (value === null) return;
				const label = formatTime(value, next, entry.precision, entry.template);
				if (label === entry.label) return;
				frontmatter["time-label"] = label;
				done.push({ file: entry.file, label: entry.label });
			});
		} catch (error) {
			for (const previous of done) {
				try {
					await app.fileManager.processFrontMatter(previous.file, (frontmatter: Record<string, unknown>) => {
						frontmatter["time-label"] = previous.label;
					});
				} catch (restoreError) {
					console.error("Lore Creator: could not restore a time label", previous.file.path, restoreError);
				}
			}
			return { updated: 0, failed: entry.file, error };
		}
	}
	return { updated: done.length, failed: null, error: null };
}

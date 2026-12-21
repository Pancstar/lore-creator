/** What a note's time fields say, as one line: `~ start – end`. */
export interface WhenFields {
	time: number | null;
	timeEnd: number | null;
	/** The note's `time-label`; it stands for the start only. */
	label: string;
	uncertain: boolean;
}

/**
 * The note's time in words, the same on the banner and in an export: the
 * label (or the formatted start), the end of a period, and `~` when the
 * moment is approximate. Empty when the note has no time.
 */
export function whenText(fields: WhenFields, format: (value: number) => string): string {
	if (fields.time === null) return "";
	const head = fields.label || format(fields.time);
	const tail = fields.timeEnd === null ? "" : ` – ${format(fields.timeEnd)}`;
	return `${fields.uncertain ? "~ " : ""}${head}${tail}`;
}

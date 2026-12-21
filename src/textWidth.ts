/**
 * How wide text sits on screen, in widths of a Latin letter: East Asian wide
 * letters and emoji take two, combining marks none. Boxes are sized and names
 * cut by this, so a Japanese or emoji-heavy name does not overflow its box.
 */

/** Marks that join the letter before them and take no room of their own. */
const MARK = /\p{M}/u;
function joins(point: string): boolean {
	const code = point.codePointAt(0) ?? 0;
	return (
		MARK.test(point) ||
		code === 0x200d || // zero-width joiner
		(code >= 0xfe00 && code <= 0xfe0f) || // variation selectors
		(code >= 0x1f3fb && code <= 0x1f3ff) || // skin tones
		(code >= 0xe0020 && code <= 0xe007f) // tag letters (subdivision flags)
	);
}
const FLAG = /[\u{1F1E6}-\u{1F1FF}]/u;

/**
 * The text as the letters a reader sees: a letter with its marks, an emoji
 * with its joined parts and skin tone, a flag's two halves together.
 */
function letters(text: string): string[] {
	const out: string[] = [];
	let joinNext = false;
	for (const point of Array.from(text)) {
		const last = out.length - 1;
		const pairsFlag = FLAG.test(point) && last >= 0 && FLAG.test(out[last]) && Array.from(out[last]).length === 1;
		if (last >= 0 && (joinNext || joins(point) || pairsFlag)) {
			out[last] += point;
		} else {
			out.push(point);
		}
		joinNext = point === "\u200D";
	}
	return out;
}

/** Wide and full-width blocks: Hangul Jamo, CJK, Hangul, full-width forms. */
const WIDE =
	/[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uA960-\uA97F\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]|[\u{20000}-\u{3FFFD}]/u;
const EMOJI = /\p{Extended_Pictographic}/u;

function letterWidth(letter: string): number {
	return WIDE.test(letter) || EMOJI.test(letter) || FLAG.test(letter) ? 2 : 1;
}

export function textWidth(text: string): number {
	let width = 0;
	for (const letter of letters(text)) width += letterWidth(letter);
	return width;
}

/** The text cut to `max` widths, the ellipsis included, never through a letter. */
export function shortenToWidth(text: string, max: number): string {
	if (textWidth(text) <= max) return text;
	let width = 0;
	let kept = "";
	for (const letter of letters(text)) {
		const next = letterWidth(letter);
		if (width + next > max - 1) break;
		width += next;
		kept += letter;
	}
	return `${kept}…`;
}

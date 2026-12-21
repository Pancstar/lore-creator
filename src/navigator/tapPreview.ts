/**
 * On a touch screen nothing hovers, so the map preview a mouse gets for free
 * needs a tap of its own: the first tap on a destination previews it, a second
 * tap on the same one goes there. Tapping another destination previews that
 * one instead; anything else drops the preview.
 */
export type TapOutcome = "preview" | "open";

export class TapPreview<T> {
	private armed: T | null = null;

	/** The destination currently previewed, if any. */
	get current(): T | null {
		return this.armed;
	}

	tap(target: T): TapOutcome {
		if (this.armed !== null && this.armed === target) {
			this.armed = null;
			return "open";
		}
		this.armed = target;
		return "preview";
	}

	/** Drops the preview; returns whether there was one to drop. */
	reset(): boolean {
		const had = this.armed !== null;
		this.armed = null;
		return had;
	}
}

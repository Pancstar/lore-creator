import { App, Component, MarkdownRenderer, TFile, arrayBufferToBase64, requestUrl } from "obsidian";
import { linkPath } from "../links";

const IMAGE_TYPES: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	svg: "image/svg+xml",
	bmp: "image/bmp",
	avif: "image/avif",
};

export function isImage(file: TFile): boolean {
	return file.extension.toLowerCase() in IMAGE_TYPES;
}

/** An image as a `data:` URI, so a single-page book carries its pictures with it. */
export async function imageDataUri(app: App, file: TFile): Promise<string> {
	const type = IMAGE_TYPES[file.extension.toLowerCase()] ?? "application/octet-stream";
	return `data:${type};base64,${arrayBufferToBase64(await app.vault.readBinary(file))}`;
}

export interface RenderTarget {
	/** Where a link to this note points in the output, or null when the note is not exported. */
	hrefFor(path: string): string | null;
	/** The `src` an embedded image gets in the output. */
	imageSrc(file: TFile): Promise<string>;
	/**
	 * The `src` a picture on the web gets in the output, or null to keep its
	 * address. Only set when the author chose to download such pictures.
	 */
	remoteSrc?(url: string): Promise<string | null>;
}

/** A picture on the web, downloaded; null when it cannot be read or is not a picture. */
export async function downloadImage(url: string): Promise<{ type: string; data: ArrayBuffer } | null> {
	try {
		const response = await requestUrl({ url, throw: false });
		const type = (response.headers["content-type"] ?? response.headers["Content-Type"] ?? "").split(";")[0].trim();
		if (response.status !== 200 || !type.startsWith("image/")) return null;
		return { type, data: response.arrayBuffer };
	} catch {
		return null;
	}
}

/** The file extension a downloaded picture is saved under. */
export function imageExtension(type: string): string {
	const found = Object.entries(IMAGE_TYPES).find(([, mime]) => mime === type);
	return found ? found[0] : "img";
}

/** As a `data:` URI. */
export function bytesDataUri(type: string, data: ArrayBuffer): string {
	return `data:${type};base64,${arrayBufferToBase64(data)}`;
}

/**
 * Waits until nothing has changed inside `el` for `quietMs`, or `maxMs` at
 * most: diagrams (Mermaid) and queries (Dataview) draw themselves after the
 * Markdown is rendered, and the export should carry what they drew. The first
 * wait is `firstMs`, longer: a plugin loading itself for its first drawing may
 * stay silent a while before it starts.
 */
function settled(el: HTMLElement, firstMs: number, quietMs: number, maxMs: number): Promise<void> {
	return new Promise((resolve) => {
		let quiet = window.setTimeout(done, firstMs);
		const limit = window.setTimeout(done, maxMs);
		const observer = new MutationObserver(() => {
			window.clearTimeout(quiet);
			quiet = window.setTimeout(done, quietMs);
		});
		observer.observe(el, { childList: true, subtree: true, attributes: true, characterData: true });
		function done() {
			observer.disconnect();
			window.clearTimeout(quiet);
			window.clearTimeout(limit);
			resolve();
		}
	});
}

/** Code blocks other plugins draw later; a note without one need not wait. */
const DRAWN_LATER = /^\s*(```|~~~)\s*(mermaid|dataview|dataviewjs|tasks|chart)/im;

export interface RenderedNote {
	html: string;
	/** Exported notes this note links to, for the wiki's "linked from" lists. */
	links: string[];
}

/** Pointers into this app (`app://`, `capacitor://`) that would show nothing anywhere else. */
const LOCAL_SOURCE = /^(app|capacitor):/i;

/**
 * A note's text as HTML for the book or the wiki, rendered by Obsidian itself.
 *
 * - Links to exported notes point inside the output; links to anything else
 *   become plain words (an outside reader could not follow them).
 * - An embedded note becomes a link to it when it is exported, and its name
 *   otherwise: a note left out of the export never slips in through an embed.
 * - Embedded images travel along, keeping a size written as `![[a.png|200]]`.
 * - Tags, Obsidian's own buttons and media pointing into the app are left out.
 */
export async function renderNote(app: App, path: string, markdown: string, target: RenderTarget): Promise<RenderedNote> {
	// One component per note: its children are unloaded as soon as the note is read.
	const component = new Component();
	component.load();
	// Kept in the page, out of sight, while it renders: a diagram measures
	// its text, and a detached element has no size to measure.
	const el = activeDocument.body.createDiv({ cls: "plc-export-render" });
	try {
		await MarkdownRenderer.render(app, markdown, el, path, component);
		if (DRAWN_LATER.test(markdown) || /`=|`\$=/.test(markdown)) await settled(el, 1500, 300, 5000);
		const links: string[] = [];
		const resolve = (text: string) => app.metadataCache.getFirstLinkpathDest(linkPath(text), path);

		for (const embed of Array.from(el.querySelectorAll<HTMLElement>(".internal-embed[src]"))) {
			const source = embed.getAttribute("src") ?? "";
			const file = resolve(source);
			if (file && isImage(file)) {
				const alt = embed.getAttribute("alt") ?? "";
				const attr: Record<string, string> = {
					src: await target.imageSrc(file),
					// Obsidian puts a size written after the bar into alt; it is not a description.
					alt: /^\d+(x\d+)?$/.test(alt) || !alt ? file.basename : alt,
				};
				for (const size of ["width", "height"]) {
					const value = embed.getAttribute(size);
					if (value) attr[size] = value;
				}
				embed.replaceWith(createEl("img", { attr }));
				continue;
			}
			const href = file ? target.hrefFor(file.path) : null;
			const name = file?.basename ?? linkPath(source);
			if (file && href) {
				const para = createEl("p");
				para.createEl("a", { text: name, attr: { href } });
				embed.replaceWith(para);
				if (!links.includes(file.path)) links.push(file.path);
			} else {
				embed.replaceWith(createSpan({ text: name }));
			}
		}

		for (const anchor of Array.from(el.querySelectorAll<HTMLAnchorElement>("a.internal-link"))) {
			const raw = anchor.getAttribute("data-href") ?? anchor.getAttribute("href") ?? "";
			const file = resolve(raw);
			const href = file ? target.hrefFor(file.path) : null;
			if (file && href) {
				anchor.replaceWith(createEl("a", { text: anchor.textContent ?? "", attr: { href } }));
				if (!links.includes(file.path)) links.push(file.path);
			} else {
				anchor.replaceWith(createSpan({ text: anchor.textContent ?? "" }));
			}
		}

		// A tag's link would jump to whichever note shares its name.
		for (const tag of Array.from(el.querySelectorAll("a.tag"))) tag.replaceWith(createSpan({ text: tag.textContent ?? "" }));

		if (target.remoteSrc) {
			for (const image of Array.from(el.querySelectorAll<HTMLImageElement>("img[src^='http://'], img[src^='https://']"))) {
				const src = await target.remoteSrc(image.getAttribute("src") ?? "");
				if (src) image.setAttribute("src", src);
			}
		}

		for (const media of Array.from(el.querySelectorAll("img, audio, video, source, iframe, embed, object"))) {
			const src = media.getAttribute("src") ?? media.getAttribute("data") ?? "";
			if (LOCAL_SOURCE.test(src)) media.remove();
		}
		for (const button of Array.from(el.querySelectorAll("button, .copy-code-button, .edit-block-button"))) button.remove();

		return { html: el.innerHTML, links };
	} finally {
		component.unload();
		el.remove();
	}
}

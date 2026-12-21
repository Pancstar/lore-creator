import { MarkdownView, TFile, setIcon } from "obsidian";
import type LorePlugin from "../main";
import { resolveTargets } from "../links";
import { Minimap, MinimapMode } from "./minimap";
import { asString } from "../frontmatter";
import { applyLang } from "../i18n";
import { TapPreview } from "./tapPreview";
import { TimelineModel } from "../timeline/model";

interface Peeker {
	attach(button: HTMLElement, target: TFile, open: (newTab: boolean) => void): void;
}

const BAR_CLASS = "plc-navbar";
const MAP_CLASS = "plc-minimap";
const HOST_CLASS = "plc-has-navigator";
const STATUS_BAR_OFFSET = "--plc-status-bar-offset";

/**
 * The bar under a note and the map beside it. Fragments here are written out of
 * order and often branch, so moving between them follows the declared `next`
 * and `prev` links rather than guessing an order from dates.
 */
export class Navigator {
	private minimap: Minimap;

	constructor(private plugin: LorePlugin) {
		this.minimap = new Minimap(this.plugin);
	}

	removeAll() {
		this.statusBarHeight = null;
		for (const view of this.markdownViews()) this.remove(view);
	}

	/**
	 * Obsidian's status bar floats over the bottom-right of the workspace. Its
	 * width changes as the word count ticks up, so the bar is lifted clear of it
	 * by its height rather than given a right margin that would never stay right.
	 */
	private statusBarHeight: number | null = null;

	syncStatusBarOffset() {
		// The status bar lives only in the main window, beside the workspace.
		const statusBar = this.plugin.app.workspace.containerEl.doc.querySelector<HTMLElement>(".status-bar");
		const height = statusBar ? Math.round(statusBar.getBoundingClientRect().height) : 0;
		// Called on every focus change; the styles are only written when it moved.
		if (height === this.statusBarHeight) return;
		this.statusBarHeight = height;
		for (const view of this.markdownViews()) {
			if (view.contentEl.hasClass(HOST_CLASS)) this.applyStatusBarOffset(view);
		}
	}

	/**
	 * The offset is set on each note that carries a bar, so it reaches notes in
	 * every window: a popout has no status bar and keeps no offset.
	 */
	private applyStatusBarOffset(view: MarkdownView) {
		const inMainWindow = view.contentEl.doc === this.plugin.app.workspace.containerEl.doc;
		if (inMainWindow && this.statusBarHeight) {
			view.contentEl.style.setProperty(STATUS_BAR_OFFSET, `${this.statusBarHeight}px`);
		} else {
			view.contentEl.style.removeProperty(STATUS_BAR_OFFSET);
		}
	}

	private markdownViews(): MarkdownView[] {
		const views: MarkdownView[] = [];
		for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) {
			if (leaf.view instanceof MarkdownView) views.push(leaf.view);
		}
		return views;
	}

	private remove(view: MarkdownView) {
		view.contentEl.findAll(`.${BAR_CLASS}, .${MAP_CLASS}`).forEach((el) => el.remove());
		view.contentEl.removeClass(HOST_CLASS);
		view.contentEl.style.removeProperty(STATUS_BAR_OFFSET);
	}

	/** Files a note points at, in the order the author listed them. */
	targets(file: TFile, direction: "next" | "prev"): TFile[] {
		const frontmatter = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) return [];
		return resolveTargets(this.plugin.app, frontmatter[direction], file.path);
	}

	render(view: MarkdownView) {
		this.remove(view);

		const file = view.file;
		if (!file) return;

		const frontmatter = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;

		// An archived draft is not part of the story's path; say so and point
		// back to the live version instead of offering next/prev from the past.
		if (frontmatter?.["version-of"]) {
			view.contentEl.addClass(HOST_CLASS);
			this.applyStatusBarOffset(view);
			this.buildArchiveBar(view.contentEl, file, frontmatter);
			return;
		}

		const timeline = asString(frontmatter?.timeline).trim();
		if (!timeline) return;

		const prev = this.targets(file, "prev");
		const next = this.targets(file, "next");

		view.contentEl.addClass(HOST_CLASS);
		this.applyStatusBarOffset(view);

		const mapEl = view.contentEl.createDiv({ cls: MAP_CLASS });
		applyLang(mapEl);
		this.syncMap(mapEl, file, null);

		const barEl = view.contentEl.createDiv({ cls: BAR_CLASS });
		applyLang(barEl);
		const peek = this.peeker(barEl, mapEl, file);
		this.buildSide(barEl, prev, "prev", peek);
		this.buildContext(barEl, file, frontmatter, timeline);
		this.buildSide(barEl, next, "next", peek);
		this.buildPin(barEl, mapEl, file);
	}

	/**
	 * Previewing a destination on the map: a mouse does it on hover, a finger
	 * with a first tap (see `TapPreview`). A touch preview ends with a second
	 * tap, a tap on another destination, or a tap anywhere else.
	 */
	private peeker(bar: HTMLElement, mapEl: HTMLElement, file: TFile): Peeker {
		const taps = new TapPreview<TFile>();
		const doc = bar.doc;
		let lastPointer = "";

		const show = (target: TFile | null) => {
			mapEl.toggleClass("is-peeking", target !== null);
			this.syncMap(mapEl, file, target);
		};
		const markArmed = (button: HTMLElement | null) => {
			bar.findAll(".plc-navbar-button.is-armed").forEach((el) => el.removeClass("is-armed"));
			button?.addClass("is-armed");
		};
		// Added only while a touch preview is showing, and removed with it.
		const onOutside = (event: PointerEvent) => {
			// The bar may have been redrawn meanwhile; a stale one only lets go.
			if (!bar.isConnected) {
				doc.removeEventListener("pointerdown", onOutside, true);
				return;
			}
			if (bar.contains(event.target as Node | null)) return;
			drop();
		};
		const drop = () => {
			doc.removeEventListener("pointerdown", onOutside, true);
			if (!taps.reset()) return;
			markArmed(null);
			show(null);
		};

		return {
			attach: (button, target, open) => {
				button.addEventListener("pointerdown", (event) => {
					lastPointer = event.pointerType;
				});
				button.addEventListener("pointerenter", (event) => {
					if (event.pointerType !== "touch") show(target);
				});
				button.addEventListener("pointerleave", (event) => {
					if (event.pointerType !== "touch") show(null);
				});
				button.addEventListener("click", (event) => {
					const touch = lastPointer === "touch";
					lastPointer = "";
					const newTab = event.ctrlKey || event.metaKey;
					if (touch && !newTab && taps.tap(target) === "preview") {
						markArmed(button);
						show(target);
						doc.addEventListener("pointerdown", onOutside, true);
						return;
					}
					drop();
					open(newTab);
				});
			},
		};
	}

	private buildSide(bar: HTMLElement, targets: TFile[], direction: "next" | "prev", peek: Peeker) {
		const sideEl = bar.createDiv({ cls: `plc-navbar-side is-${direction}` });
		if (targets.length === 0) {
			// An empty `next` usually means the thread ends here, so nothing is
			// invented to fill the gap.
			sideEl.createSpan({
				cls: "plc-navbar-end",
				text: this.plugin.i18n.t(direction === "next" ? "nav.noNext" : "nav.noPrev"),
			});
			return;
		}

		for (const target of targets) {
			const button = sideEl.createEl("button", { cls: "plc-navbar-button" });

			if (direction === "prev") {
				const arrow = button.createSpan({ cls: "plc-navbar-arrow" });
				setIcon(arrow, "chevron-left");
			}
			button.createSpan({ cls: "plc-navbar-label", text: target.basename });
			if (direction === "next") {
				const arrow = button.createSpan({ cls: "plc-navbar-arrow" });
				setIcon(arrow, "chevron-right");
			}

			// Hovering (or a first tap) previews the destination on the map before committing to it.
			peek.attach(button, target, (newTab) => {
				void this.plugin.app.workspace.getLeaf(newTab ? "tab" : false).openFile(target);
			});
		}
	}

	private buildArchiveBar(host: HTMLElement, file: TFile, frontmatter: Record<string, unknown>) {
		const t = (key: string, ...args: string[]) => this.plugin.i18n.t(key, ...args);
		const barEl = host.createDiv({ cls: `${BAR_CLASS} is-archive` });
		applyLang(barEl);

		const version = asString(frontmatter.version).trim();
		const name = asString(frontmatter["version-name"]).trim();
		const infoEl = barEl.createDiv({ cls: "plc-navbar-context" });
		const iconEl = infoEl.createSpan({ cls: "plc-navbar-arrow" });
		setIcon(iconEl, "archive");
		infoEl.createSpan({ text: ` ${t("nav.archived", version).trim()}${name ? ` · ${name}` : ""}` });

		const active = resolveTargets(this.plugin.app, frontmatter["version-of"], file.path)[0];
		if (!active) return;
		const button = barEl.createEl("button", { cls: "plc-navbar-button mod-cta" });
		button.createSpan({ cls: "plc-navbar-label", text: t("nav.goActive") });
		button.addEventListener("click", (event) => {
			const newTab = event.ctrlKey || event.metaKey;
			void this.plugin.app.workspace.getLeaf(newTab ? "tab" : false).openFile(active);
		});
	}

	private buildContext(
		bar: HTMLElement,
		file: TFile,
		frontmatter: Record<string, unknown> | undefined,
		timeline: string,
	) {
		const names = new TimelineModel(this.plugin.app).placeNames(timeline, asString(frontmatter?.flow).trim(), file.path);
		const contextEl = bar.createDiv({ cls: "plc-navbar-context" });
		contextEl.setText(names.flow ? `${names.timeline} › ${names.flow}` : names.timeline);
	}

	private buildPin(bar: HTMLElement, mapEl: HTMLElement, file: TFile) {
		const t = (key: string) => this.plugin.i18n.t(key);
		const actionsEl = bar.createDiv({ cls: "plc-navbar-actions" });

		const modeButton = actionsEl.createEl("button", {
			cls: "clickable-icon",
			attr: { "aria-label": t("nav.mode"), title: t("nav.mode") },
		});
		setIcon(modeButton, this.plugin.settings.minimapMode === "wide" ? "minimize-2" : "maximize-2");
		modeButton.addEventListener("click", () => {
			const next: MinimapMode = this.plugin.settings.minimapMode === "wide" ? "near" : "wide";
			this.plugin.settings.minimapMode = next;
			this.saveMapSetting();
		});

		const pinButton = actionsEl.createEl("button", {
			cls: `clickable-icon${this.plugin.settings.minimapPinned ? " is-active" : ""}`,
			attr: { "aria-label": t("nav.pin"), title: t("nav.pin") },
		});
		setIcon(pinButton, this.plugin.settings.minimapPinned ? "pin" : "pin-off");
		pinButton.addEventListener("click", () => {
			this.plugin.settings.minimapPinned = !this.plugin.settings.minimapPinned;
			this.saveMapSetting();
		});

		mapEl.toggleClass("is-pinned", this.plugin.settings.minimapPinned);
		void file;
	}

	/**
	 * A map preference touches only the bars under the notes: saved as is and
	 * redrawn there, without dropping caches or repainting every view.
	 */
	private saveMapSetting() {
		void this.plugin.saveData(this.plugin.settings);
		this.plugin.decorateNotes();
	}

	private syncMap(mapEl: HTMLElement, file: TFile, highlight: TFile | null) {
		this.minimap.render(mapEl, file, this.plugin.settings.minimapMode, highlight);
	}
}

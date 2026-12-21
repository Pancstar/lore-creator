import { MarkdownView, Notice, TFile, setIcon } from "obsidian";
import type LorePlugin from "./main";
import { IconChoice, IconPickerModal } from "./modals/iconPicker";
import { TimePickerModal, TimeValue } from "./modals/timePicker";
import { VersionMenuModal } from "./modals/versionMenu";
import { openTimeSystemEditor } from "./modals/timeSystem";
import { isTimePrecision } from "./time";
import { asNumberOrNull, asString } from "./frontmatter";
import { tracksStatus } from "./status";
import { applyLang } from "./i18n";
import { TimelineModel } from "./timeline/model";
import { whenText } from "./when";

const BANNER_CLASS = "plc-banner";
/** Marks a view showing a lore note, so CSS hides Properties only there. */
const LORE_NOTE_CLASS = "plc-lore-note";

const STATUSES = ["draft", "partial", "done"] as const;
type Status = (typeof STATUSES)[number];

function isStatus(value: unknown): value is Status {
	return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

/**
 * Renders a compact summary above the note. Obsidian's own Properties table
 * stays where it is and keeps handling raw field editing; this only surfaces the
 * handful of things an author checks constantly — what this note is, how
 * finished it is, and where it sits in time.
 */
export class Banner {
	constructor(private plugin: LorePlugin) {}

	/** Takes the banner out of every open markdown view, hidden ones too. */
	removeAll() {
		for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) {
			const view = leaf.view;
			if (view instanceof MarkdownView) this.remove(view);
		}
	}

	private remove(view: MarkdownView) {
		view.contentEl.findAll(`.${BANNER_CLASS}`).forEach((el) => el.remove());
		view.contentEl.removeClass(LORE_NOTE_CLASS);
	}

	render(view: MarkdownView) {
		this.remove(view);

		const file = view.file;
		if (!file) return;

		const frontmatter = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) return;

		const typeId = asString(frontmatter.type);
		const type = this.plugin.types.byId(typeId);

		// Only lore notes get a banner; plain notes are left untouched.
		if (!type || type.id === "system") return;

		const bannerEl = createDiv({ cls: BANNER_CLASS });
		applyLang(bannerEl);
		this.buildHeadRow(bannerEl, file, frontmatter, type.icon);
		this.buildMetaRow(bannerEl, file, frontmatter, typeId);
		this.buildTimeRow(bannerEl, file, frontmatter);

		view.contentEl.prepend(bannerEl);
		view.contentEl.addClass(LORE_NOTE_CLASS);
	}

	private buildHeadRow(
		parent: HTMLElement,
		file: TFile,
		frontmatter: Record<string, unknown>,
		fallbackIcon: string,
	) {
		const rowEl = parent.createDiv({ cls: "plc-banner-head" });

		const icon = asString(frontmatter.icon) || fallbackIcon;
		const iconType = asString(frontmatter["icon-type"]) === "lucide" ? "lucide" : "emoji";

		const iconButton = rowEl.createEl("button", {
			cls: "plc-banner-icon",
			attr: { "aria-label": this.plugin.i18n.t("banner.changeIcon") },
		});
		if (iconType === "lucide" && icon) {
			setIcon(iconButton, icon);
		} else {
			iconButton.setText(icon || "❔");
		}
		iconButton.addEventListener("click", () => this.pickIcon(file, { icon, iconType }));

		rowEl.createSpan({ cls: "plc-banner-title", text: file.basename });
	}

	private buildMetaRow(
		parent: HTMLElement,
		file: TFile,
		frontmatter: Record<string, unknown>,
		typeId: string,
	) {
		const rowEl = parent.createDiv({ cls: "plc-banner-meta" });
		const type = this.plugin.types.byId(typeId);

		if (type) {
			rowEl.createSpan({
				cls: "plc-badge plc-badge-type",
				text: this.plugin.types.label(type, this.plugin.language),
			});
		}

		// Timeline and system notes are structure, not story: no status to cycle.
		if (tracksStatus(typeId)) {
			const status = isStatus(frontmatter.status) ? frontmatter.status : "draft";
			const statusButton = rowEl.createEl("button", {
				cls: `plc-badge plc-badge-status is-${status}`,
				text: this.plugin.i18n.t(`status.${status}`),
				attr: { "aria-label": this.plugin.i18n.t("banner.cycleStatus") },
			});
			statusButton.addEventListener("click", () => void this.cycleStatus(file, status));
		}

		const version = asString(frontmatter.version);
		const versionName = asString(frontmatter["version-name"]);
		if (version) {
			const versionButton = rowEl.createEl("button", {
				cls: "plc-badge plc-badge-version",
				text: versionName ? `${version} · ${versionName}` : version,
				attr: { "aria-label": this.plugin.i18n.t("version.title") },
			});
			versionButton.addEventListener("click", () =>
				new VersionMenuModal(this.plugin.app, this.plugin, file).open(),
			);
		}

		if (frontmatter["version-of"]) {
			rowEl.createSpan({
				cls: "plc-badge plc-badge-archived",
				text: this.plugin.i18n.t("banner.oldVersion"),
			});
		}
	}

	private buildTimeRow(parent: HTMLElement, file: TFile, frontmatter: Record<string, unknown>) {
		const rowEl = parent.createDiv({ cls: "plc-banner-time" });

		const timeline = asString(frontmatter.timeline).trim();
		if (timeline) {
			const names = new TimelineModel(this.plugin.app).placeNames(timeline, asString(frontmatter.flow).trim(), file.path);
			const trail = names.flow ? `${names.timeline} › ${names.flow}` : names.timeline;
			rowEl.createSpan({ cls: "plc-banner-trail", text: trail });
		}

		const time = asNumberOrNull(frontmatter.time);
		const label = asString(frontmatter["time-label"]);
		const uncertain = frontmatter["time-uncertain"] === true;
		const timeEnd = asNumberOrNull(frontmatter["time-end"]);

		let text: string;
		if (time === null) {
			text = this.plugin.i18n.t("banner.noTime");
		} else {
			const timeSystem = this.plugin.universe.readTime();
			const precision = isTimePrecision(frontmatter["time-precision"]) ? frontmatter["time-precision"] : "year";
			const format = (value: number) =>
				this.plugin.universe.formatTime(value, precision, this.plugin.i18n.t("time.dayLabel"), timeSystem);
			text = whenText({ time, timeEnd, label, uncertain }, format);

			if (this.plugin.settings.showEarthTime) {
				const earth =
					asNumberOrNull(frontmatter["earth-time"]) ?? this.plugin.universe.toEarthTime(time, timeSystem);
				if (earth !== null) text += `  (${this.plugin.i18n.t("time.earth")} ${earth})`;
			}
		}

		const timeButton = rowEl.createEl("button", {
			cls: "plc-banner-timevalue",
			text,
			attr: { "aria-label": this.plugin.i18n.t("banner.editTime") },
		});
		timeButton.addEventListener("click", () => this.pickTime(file, frontmatter));
	}

	private pickIcon(file: TFile, current: IconChoice) {
		new IconPickerModal(this.plugin.app, this.plugin.i18n, current, (choice) => {
			void this.plugin.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				if (choice === null) {
					delete frontmatter.icon;
					delete frontmatter["icon-type"];
					return;
				}
				frontmatter.icon = choice.icon;
				frontmatter["icon-type"] = choice.iconType;
			});
		}).open();
	}

	private async cycleStatus(file: TFile, current: Status) {
		const next = STATUSES[(STATUSES.indexOf(current) + 1) % STATUSES.length];
		await this.plugin.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
			frontmatter.status = next;
		});
		new Notice(this.plugin.i18n.t(`status.${next}`));
	}

	private pickTime(file: TFile, frontmatter: Record<string, unknown>) {
		const precisionRaw = frontmatter["time-precision"];
		const current: TimeValue = {
			time: asNumberOrNull(frontmatter.time),
			timeEnd: asNumberOrNull(frontmatter["time-end"]),
			precision: isTimePrecision(precisionRaw) ? precisionRaw : "year",
			label: asString(frontmatter["time-label"]),
			uncertain: frontmatter["time-uncertain"] === true,
		};

		new TimePickerModal(
			this.plugin.app,
			this.plugin.i18n,
			this.plugin.universe,
			current,
			(value) => {
				void this.plugin.app.fileManager.processFrontMatter(file, (target: Record<string, unknown>) => {
					if (value.time === null) {
						delete target.time;
						delete target["time-end"];
						delete target["time-label"];
						delete target["time-uncertain"];
						return;
					}
					target.time = value.time;
					target["time-precision"] = value.precision;
					if (value.label) target["time-label"] = value.label;
					else delete target["time-label"];
					target["time-uncertain"] = value.uncertain;

					if (value.timeEnd === null) {
						delete target["time-end"];
					} else {
						target["time-end"] = value.timeEnd;
					}
				});
			},
			() => openTimeSystemEditor(this.plugin),
		).open();
	}
}

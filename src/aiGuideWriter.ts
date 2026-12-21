import { App, Modal, Notice, Setting, TFile, debounce, normalizePath } from "obsidian";
import type LorePlugin from "./main";
import { AiGuideInput, aiGuidePath, buildAiGuide, isAiGuide, withPointer } from "./aiGuide";
import { ensureFolder } from "./noteFactory";
import { TimelineModel } from "./timeline/model";
import { applyLang } from "./i18n";

/** The files at the vault root that agents read first. */
export const ROOT_AGENT_FILES = ["AGENTS.md", "CLAUDE.md"];

export function guideFilePath(plugin: LorePlugin): string {
	return normalizePath(aiGuidePath(plugin.settings.aiGuideFile, plugin.settings.registryFile));
}

/** The vault as the guide describes it; `override` stands in for what the metadata cache has not read yet. */
function guideInput(plugin: LorePlugin, override: Partial<AiGuideInput> = {}): AiGuideInput {
	const settings = plugin.settings;
	const timelines = new TimelineModel(plugin.app).definitions().map((definition) => ({
		id: definition.id,
		name: definition.name,
		path: definition.file.path,
		kind: definition.kind,
		flows: definition.flows.map((flow) => ({ id: flow.id, name: flow.name })),
		divergesFrom: definition.divergesFrom,
	}));
	return {
		pluginVersion: plugin.manifest.version,
		universeName: plugin.universe.name,
		universeFile: normalizePath(settings.universeFile),
		registryFile: normalizePath(settings.registryFile),
		templatesFolder: normalizePath(settings.templatesFolder),
		versionsFolder: normalizePath(settings.versionsFolder),
		versionSetsFile: normalizePath(settings.versionSetsFile),
		exportFolder: normalizePath(settings.exportFolder),
		guideFile: guideFilePath(plugin),
		time: plugin.universe.readTime(),
		types: plugin.types.all(),
		timelines,
		...override,
	};
}

/** Another note already sits where the guide should go; it is never overwritten. */
export class GuidePathTaken extends Error {
	constructor(readonly path: string) {
		super(`Not an AI guide: ${path}`);
	}
}

/**
 * Writes the guide when its text differs from what is there; true when it
 * wrote. Throws `GuidePathTaken` when the path holds a note the plugin did
 * not write.
 */
export async function writeGuide(plugin: LorePlugin, override: Partial<AiGuideInput> = {}): Promise<boolean> {
	const path = guideFilePath(plugin);
	const text = buildAiGuide(guideInput(plugin, override));
	const existing = plugin.app.vault.getFileByPath(path);
	if (existing) {
		const current = await plugin.app.vault.read(existing);
		if (!isAiGuide(current)) throw new GuidePathTaken(path);
		if (current === text) return false;
		await plugin.app.vault.modify(existing, text);
		return true;
	}
	const slash = path.lastIndexOf("/");
	if (slash !== -1) await ensureFolder(plugin.app, path.slice(0, slash));
	await plugin.app.vault.create(path, text);
	return true;
}

/** Puts the pointer block into each root agent file, creating the file when missing. */
export async function writePointers(plugin: LorePlugin): Promise<void> {
	const guide = guideFilePath(plugin);
	// Windows and macOS see `agents.md` and `AGENTS.md` as one file.
	const atRoot = plugin.app.vault.getRoot().children.filter((child): child is TFile => child instanceof TFile);
	for (const name of ROOT_AGENT_FILES) {
		const file = atRoot.find((child) => child.name.toLowerCase() === name.toLowerCase());
		if (file) await plugin.app.vault.process(file, (text) => withPointer(text, guide));
		else await plugin.app.vault.create(name, withPointer(null, guide));
	}
}

/**
 * Keeps an existing guide in step with the vault. It never creates the guide
 * (that is the author's choice) and never touches the root files.
 */
export class AiGuideKeeper {
	private run = debounce(() => void this.refresh(), 2000, true);
	/** Timeline notes the guide last listed: one that stops being a timeline must leave it. */
	private timelinePaths = new Set<string>();

	constructor(private plugin: LorePlugin) {}

	/** Something the guide describes may have changed. */
	schedule() {
		this.run();
	}

	/** A changed note matters when it is one the guide reads. */
	noteChanged(file: TFile) {
		if (file.path === guideFilePath(this.plugin)) return;
		const settings = this.plugin.settings;
		const type: unknown = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter?.type;
		if (
			file.path === normalizePath(settings.registryFile) ||
			file.path === normalizePath(settings.universeFile) ||
			type === "timeline" ||
			this.timelinePaths.has(file.path)
		) {
			this.schedule();
		}
	}

	cancel() {
		this.run.cancel();
	}

	private async refresh() {
		if (!this.plugin.app.vault.getFileByPath(guideFilePath(this.plugin))) return;
		this.timelinePaths = new Set(new TimelineModel(this.plugin.app).definitions().map((definition) => definition.file.path));
		try {
			await writeGuide(this.plugin);
		} catch (error) {
			// Someone else's note at the path is left alone, quietly: the command says why.
			if (error instanceof GuidePathTaken) return;
			console.error("Lore Creator: updating the AI guide failed", error);
		}
	}
}

/** Asks before writing: names the files, and whether the root files get a pointer. */
export class AiGuideModal extends Modal {
	private pointers = true;

	constructor(
		app: App,
		private plugin: LorePlugin,
	) {
		super(app);
	}

	onOpen() {
		applyLang(this.modalEl);
		const t = (key: string, ...args: string[]) => this.plugin.i18n.t(key, ...args);
		this.titleEl.setText(t("aiGuide.title"));
		this.contentEl.createEl("p", { text: t("aiGuide.body") });
		this.contentEl.createEl("p", { cls: "setting-item-description", text: t("aiGuide.file", guideFilePath(this.plugin)) });

		new Setting(this.contentEl)
			.setName(t("aiGuide.pointers"))
			.setDesc(t("aiGuide.pointers.desc", ROOT_AGENT_FILES.join(", ")))
			.addToggle((toggle) =>
				toggle.setValue(this.pointers).onChange((value) => {
					this.pointers = value;
				}),
			);

		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText(t("common.cancel")).onClick(() => this.close()))
			.addButton((button) => {
				button
					.setButtonText(t("aiGuide.write"))
					.setCta()
					.onClick(() => void this.write());
				window.setTimeout(() => button.buttonEl.focus(), 0);
			});
	}

	private async write() {
		const t = (key: string, ...args: string[]) => this.plugin.i18n.t(key, ...args);
		this.close();
		try {
			await writeGuide(this.plugin);
			if (this.pointers) await writePointers(this.plugin);
			new Notice(t("aiGuide.written", guideFilePath(this.plugin)));
		} catch (error) {
			if (error instanceof GuidePathTaken) {
				new Notice(t("aiGuide.taken", error.path), 8000);
				return;
			}
			console.error("Lore Creator: writing the AI guide failed", error);
			new Notice(t("aiGuide.failed"));
		}
	}

	onClose() {
		this.contentEl.empty();
	}
}

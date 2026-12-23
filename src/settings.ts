import { App, Notice, PluginSettingTab, Setting, SettingDefinitionItem, TFile } from "obsidian";
import type AnclaPlugin from "./main";
import { DEFAULT_SETTINGS, AnclaSettings } from "./types";
import { t } from "./i18n";

const BOOKMARKLET = "javascript:location.href='obsidian://ancla?url='+encodeURIComponent(location.href)";

export class AnclaSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: AnclaPlugin) {
    super(app, plugin);
  }

  getControlValue(key: string): unknown {
    return this.plugin.settings[key as keyof AnclaSettings];
  }

  // Settings share data.json with the cards, so they are saved through persist().
  async setControlValue(key: string, value: unknown) {
    const s = this.plugin.settings as unknown as Record<string, unknown>;
    s[key] = key === "assetsFolder" ? String(value).trim() || DEFAULT_SETTINGS.assetsFolder : value;
    await this.plugin.saveSettings();
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: t("set.cacheImages"),
        desc: t("set.cacheImagesDesc"),
        control: { type: "toggle", key: "cacheImages" },
      },
      {
        name: t("set.assetsFolder"),
        desc: t("set.assetsFolderDesc"),
        control: { type: "text", key: "assetsFolder", placeholder: DEFAULT_SETTINGS.assetsFolder },
      },
      {
        name: t("set.downloadMissing"),
        desc: t("set.downloadMissingDesc"),
        render: (setting) => {
          setting.addButton((b) => b.setButtonText(t("set.download")).onClick(() => void this.downloadMissing()));
        },
      },
      {
        name: t("set.refreshAll"),
        desc: t("set.refreshAllDesc"),
        render: (setting) => {
          setting.addButton((b) => b.setButtonText(t("set.refreshAllButton")).onClick(() => void this.plugin.refreshAllMetadata()));
        },
      },
      {
        name: t("set.defaultLayout"),
        control: {
          type: "dropdown",
          key: "defaultLayout",
          options: { grid: t("layout.grid"), list: t("layout.list"), compact: t("layout.compact") },
        },
      },
      { name: t("set.showDescriptions"), control: { type: "toggle", key: "showDescriptions" } },
      { name: t("set.confirmDelete"), control: { type: "toggle", key: "confirmDelete" } },
      {
        name: t("set.accent"),
        desc: t("set.accentDesc"),
        render: (setting) => this.renderAccent(setting),
      },
      {
        type: "group",
        heading: t("set.autoHeading"),
        items: [
          {
            name: t("set.autoOrganize"),
            desc: t("set.autoOrganizeDesc"),
            control: { type: "toggle", key: "autoOrganize" },
          },
          {
            name: t("set.autoRules"),
            desc: t("set.autoRulesDesc"),
            render: (setting) => {
              setting.addTextArea((text) => {
                text.inputEl.addClass("an-rules-input");
                text.inputEl.rows = 5;
                text
                  .setPlaceholder(t("set.autoRulesPlaceholder"))
                  .setValue(this.plugin.settings.autoRules)
                  .onChange(async (value) => {
                    this.plugin.settings.autoRules = value;
                    await this.plugin.saveSettings();
                  });
              });
            },
          },
          {
            name: t("set.organizeNow"),
            desc: t("set.organizeNowDesc"),
            render: (setting) => {
              setting.addButton((b) => b.setButtonText(t("set.organizeNowButton")).onClick(() => void this.plugin.organizeWithRules()));
            },
          },
          {
            name: t("set.groupBySite"),
            desc: t("set.groupBySiteDesc"),
            render: (setting) => {
              setting.addButton((b) => b.setButtonText(t("set.groupBySiteButton")).onClick(() => void this.plugin.organizeBySite()));
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("set.quickSave"),
        items: [
          {
            name: t("set.bookmarklet"),
            desc: createFragment((f) => {
              f.appendText(t("set.bookmarkletDesc"));
              f.createEl("pre", { cls: "an-bookmarklet" }).createEl("code", { text: BOOKMARKLET });
            }),
            render: (setting) => {
              setting.addButton((b) =>
                b.setButtonText(t("set.copyBookmarklet")).onClick(async () => {
                  await navigator.clipboard.writeText(BOOKMARKLET);
                  new Notice(t("notice.copied"));
                }),
              );
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("transfer.heading"),
        items: [
          {
            name: t("cmd.export"),
            desc: t("transfer.exportDesc"),
            render: (setting) => {
              setting.addButton((b) => b.setButtonText(t("set.export")).onClick(() => void this.plugin.exportLinks()));
            },
          },
          {
            name: t("cmd.import"),
            desc: t("transfer.importDesc"),
            render: (setting) => {
              setting.addButton((b) => b.setButtonText(t("transfer.importButton")).onClick(() => void this.plugin.importLinks()));
            },
          },
          {
            name: t("set.exportNote"),
            desc: t("set.exportNoteDesc"),
            render: (setting) => {
              setting.addButton((b) => b.setButtonText(t("set.export")).onClick(() => void this.exportNote()));
            },
          },
        ],
      },
    ];
  }

  private renderAccent(setting: Setting) {
    const s = this.plugin.settings;
    setting
      .addColorPicker((c) =>
        c.setValue(s.accent || "#7c5cff").onChange(async (v) => {
          s.accent = v;
          await this.plugin.saveSettings();
        }),
      )
      .addExtraButton((b) =>
        b
          .setIcon("rotate-ccw")
          .setTooltip(t("set.accentReset"))
          .onClick(async () => {
            s.accent = "";
            await this.plugin.saveSettings();
            this.update();
          }),
      );
  }

  private async downloadMissing() {
    if (!navigator.onLine) {
      new Notice(t("notice.needConnection"));
      return;
    }
    const todo = this.plugin.cards.filter((c) => (c.image && !c.imageLocal) || (c.favicon && !c.faviconLocal));
    new Notice(t("notice.downloadingImages", { n: todo.length }));
    for (const c of todo) await this.plugin.cacheAssets(c);
    await this.plugin.persist();
    new Notice(t("notice.done"));
  }

  private async exportNote() {
    const groups = new Map<string, string[]>();
    for (const c of this.plugin.cards) {
      const keys = c.tags.length ? c.tags : [t("set.untagged")];
      for (const k of keys) {
        const lines = groups.get(k) ?? [];
        lines.push(`- [${c.title.replace(/[[\]]/g, "")}](${c.url})${c.description ? ` — ${c.description}` : ""}`);
        groups.set(k, lines);
      }
    }
    let md = `# Ancla\n\n`;
    for (const [k, lines] of [...groups].sort()) md += `## ${k}\n${lines.join("\n")}\n\n`;
    const path = `Ancla/Export ${new Date().toISOString().slice(0, 10)}.md`;
    await this.plugin.ensureFolder("Ancla");
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) await this.app.vault.process(existing, () => md);
    else await this.app.vault.create(path, md);
    new Notice(t("notice.exported", { path }));
  }
}

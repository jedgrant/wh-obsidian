import { ItemView, WorkspaceLeaf } from "obsidian";
import { createRoot, type Root } from "react-dom/client";
import React from "react";
import { App as WHApp } from "../App";

export const VIEW_TYPE = "writing-habit-sidebar";

export class ObsidianSidebarView extends ItemView {
  private root: Root | null = null;
  private shadowHost: HTMLDivElement | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Writing Habit";
  }

  getIcon(): string {
    return "pen-line";
  }

  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass("writing-habit-sidebar");

    // Render inside a Shadow DOM so Obsidian's global CSS cannot leak in.
    // The Figtree font comes from styles.css, which Obsidian loads.
    this.shadowHost = container.createDiv({ cls: "writing-habit-shadow-host" });

    const shadow = this.shadowHost.attachShadow({ mode: "open" });

    // transform:translateZ(0) creates a new containing block for position:fixed
    // children. Without it, MUI backdrops (position:fixed) would cover the full
    // viewport, escaping the sidebar and blocking Obsidian's UI. With it, all
    // MUI dialogs/menus/popovers (disablePortal:true in theme) are contained
    // within the sidebar panel.
    // styles.css does not reach inside the shadow root, so the mount point's
    // class is defined in a stylesheet adopted by the shadow root itself.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(".writing-habit-mount { height: 100%; transform: translateZ(0); overflow: hidden; }");
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
    const mountPoint = createDiv({ cls: "writing-habit-mount" });
    shadow.appendChild(mountPoint);

    this.root = createRoot(mountPoint);
    this.root.render(
      React.createElement(WHApp, { obsidianApp: this.app, shadowRoot: shadow })
    );
  }

  async onClose(): Promise<void> {
    this.root?.unmount();
    this.root = null;
    this.shadowHost = null;
  }
}

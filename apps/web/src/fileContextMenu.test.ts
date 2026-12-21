import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

import { useFileContextMenu } from "./fileContextMenu";
import type { RemoteOpenResolution } from "./remoteOpen";

const state = vi.hoisted(() => ({
  openTab: vi.fn(),
  assign: vi.fn(),
  allowed: true,
  config: {
    settings: { customEditors: [] as { name: string; template: string; fileTemplate?: string }[] },
    availableEditors: ["cursor", "file-manager"],
    shellRevealInFileManager: true,
    shellRevealInFileManagerKind: "files",
    environment: { platform: { os: "linux" } },
  },
  remoteOpen: { state: { mode: "local-exec" }, isResolved: true } as RemoteOpenResolution,
  openInEditor: vi.fn(async () => ({ _tag: "Success" })),
  openRemoteEditorUrl: vi.fn(async (_url: string) => true),
}));

vi.mock("@effect/atom-react", () => ({
  useAtomValue: (_atom: unknown, select: (config: typeof state.config) => unknown) =>
    select(state.config),
}));
vi.mock("gt-react", async (importOriginal) => {
  const gt = await importOriginal<typeof import("gt-react")>();
  return { ...gt, useMessages: () => gt.mSource };
});
vi.mock(import("./state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => state.allowed,
  readEnvironmentScope: () => state.allowed,
}));
vi.mock("./components/files/useFileCopy", () => ({ useFileCopy: () => null }));
vi.mock("./lib/ownerWindow", () => ({
  useOwnerWindow: () => ({ open: state.openTab, location: { assign: state.assign } }),
}));
vi.mock("./editorMenuIcons", () => ({
  useEditorMenuIcons: (editors: readonly string[]) =>
    new Map(editors.includes("custom-editor") ? [["custom-editor", "custom.png"]] : []),
}));
vi.mock("./state/use-atom-command", () => ({ useAtomCommand: () => state.openInEditor }));
vi.mock(import("./remoteOpen"), async (original) => ({
  ...(await original()),
  useRemoteOpenResolution: () => state.remoteOpen,
  useRemoteCapableEditors: () => ["vscode"],
  openRemoteEditorUrl: state.openRemoteEditorUrl,
}));

const BASE_TARGET = {
  environmentId: EnvironmentId.make("environment-local"),
  filePath: "src/index.ts",
  workspaceRoot: "/workspace/project",
};

describe("useFileContextMenu", () => {
  it.each<[string, RemoteOpenResolution]>([
    ["remote-unavailable", { state: { mode: "remote-unavailable" }, isResolved: true }],
    ["unresolved", { state: { mode: "local-exec" }, isResolved: false }],
  ])("offers no open actions when remote open is %s", async (_mode, resolution) => {
    state.remoteOpen = resolution;
    state.openInEditor.mockClear();
    const menu = useFileContextMenu(BASE_TARGET.environmentId);

    expect(menu.buildItems(BASE_TARGET)).toEqual([]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("editor:vscode", BASE_TARGET);
    expect(state.openInEditor).not.toHaveBeenCalled();
  });

  it("opens files over SSH remote links instead of on the server host", async () => {
    state.remoteOpen = {
      state: { mode: "remote-links", host: { kind: "ssh-alias", host: "box", username: "me" } },
      isResolved: true,
    };
    state.openInEditor.mockClear();
    state.openRemoteEditorUrl.mockClear();
    const menu = useFileContextMenu(BASE_TARGET.environmentId);

    expect(menu.buildItems(BASE_TARGET)).toEqual([
      {
        id: "open-with",
        label: "Open with",
        children: [{ id: "editor:vscode", label: "VS Code" }],
      },
    ]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("editor:vscode", BASE_TARGET);
    await menu.activate("editor:vscode", { ...BASE_TARGET, filePath: "src", isDirectory: true });
    expect(state.openInEditor).not.toHaveBeenCalled();
    expect(state.openRemoteEditorUrl.mock.calls).toEqual([
      ["vscode://vscode-remote/ssh-remote+me%40box/workspace/project/src/index.ts:1:1"],
      ["vscode://vscode-remote/ssh-remote+me%40box/workspace/project/src?windowId=_blank"],
    ]);
  });

  it("opens files on the server host when remote open is local-exec", async () => {
    state.remoteOpen = { state: { mode: "local-exec" }, isResolved: true };
    state.openInEditor.mockClear();
    const menu = useFileContextMenu(BASE_TARGET.environmentId);

    expect(menu.buildItems(BASE_TARGET).map((item) => item.id)).toEqual([
      "open",
      "reveal-in-folder",
      "open-with",
    ]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("editor:cursor", { ...BASE_TARGET, filePath: "report.txt:12" });
    expect(state.openInEditor.mock.calls).toEqual([
      [
        {
          environmentId: BASE_TARGET.environmentId,
          input: { cwd: "/workspace/project/src/index.ts", editor: "file-manager", position: {} },
        },
      ],
      [
        {
          environmentId: BASE_TARGET.environmentId,
          input: { cwd: "/workspace/project/report.txt:12", editor: "cursor", position: {} },
        },
      ],
    ]);
  });

  it("keeps path separators for editor file links and escapes Obsidian query values", async () => {
    state.config.settings.customEditors = [
      {
        name: "Code",
        template: "vscode://file/{root}",
        fileTemplate: "vscode://file/{filePath}:{line}:{column}",
      },
      {
        name: "Notes",
        template: "obsidian://open?path={root}",
        fileTemplate: "obsidian://open?path={filePath}",
      },
    ];
    const menu = useFileContextMenu(BASE_TARGET.environmentId);
    const target = { ...BASE_TARGET, workspaceRoot: "/work & notes", filePath: "a #1.md" };
    await menu.activate("editor:custom:0", target);
    await menu.activate("editor:custom:1", target);
    expect(state.assign.mock.calls).toEqual([
      ["vscode://file/work%20%26%20notes/a%20%231.md:1:1"],
      ["obsidian://open?path=%2Fwork%20%26%20notes%2Fa%20%231.md"],
    ]);
    state.config.settings.customEditors = [];
  });

  it("uses only explicit file templates without SSH and rechecks access", async () => {
    state.remoteOpen = { state: { mode: "remote-unavailable" }, isResolved: true };
    state.config.settings.customEditors = [
      { name: "Folders", template: "https://example.com/folder/{root}" },
      {
        name: "Code",
        template: "https://example.com/?folder={root}",
        fileTemplate:
          "https://files.example.com/open?document={filePath}&root={root}&mode=edit&pos={line}:{column}",
      },
    ];
    const menu = useFileContextMenu(BASE_TARGET.environmentId);
    const target = {
      ...BASE_TARGET,
      workspaceRoot: "/worktrees/feat & fix",
      filePath: "src/a #1%.ts",
    };
    expect(menu.buildItems(target)).toEqual([
      {
        id: "open-with",
        label: "Open with",
        children: [
          { id: "editor:custom:1", label: "Code · files.example.com", iconImage: "custom.png" },
        ],
      },
    ]);
    expect(menu.buildItems({ ...target, isDirectory: true })[0]?.children).toContainEqual({
      id: "editor:custom:1",
      label: "Code · example.com",
      iconImage: "custom.png",
    });
    await menu.activate("editor:custom:1", target);
    expect(state.openTab).toHaveBeenCalledWith(
      "https://files.example.com/open?document=%2Fworktrees%2Ffeat%20%26%20fix%2Fsrc%2Fa%20%231%25.ts&root=%2Fworktrees%2Ffeat%20%26%20fix&mode=edit&pos=1:1",
      "_blank",
      "noopener,noreferrer",
    );
    await menu.activate("editor:custom:0", target);
    state.allowed = false;
    await menu.activate("editor:custom:1", target);
    expect(state.openTab).toHaveBeenCalledTimes(1);
    expect(useFileContextMenu(target.environmentId).buildItems(target)).toEqual([]);
    state.allowed = true;
    state.config.settings.customEditors = [];
  });
});

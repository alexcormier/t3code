import { useAtomValue } from "@effect/atom-react";
import { customEditorUrl, customFileEditors } from "@t3tools/client-runtime/custom-editors";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { openCustomEditorUrl } from "../../remoteOpen";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";

export function useCustomEditors(
  environmentId: EnvironmentId,
  root: string | null,
  nativeAvailable: boolean,
  filePath?: string,
  getFilePosition?: () => { line: number; column: number },
) {
  const view = useOwnerWindow();
  const configured = useAtomValue(
    serverEnvironment.settingsValueAtom(environmentId),
    (settings) => settings?.customEditors,
  );
  const allowed = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const [selected, select] = useLocalStorage(
    `t3code:${filePath ? "file" : "folder"}-editor:${environmentId}`,
    "",
    Schema.String,
  );
  const editors =
    !allowed || !configured
      ? []
      : filePath
        ? customFileEditors(configured, root)
        : root
          ? configured
          : [];
  const preferred =
    editors.find((editor) => editor.template === selected) ??
    (nativeAvailable ? undefined : editors[0]);

  function open(template: string) {
    const url = customEditorUrl(
      template,
      root,
      readEnvironmentScope(environmentId, AuthOrchestrationOperateScope),
      filePath,
      template.includes("{line}") || template.includes("{column}")
        ? getFilePosition?.()
        : undefined,
    );
    if (!url) return;
    openCustomEditorUrl(view, url);
    select(template);
  }
  return { editors, preferred, open, select };
}

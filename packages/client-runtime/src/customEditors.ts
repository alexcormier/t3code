import { isExternalAppProtocol } from "@t3tools/contracts/editor";
import { CustomEditors, isCustomEditorTemplate } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";

export function customEditorDestination(template: string) {
  const url = new URL(template);
  if (!isExternalAppProtocol(url.protocol)) return url.host;
  return url.host ? url.protocol + "//" + url.host : url.protocol;
}

export function customEditorUrl(
  template: string,
  root: string | null | undefined,
  canOperate: boolean,
  filePath?: string,
  position?: { line: number; column: number },
) {
  if (!canOperate || (!root && template.includes("{root}"))) return undefined;
  if (!isCustomEditorTemplate(template, filePath ? "file" : "folder")) return undefined;
  const appLink = isExternalAppProtocol(new URL(template).protocol);
  function insertPath(input: string, token: string, path: string) {
    if (appLink && input.split(/[?#]/, 1)[0]?.includes("/" + token)) {
      const normalized = path.replaceAll("\\", "/").replace(/^\//, "");
      const encoded = normalized
        .split("/")
        .map(encodeURIComponent)
        .join("/")
        .replace(/^([a-z])%3A\//i, "$1:/");
      return input.replace("/" + token, "/" + encoded);
    }
    return input.replace(token, encodeURIComponent(path));
  }
  const url = root ? insertPath(template, "{root}", root) : template;
  if (!filePath) return url;
  return insertPath(url, "{filePath}", filePath)
    .replace("{line}", String(position?.line ?? 1))
    .replace("{column}", String(position?.column ?? 1));
}

export function customFileEditors(editors: typeof CustomEditors.Type, root: string | null) {
  return editors.flatMap(({ name, fileTemplate }) =>
    fileTemplate && (root || !fileTemplate.includes("{root}"))
      ? [{ name, template: fileTemplate }]
      : [],
  );
}

const isCustomEditors = Schema.is(CustomEditors);
export const CUSTOM_EDITOR_EXAMPLE =
  "Code https://example.com/folder/{root} https://example.com/open?folder={root}&file={filePath}";

export function addCustomEditor(
  editors: typeof CustomEditors.Type,
  name: string,
  template: string,
  fileTemplate = "",
) {
  const next = [
    ...editors,
    {
      name: name.trim(),
      template: template.trim(),
      ...(fileTemplate.trim() && { fileTemplate: fileTemplate.trim() }),
    },
  ];
  return isCustomEditors(next) ? next : undefined;
}

export function addCustomEditorLine(editors: typeof CustomEditors.Type, line: string) {
  const parts = line.trim().split(/\s+/);
  const firstUrl = parts.findIndex((part) => /^[a-z][a-z0-9+.-]*:/i.test(part));
  if (firstUrl < 1 || parts.length > firstUrl + 2) return undefined;
  return addCustomEditor(
    editors,
    parts.slice(0, firstUrl).join(" "),
    parts[firstUrl]!,
    parts[firstUrl + 1],
  );
}

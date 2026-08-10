/** 新建文档文件名规范化：去非法字符、补 .md、空则回退默认名 */
import { tt } from "../i18n";
export function normalizeNewFileName(raw: string): string {
  let name = raw.trim().replace(/[\\/:*?"<>|]/g, "-");
  name = name.replace(/^\.+/, "").replace(/\.+$/, "").trim();
  if (!name) name = tt("common.untitledDoc");
  if (!/\.md$/i.test(name)) name += ".md";
  return name;
}

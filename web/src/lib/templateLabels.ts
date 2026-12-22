import type { TemplateUnitMeta } from "../sync/api";

// The API stores this support reference and type on the note templates that ship
// with the app (api/src/templateSync.ts BUILTIN_TEMPLATES). They are stored
// values and group keys, so only the labels shown on screen are translated.
const BUILTIN_SUPPORT_REF = "(built-in)";
const BUILTIN_TYPE = "quick-fill";

export function templateSupportLabel(supportRef: string, t: (key: string) => string): string {
  return supportRef === BUILTIN_SUPPORT_REF ? t("templates.builtIn") : supportRef;
}

export function templateTypeLabel(type: string, t: (key: string) => string): string {
  return type === BUILTIN_TYPE ? t("templates.quickFill") : type;
}

// Search on the Templates screens: the stored values and the labels shown for them.
export function templateMatches(
  u: Pick<TemplateUnitMeta, "template_id" | "support_ref" | "type">,
  query: string,
  t: (key: string) => string,
): boolean {
  const q = query.toLowerCase();
  const type = u.type ?? "";
  return [u.template_id, u.support_ref, templateSupportLabel(u.support_ref, t), type, templateTypeLabel(type, t)].some(
    (s) => s.toLowerCase().includes(q),
  );
}

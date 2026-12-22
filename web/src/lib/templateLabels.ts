// The API stores this support reference on the note templates that ship with
// the app (api/src/templateSync.ts BUILTIN_TEMPLATES). It is a stored value and
// a group key, so only the label shown on screen is translated.
const BUILTIN_SUPPORT_REF = "(built-in)";

export function templateSupportLabel(supportRef: string, t: (key: string) => string): string {
  return supportRef === BUILTIN_SUPPORT_REF ? t("templates.builtIn") : supportRef;
}

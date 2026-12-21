// Shared by seed.setup.ts and capture.spec.ts: which seeded workspace each
// guide language is captured from, and which book was imported into it.
// The default dev config (api/wrangler.toml WORKSPACES) has two workspaces.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const GUIDE_BOOK = "OBA";

export interface GuideWorkspace {
  slug: string;
  // Project preset applied through PUT /api/project-config (the call the Setup
  // wizard's Apply makes). Both presets are translation-mode projects.
  preset: string;
  // true: pull English from the project's translationSource (unfoldingWord)
  // into an English gateway-language project. false: load the org's own repos.
  translateFromSource: boolean;
}

export const WORKSPACES: Record<string, GuideWorkspace> = {
  // English gateway-language project (BibleEditorMLTest org, repos are empty).
  en: { slug: "mltest", preset: "en-bible-editor-ml-test", translateFromSource: true },
  // BSOJ: translating from unfoldingWord English into Arabic (ar_avd / ar_nav).
  ar: { slug: "bsoj", preset: "ar-bsoj", translateFromSource: false },
};

export function workspaceFor(lang: string): GuideWorkspace {
  const ws = WORKSPACES[lang];
  if (!ws) throw new Error(`No guide workspace for language "${lang}": add one to WORKSPACES in tests/guide/target.ts`);
  return ws;
}

// Arabic text for the bsoj notes. BSOJ's published ar_tn still holds the English
// text for OBA, so the import alone gives English drafts. The text is the
// translate pipeline's recorded OBA run (machine translation, not reviewed), which
// has the same note IDs as the import.
export function arabicNotes(): { ref: string; id: string; note: string }[] {
  const file = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../api/test-fixtures/translate/dry-run-ar-OBA/tn_OBA.tsv",
  );
  const [, ...lines] = readFileSync(file, "utf8").trimEnd().split("\n");
  return lines.map((line) => {
    const cols = line.split("\t");
    return { ref: cols[0], id: cols[1], note: cols[6] };
  });
}

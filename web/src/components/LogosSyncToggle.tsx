import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Stack,
  Tooltip,
} from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { useTranslation } from "react-i18next";

// USFM 3-letter code (lowercase) → Logos Bible abbreviation.
// Matches the table from the upstream Logos-sync bookmarklet.
const LOGOS_MAP: Record<string, string> = {
  gen: "Ge", exo: "Ex", lev: "Le", num: "Nu", deu: "Dt",
  jos: "Jos", jdg: "Jdg", rut: "Ru",
  "1sa": "1Sa", "2sa": "2Sa", "1ki": "1Ki", "2ki": "2Ki",
  "1ch": "1Ch", "2ch": "2Ch",
  ezr: "Ezr", neh: "Ne", est: "Es",
  job: "Job", psa: "Ps", pro: "Pr", ecc: "Ec", sng: "So",
  isa: "Is", jer: "Je", lam: "La", ezk: "Eze", dan: "Da",
  hos: "Ho", jol: "Joe", amo: "Am", oba: "Ob", jon: "Jon",
  mic: "Mic", nam: "Na", hab: "Hab", zep: "Zep", hag: "Hag",
  zec: "Zec", mal: "Mal",
  mat: "Mt", mrk: "Mk", luk: "Lk", jhn: "Jn", act: "Ac",
  rom: "Ro", "1co": "1Co", "2co": "2Co", gal: "Ga", eph: "Eph",
  php: "Php", col: "Col", "1th": "1Th", "2th": "2Th",
  "1ti": "1Ti", "2ti": "2Ti", tit: "Ti", phm: "Phm",
  heb: "Heb", jas: "Jas", "1pe": "1Pe", "2pe": "2Pe",
  "1jn": "1Jn", "2jn": "2Jn", "3jn": "3Jn", jud: "Jude", rev: "Re",
};

function toLogosAbbr(book: string): string {
  const key = book.toLowerCase();
  return LOGOS_MAP[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

function fireLogos(book: string, chapter: number, verse: number) {
  if (chapter <= 0 || verse <= 0) return;
  const abbr = toLogosAbbr(book);
  window.location.href = `logosref:Bible.${abbr}${chapter}.${verse}`;
}

const STORAGE_KEY = "be:logosSyncEnabled";
const WARNING_HIDDEN_KEY = "be:logosSyncWarningHidden";
const LOGOS_HIDDEN_KEY = "be:logosHidden";

// Visibility now lives one level up (the TopBar "More ▸ View" menu, per the
// top-bar redesign) instead of the widget's own kebab menu. Default is
// OFF/hidden for anyone who's never touched the setting — only an explicit
// "false" (the user turned it on) shows the widget by default. Existing
// installs that had explicitly hidden or shown it keep that choice.
function readLogosVisible(): boolean {
  try {
    return localStorage.getItem(LOGOS_HIDDEN_KEY) === "false";
  } catch {
    return false;
  }
}

// Shared by the TopBar's View-menu toggle and this widget's own mount guard
// so both reflect the same persisted flag without a context provider.
export function useLogosSyncVisible(): [boolean, (next: boolean) => void] {
  const [visible, setVisibleState] = useState<boolean>(readLogosVisible);
  const setVisible = (next: boolean) => {
    setVisibleState(next);
    try {
      localStorage.setItem(LOGOS_HIDDEN_KEY, String(!next));
    } catch {
      /* quota or private mode — soft fail */
    }
  };
  return [visible, setVisible];
}

interface Props {
  book: string;
  chapter: number;
  verse: number;
  // Drops the visible "auto-follow" label where the bar is short of room; the
  // checkbox keeps it as its accessible name.
  compact?: boolean;
}

export function LogosSyncToggle({ book, chapter, verse, compact = false }: Props) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [warnOpen, setWarnOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  // Debounced auto-follow when enabled. Custom-scheme navigation hands off
  // to the OS — the page itself does not navigate. Note: Logos has no
  // no-focus mode, so each fire raises its window. The parent only mounts
  // this component when the widget is visible (see useLogosSyncVisible), so
  // no separate "hidden" guard is needed here.
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => fireLogos(book, chapter, verse), 400);
    return () => window.clearTimeout(timer);
  }, [enabled, book, chapter, verse]);

  const persistEnabled = (v: boolean) => {
    setEnabled(v);
    try {
      localStorage.setItem(STORAGE_KEY, String(v));
    } catch {
      /* ignore */
    }
  };

  const handleCheckboxChange = (next: boolean) => {
    if (!next) {
      persistEnabled(false);
      return;
    }
    let hidden = false;
    try {
      hidden = localStorage.getItem(WARNING_HIDDEN_KEY) === "true";
    } catch {
      /* ignore */
    }
    if (hidden) {
      persistEnabled(true);
      return;
    }
    setDontShowAgain(false);
    setWarnOpen(true);
  };

  const handleConfirm = () => {
    if (dontShowAgain) {
      try {
        localStorage.setItem(WARNING_HIDDEN_KEY, "true");
      } catch {
        /* ignore */
      }
    }
    persistEnabled(true);
    setWarnOpen(false);
  };

  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={0.25}
      sx={{
        px: 1,
        py: 0.25,
        flexShrink: 0,
        border: "1px solid",
        borderColor: "divider",
        borderRadius: 1,
        bgcolor: "background.paper",
      }}
    >
      <Box
        component="span"
        sx={{
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: 0.5,
          textTransform: "uppercase",
          color: "text.secondary",
          mr: 0.5,
        }}
      >
        Logos
      </Box>
      <Tooltip title={t("logos.openVerse")}>
        <IconButton size="small" onClick={() => fireLogos(book, chapter, verse)}>
          <OpenInNewIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title={t("logos.autoFollowTooltip")}>
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={enabled || warnOpen}
              inputProps={{ "aria-label": t("logos.autoFollow") }}
              onChange={(e) => handleCheckboxChange(e.target.checked)}
            />
          }
          label={compact ? "" : t("logos.autoFollow")}
          sx={{
            mr: 0,
            "& .MuiFormControlLabel-label": { fontSize: 13 },
          }}
        />
      </Tooltip>
      <Dialog open={warnOpen} onClose={() => setWarnOpen(false)}>
        <DialogTitle>{t("logos.enableTitle")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("logos.enableBody")}</DialogContentText>
          <FormControlLabel
            sx={{ mt: 2 }}
            control={
              <Checkbox
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
              />
            }
            label={t("logos.dontShowAgain")}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setWarnOpen(false)}>{t("common.cancel")}</Button>
          <Button onClick={handleConfirm} variant="contained">
            {t("logos.ok")}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

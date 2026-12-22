// Topbar "issues to clean up" indicator. When the current book has DCS-
// validation findings that need a human decision (the lint "flag" bucket),
// a quiet warning chip shows the count; clicking it opens a menu of each
// issue with a "go to" affordance that navigates straight to the ref (and,
// for TN findings, activates the offending note). Hidden entirely when the
// book is clean — it's a nudge, not a permanent fixture.

import { useState } from "react";
import {
  Box,
  Chip,
  Divider,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import ReportProblemOutlinedIcon from "@mui/icons-material/ReportProblemOutlined";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useTranslation } from "react-i18next";
import type { BookLintIssue } from "../sync/api";
import { lintCheckText, lintMessageText } from "../lib/lintText";

// Kindle warning accent (#E59D33 from CLAUDE.md brand palette), matching the
// other "needs attention" chips (VersionIndicator's update nudge, the
// SyncStatusBar transient chips).
const flagAccentSx = {
  color: "#E59D33",
  borderColor: "#E59D33",
  "& .MuiChip-icon": { color: "#E59D33" },
} as const;

interface Props {
  book: string;
  flagIssues: BookLintIssue[];
  flagCount: number;
  escalateCount: number;
  /** Navigate to (and, for TN issues, activate) the offending row. */
  onGoToIssue: (issue: BookLintIssue) => void;
  /**
   * "chip" (default) — the original standalone top-bar pill. "row" — a
   * full-width link row for embedding inside another menu/popover (the
   * merged Status indicator's "Lint" line).
   */
  variant?: "chip" | "row";
}

export function BookLintIndicator({
  book,
  flagIssues,
  flagCount,
  escalateCount,
  onGoToIssue,
  variant = "chip",
}: Props) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  // Arrow icons don't mirror on their own in a right-to-left interface.
  const chevronFlip = theme.direction === "rtl" ? { transform: "scaleX(-1)" } : undefined;
  // The trigger element, held in state (callback ref) so the Menu can anchor
  // on it without reading a ref during render.
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);

  // Nothing to clean up — stay out of the way.
  if (flagCount <= 0) return null;

  const integrity = escalateCount > 0 ? t("topbar.lint.integrity", { n: escalateCount }) : "";
  const tooltip = t("topbar.lint.tooltip", {
    count: flagCount,
    book,
    integrity: integrity && ` (+${integrity})`,
  });

  const trigger =
    variant === "row" ? (
      <Box
        ref={setAnchorEl}
        component="button"
        onClick={() => setOpen(true)}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1.25,
          width: "100%",
          border: "none",
          background: "transparent",
          textAlign: "left",
          cursor: "pointer",
          font: "inherit",
          color: "inherit",
          px: 1.75,
          py: 1,
        }}
      >
        <ReportProblemOutlinedIcon sx={{ fontSize: 18, color: "warning.main" }} />
        <Typography variant="body2" sx={{ flex: 1 }}>
          {t("topbar.status.issuesToCleanUp", { book, count: flagCount })}
        </Typography>
        <ChevronRightIcon sx={{ fontSize: 18, color: "text.disabled", ...chevronFlip }} />
      </Box>
    ) : (
      <Box ref={setAnchorEl} component="span" sx={{ display: "inline-flex" }}>
        <Tooltip title={tooltip}>
          <Chip
            icon={<ReportProblemOutlinedIcon />}
            label={flagCount}
            size="small"
            variant="outlined"
            clickable
            onClick={() => setOpen(true)}
            sx={flagAccentSx}
          />
        </Tooltip>
      </Box>
    );

  return (
    <>
      {trigger}
      <Menu
        anchorEl={anchorEl}
        open={open}
        onClose={() => setOpen(false)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { sx: { maxWidth: 420 } } }}
      >
        <Box sx={{ px: 2, py: 1 }}>
          <Typography variant="subtitle2">{t("topbar.lint.menuTitle", { book })}</Typography>
          <Typography variant="caption" color="text.secondary">
            {t("topbar.lint.needDecision", { count: flagCount })}
            {integrity && ` · ${integrity}`}
          </Typography>
        </Box>
        <Divider />
        {flagIssues.map((issue, i) => (
          <MenuItem
            key={`${issue.resource}-${issue.ref}-${issue.rowId ?? ""}-${i}`}
            onClick={() => {
              setOpen(false);
              onGoToIssue(issue);
            }}
            sx={{ alignItems: "flex-start", whiteSpace: "normal", py: 1 }}
          >
            <ListItemText
              primary={
                <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
                  <Typography
                    variant="body2"
                    sx={{ fontFamily: "monospace", fontWeight: 600, whiteSpace: "nowrap" }}
                  >
                    <bdi dir="ltr">{issue.ref}</bdi>
                  </Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ textTransform: "uppercase" }}
                  >
                    {issue.resource}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    <bdi {...lintCheckText(issue, i18n)} />
                  </Typography>
                </Box>
              }
              secondary={
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  <bdi {...lintMessageText(issue, i18n)} />
                </Typography>
              }
            />
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

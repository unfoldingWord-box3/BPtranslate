import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Autocomplete, Chip, TextField, Popper, useTheme, type PopperProps } from "@mui/material";
import { isolate } from "./DraftMissingTemplatesButton";

interface Props {
  value: string | null;
  options: string[];
  /** Example id prefixes ("figs-, translate-, …"), shown left to right. */
  placeholder?: string;
  display?: (value: string | null) => string;
  size?: "small" | "medium";
  color?: "primary" | "default";
  variant?: "filled" | "outlined";
  // When false, the editor can only pick a value from `options` (no free text).
  // Defaults to true so callers keep the freeSolo behaviour unless they opt out.
  freeSolo?: boolean;
  onChange: (value: string | null) => void;
}

// Show a short-form chip; click to open a dropdown of catalog options with
// typeahead. `display` lets each caller shorten the long value (e.g. drop
// the `rc://*/ta/man/translate/` prefix). `freeSolo` so editors can enter
// values that aren't in the catalog yet.

function FixedWidthPopper(props: PopperProps) {
  return <Popper {...props} style={{ width: 300, zIndex: 1500 }} placement="bottom-start" />;
}

export function CatalogPicker({
  value,
  options,
  placeholder,
  display,
  size = "small",
  color = "default",
  variant = "outlined",
  freeSolo = true,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const { direction } = useTheme();
  const [open, setOpen] = useState(false);
  const shown = display ? display(value) : (value ?? "—");
  // With freeSolo off, MUI requires the current value to be one of the options
  // or it warns and drops it. Inject a legacy off-list value so the row's
  // existing selection still shows (and can be re-picked) without widening the
  // catalog for everyone.
  const effectiveOptions =
    freeSolo || !value || options.includes(value) ? options : [value, ...options];
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Pressing × inside MUI's Autocomplete fires onChange(clear) AND can
  // synchronously trigger onClose(blur) as the button activation
  // briefly moves focus. We mute the next onClose for ~150 ms after a
  // clear so the dropdown stays mounted and the input keeps focus,
  // ready for the user to type a replacement.
  const justClearedRef = useRef(false);

  if (!open) {
    return (
      <Chip
        // The value is an article id, left to right in every interface: $abc
        // would show as abc$. With no value this is a translated prompt.
        label={value ? <bdi dir="ltr">{shown}</bdi> : shown}
        size={size}
        variant={variant}
        color={color}
        onClick={() => setOpen(true)}
        // minWidth: 0 + maxWidth so the chip shrinks inside a constrained
        // grid/flex cell and ellipsis-truncates the label instead of pushing
        // neighbouring controls (e.g. the save button) off the row.
        sx={{ cursor: "pointer", fontFamily: "monospace", fontSize: 11, height: 22, minWidth: 0, maxWidth: "100%" }}
      />
    );
  }

  return (
    <Autocomplete<string, false, false, boolean>
      open
      freeSolo={freeSolo}
      autoFocus
      // null (not "") is MUI's canonical "no selection": with freeSolo off an
      // empty-string value isn't in `options` and triggers a console warning.
      value={value ?? null}
      options={effectiveOptions}
      PopperComponent={FixedWidthPopper}
      size="small"
      noOptionsText={t("dialogs.catalogPicker.noOptions")}
      filterOptions={(opts, state) => {
        const q = state.inputValue.toLowerCase().trim();
        if (!q) return opts.slice(0, 50);
        return opts.filter((o) => o.toLowerCase().includes(q)).slice(0, 50);
      }}
      getOptionLabel={(opt) => {
        const str = typeof opt === "string" ? opt : "";
        if (!str) return "";
        return display ? display(str) : str;
      }}
      renderOption={(props, opt) => (
        <li {...props} style={{ fontFamily: "monospace", fontSize: 12 }}>
          <bdi dir="ltr">{display ? display(opt) : opt}</bdi>
        </li>
      )}
      onChange={(_e, next, reason) => {
        const val = typeof next === "string" ? next : null;
        onChange(val);
        if (reason === "clear") {
          // Stay open, eat the next blur-driven close, and grab focus
          // back so the user can type a replacement immediately.
          justClearedRef.current = true;
          setTimeout(() => {
            justClearedRef.current = false;
          }, 150);
          // The clear button takes focus for a tick on click; bounce it
          // back to the input. requestAnimationFrame queues us after
          // MUI's internal focus handling completes.
          requestAnimationFrame(() => inputRef.current?.focus());
          return;
        }
        if (val !== null) setOpen(false);
      }}
      onClose={(_e, reason) => {
        if (justClearedRef.current) return;
        if (reason === "blur" || reason === "escape" || reason === "selectOption") {
          setOpen(false);
        }
      }}
      sx={{ minWidth: 260, display: "inline-flex" }}
      renderInput={(params) => (
        <TextField
          {...params}
          inputRef={inputRef}
          // Left to right while it holds an id, on the side the interface
          // starts from. Empty, it follows the interface.
          inputProps={{
            ...params.inputProps,
            dir: params.inputProps.value ? "ltr" : undefined,
            style: { textAlign: direction === "rtl" ? "right" : "left" },
          }}
          autoFocus
          placeholder={placeholder ? isolate(placeholder) : t("dialogs.catalogPicker.typeToFilter")}
          variant="outlined"
          size="small"
        />
      )}
    />
  );
}

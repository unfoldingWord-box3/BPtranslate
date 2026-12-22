import { useLayoutEffect, useState } from "react";

/**
 * Closes a menu when the element it hangs from leaves the page. Narrowing the
 * window moves some buttons into another menu, and a menu left open on a
 * removed button jumps to the corner of the window (#988, #990). The check runs
 * after each render of the calling component, so that component must render
 * when the button goes.
 *
 * Returns the menu's `transitionDuration`: 0 for that close, which would
 * otherwise fade out in the corner (#991), and MUI's default for any other.
 */
export function useCloseWithAnchor(anchorEl: HTMLElement | null, close: () => void): 0 | "auto" {
  const [anchorLeft, setAnchorLeft] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs after every commit on purpose: nothing tells React that the element left. It settles at once, since setting the same value does not render again.
  useLayoutEffect(() => {
    if (!anchorEl) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- whether the element is still on the page is known only after commit.
    setAnchorLeft(!anchorEl.isConnected);
    if (!anchorEl.isConnected) close();
  });
  return anchorLeft && !anchorEl ? 0 : "auto";
}

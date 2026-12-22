import { useLayoutEffect } from "react";

/**
 * Closes a menu when the element it hangs from leaves the page. Narrowing the
 * window moves some buttons into another menu, and a menu left open on a
 * removed button jumps to the corner of the window (#988, #990). The check runs
 * after each render of the calling component, so that component must render
 * when the button goes.
 */
export function useCloseWithAnchor(anchorEl: HTMLElement | null, close: () => void) {
  useLayoutEffect(() => {
    if (anchorEl && !anchorEl.isConnected) close();
  });
}

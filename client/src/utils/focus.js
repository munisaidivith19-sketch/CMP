/**
 * Callback ref that focuses an element once, when it mounts — what the
 * autoFocus prop did. Used only where moving focus is the point of the
 * screen: a scanner types into the gate-code box, or the user has just opened
 * a search box or dialog. A module-level function keeps the same identity
 * across renders, so React does not call it (and refocus) on every render.
 */
export const focusOnMount = (el) => {
  el?.focus();
};

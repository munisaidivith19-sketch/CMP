/**
 * Small string checks that run in linear time on any input. They replace
 * regular expressions that backtrack badly on crafted input (SonarQube
 * javascript:S8786) and give exactly the same results. Kept in step with
 * server/src/utils/strings.js, where the equivalence is tested.
 */

/**
 * Same result as `/^\S+@\S+\.\S+$/.test(s)`: no whitespace, and some "@" with
 * at least one character before it, then a "." with at least one character
 * between them and at least one after it.
 */
export function isLooseEmail(s) {
  const str = String(s);
  if (/\s/.test(str)) return false;
  const at = str.indexOf('@', 1);
  if (at === -1) return false;
  const dot = str.lastIndexOf('.', str.length - 2);
  return dot > at + 1;
}

/** `s.replace(/^c+|c+$/g, '')` for one character `c`. */
export function trimChar(s, ch) {
  const str = String(s);
  let start = 0;
  let end = str.length;
  while (start < end && str[start] === ch) start += 1;
  while (end > start && str[end - 1] === ch) end -= 1;
  return str.slice(start, end);
}

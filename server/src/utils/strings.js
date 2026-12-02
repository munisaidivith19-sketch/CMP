/**
 * Small string checks that run in linear time on any input.
 *
 * They replace regular expressions that backtrack badly on crafted input
 * (SonarQube javascript:S8786): `/\/+$/` costs O(n²) on a long run of "/"
 * that does not end the string, and `/^\S+@\S+\.\S+$/` took over a minute
 * on 10 KB of "@.@.@.". Results are identical to the old expressions.
 */

/** `s.replace(/\/+$/, '')` without the quadratic backtracking. */
export function trimTrailingSlashes(s) {
  const str = String(s);
  let end = str.length;
  while (end > 0 && str.codePointAt(end - 1) === 47) end -= 1;
  return end === str.length ? str : str.slice(0, end);
}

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

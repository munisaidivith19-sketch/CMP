/**
 * Small string checks that run in linear time on any input.
 *
 * They replace regular expressions that backtrack badly on crafted input
 * (SonarQube javascript:S8786): `/\/+$/` costs O(n²) on a long run of "/"
 * that does not end the string, and `/^\S+@\S+\.\S+$/` took over a minute
 * on 10 KB of "@.@.@.". Results are identical to the old expressions
 * (tests/sonar-phase1.test.js, tests/sonar-phase2.test.js).
 */

/** `s.replace(/\/+$/, '')` without the quadratic backtracking. */
export function trimTrailingSlashes(s) {
  const str = String(s);
  let end = str.length;
  while (end > 0 && str.codePointAt(end - 1) === 47) end -= 1;
  return end === str.length ? str : str.slice(0, end);
}

/** `s.replace(/^c+|c+$/g, '')` for one character `c` (slugs: "-", "_"). */
export function trimChar(s, ch) {
  const str = String(s);
  let start = 0;
  let end = str.length;
  while (start < end && str[start] === ch) start += 1;
  while (end > start && str[end - 1] === ch) end -= 1;
  return str.slice(start, end);
}

/**
 * Drop the trailing characters for which `test(c)` is true — e.g.
 * `s.replace(/[\s"'.]+$/, '')` is `trimEndWhere(s, (c) => /[\s"'.]/.test(c))`.
 */
export function trimEndWhere(s, test) {
  const str = String(s);
  let end = str.length;
  while (end > 0 && test(str[end - 1])) end -= 1;
  return str.slice(0, end);
}

/**
 * Every `sep` together with the whitespace around it becomes `joiner` (the
 * global replace of: optional whitespace, the literal `sep`, optional whitespace).
 */
export function replaceSeparator(s, sep, joiner) {
  const parts = String(s).split(sep);
  return parts
    .map((p, i) => {
      let out = p;
      if (i > 0) out = out.trimStart();
      if (i < parts.length - 1) out = out.trimEnd();
      return out;
    })
    .join(joiner);
}

/**
 * Text from outside the process (an HTTP reply, a command-line argument)
 * made safe for one log line: line breaks and other control characters
 * become spaces, so it cannot forge extra log lines or terminal escapes
 * (SonarQube jssecurity:S5145). Cut to `max` characters.
 */
export function oneLine(value, max = 300) {
  return (
    String(value)
      .replace(/[\r\n]+/g, ' ')
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .slice(0, max)
  );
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

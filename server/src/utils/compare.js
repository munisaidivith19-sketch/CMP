/**
 * Explicit sort comparators.
 *
 * `byCodeUnit` is exactly the order Array#sort uses for strings when no
 * comparator is given (UTF-16 code units). Use it for canonical identifiers
 * that are stored or compared — action ids, role ids, section codes — where
 * locale rules (which reorder punctuation such as "_") must never apply.
 */
export const byCodeUnit = (a, b) => {
  const x = String(a);
  const y = String(b);
  if (x < y) return -1;
  return x > y ? 1 : 0;
};

/** Ascending numeric order (the default sort would put 10 before 2). */
export const byNumber = (a, b) => Number(a) - Number(b);

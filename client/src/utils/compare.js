/**
 * Exactly the order Array#sort uses for strings when no comparator is given
 * (UTF-16 code units), made explicit. Used for ids and fixed codes where
 * locale rules must not reorder anything.
 */
export const byCodeUnit = (a, b) => {
  const x = String(a);
  const y = String(b);
  if (x < y) return -1;
  return x > y ? 1 : 0;
};

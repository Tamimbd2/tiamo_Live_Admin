type Value = string | number | null | undefined;

/**
 * One search rule for every user list.
 *
 * Only digits typed: an ID, so only that exact ID matches ("123" does not find
 * "1234" or "91230"). Seven digits or more may also be a phone or account
 * number, when the list has one. Anything else looks in names and emails, and
 * in long technical ids.
 */
export function matchesSearch(
  query: string,
  fields: { ids: Value[]; text?: Value[]; numbers?: Value[] },
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const clean = (v: Value) => String(v ?? "").trim().toLowerCase();
  if (fields.ids.some((v) => clean(v) === q)) return true;
  if (/^\d+$/.test(q)) {
    return q.length >= 7 && (fields.numbers ?? []).some((v) => clean(v).includes(q));
  }
  return (
    (fields.text ?? []).some((v) => clean(v).includes(q)) ||
    (fields.numbers ?? []).some((v) => clean(v).includes(q)) ||
    (q.length >= 6 && fields.ids.some((v) => clean(v).includes(q)))
  );
}

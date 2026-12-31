/**
 * What "Undo" puts back once a click puts `next` in the place of `now`. `kept` is what it would put back already, and is null after every edit.
 * So looking at one example after another still leads back to what was typed.
 */
export function undoTo<T>(kept: T | null, now: T | null, next: T, same: (a: T, b: T) => boolean): T | null {
  const back = kept ?? now;
  return back && !same(back, next) ? back : null;
}

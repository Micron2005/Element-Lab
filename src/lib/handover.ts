/**
 * Pages stay alive behind the one that is shown, so a page that was open before does not read the browser's storage again by itself.
 * Whoever saves a design for another page leaves its id here, and that page opens it when it comes back into sight.
 */
type Page = "build" | "circuits" | "robots";
const left = new Map<Page, string>();
export const handOver = (page: Page, id: string): void => void left.set(page, id);
/** What was left, once. */
export function takeOver(page: Page): string | null {
  const id = left.get(page) ?? null;
  left.delete(page);
  return id;
}

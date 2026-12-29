/** What the keyboard can be moved to without opening one on the screen, so no text fields. Links and the like are not checked for being switched off, as they never are. */
export const CONTROLS = ["a", "summary", "button", "select"].join();
export const isOff = (item: Element) => (item as HTMLButtonElement).disabled === true;
/** Where the next line is a good place to go on. Anywhere else it is the heading. */
export const isList = (item: Element) => /^(UL|OL|TBODY)$/.test(item.tagName) || /^(group|toolbar)$/.test(item.getAttribute("role") ?? "") || /\b(build|button)-row\b/.test(item.className);

/** Projects: Cards or List, remembered on this device (the list and its loading screen both read it). */
const KEY = "orion-projects-view";
const EVENT = "orion-projects-view";
export type Layout = "cards" | "list";
export const readLayout = (): Layout => {
  try {
    return localStorage.getItem(KEY) === "list" ? "list" : "cards";
  } catch {
    return "cards";
  }
};
export const subscribeLayout = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
export const saveLayout = (l: Layout) => {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* private mode: just this visit */
  }
  window.dispatchEvent(new Event(EVENT));
};


// Two quick taps where one was meant: the first one opens or closes something,
// and the second lands on whatever is under the finger by then. On a phone the X
// of a sheet sits right over the header's Sign out. So whatever comes or goes
// with a tap says oneTap(), and another tap on that same spot right after it
// doesn't count, nor the one after that. (Only a finger or a mouse: a key, or a
// click the page makes itself, like the one that starts a download, goes through.
// The time is the taps' own, not when a slow phone got to them, where the browser says it.)
export const SECOND_TAP = 350; // ms
let last = { x: 0, y: 0, at: -SECOND_TAP }, done = false;
if (typeof window !== "undefined") window.addEventListener("click", (e) => {
  if (!e.isTrusted || !e.detail) return;
  const again = e.timeStamp - last.at < SECOND_TAP && Math.abs(e.clientX - last.x) < 30 && Math.abs(e.clientY - last.y) < 30;
  if (done && again) { e.preventDefault(); e.stopPropagation(); } else done = false;
  last = { x: e.clientX, y: e.clientY, at: e.timeStamp };
}, true);
export const oneTap = (): void => { done = true; };

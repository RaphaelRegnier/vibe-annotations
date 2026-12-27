// Event detail the page's own scripts can read. Firefox hides objects created by a
// content script from the page unless they are cloned into it; Chrome shares them.
export function pageDetail(detail) {
  return typeof cloneInto === 'function' ? cloneInto(detail, document.defaultView) : detail;
}

// Opens the extension's own permission page (entrypoints/permission) in a small
// window. Firefox only: see that file for why.

const PAGE = 'permission.html';

export async function openPermissionWindow(params) {
  const url = chrome.runtime.getURL(PAGE);
  // One at a time: a new request replaces the window of the previous one.
  const open = await chrome.tabs.query({ url: `${url}*` });
  if (open.length) await chrome.tabs.remove(open.map(t => t.id));

  await chrome.windows.create({
    url: `${url}?${new URLSearchParams(params)}`,
    type: 'popup',
    width: 460,
    height: 420,
  });
}

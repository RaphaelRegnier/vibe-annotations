// Every value that goes into an innerHTML template passes through here, even ids:
// annotations can come from an imported file. Quotes too, for use in attributes.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ENTITIES[c]);
}

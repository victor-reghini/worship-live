/**
 * Safe DOM utility helpers avoiding innerHTML injection risks.
 */

export const byId = (id) => document.getElementById(id);

export function createEl(tag, options = {}, ...children) {
  const el = document.createElement(tag);
  if (options.className) el.className = options.className;
  if (options.text !== undefined) el.textContent = String(options.text);
  if (options.type) el.type = options.type;
  if (options.title) el.title = options.title;
  if (options.attrs) {
    for (const [k, v] of Object.entries(options.attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
  }
  if (options.dataset) {
    for (const [k, v] of Object.entries(options.dataset)) {
      if (v !== undefined && v !== null) el.dataset[k] = String(v);
    }
  }
  if (options.on) {
    for (const [event, handler] of Object.entries(options.on)) {
      el.addEventListener(event, handler);
    }
  }
  for (const child of children) {
    if (child !== null && child !== undefined) el.append(child);
  }
  return el;
}

export function createBtn(text, className, onClick, attrs = {}) {
  return createEl('button', {
    type: 'button',
    text,
    className,
    attrs,
    on: onClick ? { click: onClick } : undefined,
  });
}

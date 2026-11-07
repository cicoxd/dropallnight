/**
 * Page-side helpers prepended to every script. Scripts are function
 * expressions `(args) => {...}` (may be async) that the agent evaluates in
 * the page; they must return JSON-serialisable values. Keep them free of
 * backticks and template placeholders.
 */
export const HELPERS = `
const visible = el => !!el && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
const all = (selector, scope = document) => [...scope.querySelectorAll(selector)].filter(visible);
const one = (selector, scope = document) => all(selector, scope)[0];
const text = el => (el ? (el.innerText || el.textContent || '') : '').replace(/\\s+/g, ' ').trim();
const normalize = v => String(v || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const pageReady = () => document.readyState === 'complete' && !one('[aria-busy="true"]');
const delay = ms => new Promise(r => setTimeout(r, ms));
const writeValue = (el, value) => {
  if (!el || el.disabled) throw Error('Alan bulunamadı veya devre dışı.');
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  if (el.value !== value) throw Error('Alan değeri doğrulanamadı.');
};
const selectText = (el, labels) => {
  if (!el) throw Error('Seçim alanı bulunamadı.');
  const accepted = labels.map(normalize);
  const option = [...el.options].find(o => !o.disabled && (accepted.includes(normalize(o.textContent)) || accepted.includes(normalize(o.value))));
  if (!option) throw Error('Seçenek bulunamadı: ' + labels.join('/'));
  writeValue(el, option.value);
  return option.textContent.trim();
};
`;

export const script = (body: string): string => `(args) => {${HELPERS}\n${body}\n}`;
export const asyncScript = (body: string): string => `async (args) => {${HELPERS}\n${body}\n}`;

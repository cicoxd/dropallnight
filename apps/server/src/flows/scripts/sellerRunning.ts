import { script } from './common.js';

/**
 * Reads the SellerRunning order detail page. Mirrors caparbot's
 * `sourceInfo` + `orderItem`: one Sold row, one ASIN, one quantity, the
 * deliver-by line, the flag, the SH cost field and (when shown) the sale
 * price and fee figures.
 */
export const srInspect = script(`
  const jobId = args.ukOrderId;
  const hosts = ['sellerrunning.threecolts.com', 'app.sellerrunning.com'];
  if (!hosts.includes(location.hostname) || location.pathname.replace(/\\/$/, '') !== '/orders/' + jobId) return { valid: false, retryable: false, reason: 'Açık SR sekmesi beklenen siparişe ait değil: ' + jobId };
  if (!pageReady()) return { valid: false, retryable: true, reason: 'Kaynak sipariş sayfası yükleniyor.' };
  const flagSelect = document.querySelector('select[name="OrderDetail.Flag"]');
  let flag = '';
  if (flagSelect) {
    flag = flagSelect.value || '';
    if (flag && flag !== 'Black') return { valid: false, retryable: false, reason: 'Siparişte ' + flag + ' bayrağı var; yalnızca bayraksız veya siyah bayraklı sipariş satın alınır.', flag };
  } else {
    const flags = all('img').filter(img => !img.closest('.modal, [role="dialog"], .dropdown-menu') && [...img.attributes].some(a => /\\/flags\\/order\\/svg\\//i.test(a.value)));
    if (flags.length) return { valid: false, retryable: false, reason: 'Siparişin üzerinde görünür renkli bayrak var.' };
  }
  const bodyText = document.body.innerText;
  const deliverLine = bodyText.match(/(?:Teslim edin|Deliver by)\\s*:?\\s*([^\\n]+)/i);
  // ASIN row
  const markers = all('.copyToClipboard[data-clipboard], .copyToClipboard strong').filter(el => !el.closest('.modal, [role="dialog"], .dropdown-menu'));
  const found = [];
  for (const el of markers) {
    const raw = el.getAttribute('data-clipboard') || el.textContent.trim();
    if (!/^[A-Z0-9]{10}$/.test(raw)) continue;
    const row = el.closest('tr'); if (!row) continue;
    const shown = el.querySelector('strong') ? el.querySelector('strong').textContent.trim() : '';
    if (shown && /^[A-Z0-9]{10}$/.test(shown) && shown !== raw) return { valid: false, retryable: false, reason: 'ASIN metni ile kopyalama alanı uyuşmuyor.' };
    if (!found.some(x => x.row === row && x.asin === raw)) found.push({ row, asin: raw });
  }
  if (found.length !== 1) return { valid: false, retryable: true, reason: 'Sipariş içeriğinde tek bir ASIN satırı henüz bulunamadı.' };
  const { row, asin } = found[0];
  const table = row.closest('table');
  const candidates = [];
  const headings = [...table.querySelectorAll('thead th, thead td, tr th')].filter(el => /^(adet|quantity|qty)$/i.test(el.textContent.trim()));
  if (headings.length === 1 && [...headings[0].parentElement.cells].every(c => c.colSpan === 1)) candidates.push(row.cells[headings[0].cellIndex]);
  if (headings.length > 1) return { valid: false, retryable: false, reason: 'ADET sütunu belirsiz.' };
  const priceCells = [...row.cells].filter(cell => [...cell.querySelectorAll('.badge.badge-soft-success')].some(b => /[£$€]\\s*\\d/.test(b.textContent)));
  if (priceCells.length === 1) candidates.push(priceCells[0].nextElementSibling);
  const quantities = [...new Set(candidates)].map(cell => cell ? cell.textContent.trim() : '');
  if (!quantities.length || quantities.some(q => !/^\\d+$/.test(q || ''))) return { valid: false, retryable: true, reason: 'ASIN satırındaki ADET sütunu okunamadı.' };
  const values = quantities.map(Number);
  if (values.some(q => !Number.isSafeInteger(q) || q < 1) || new Set(values).size !== 1) return { valid: false, retryable: false, reason: 'Sipariş adedi belirsiz veya sütunlar uyuşmuyor.' };
  const status = [...row.querySelectorAll('.badge, td:first-child')].map(el => el.textContent.trim()).join(' ');
  if (!/\\bSold\\b/.test(status) || /canceled|cancelled|tamamlandı|completed/i.test(status)) return { valid: false, retryable: false, reason: 'Ürün satırı Sold durumunda değil.' };
  const action = all('a[href]').filter(a => { try { return new URL(a.href).pathname === '/sales-market/' + jobId; } catch { return false; } });
  if (action.some(a => /manuel\\s+sipariş/i.test(a.textContent))) return { valid: false, retryable: false, reason: 'Sipariş manuel olarak işaretlenmiş.' };
  const shRaw = (document.getElementById('OrderDetail_SHCost') || {}).value;
  const sh = shRaw ? String(shRaw).trim().replace(',', '.') : '';
  const priceBadge = priceCells.length === 1 ? priceCells[0].textContent.match(/£\\s*([\\d.,]+)/) : null;
  const titleCell = [...row.cells].map(c => c.textContent.trim()).find(t => t.length > 15 && !/^[A-Z0-9]{10}$/.test(t)) || '';
  const feeMatch = bodyText.match(/(?:Amazon (?:Fee|Ücret)[a-z]*|Komisyon)\\s*:?\\s*£?\\s*([\\d.,]+)/i);
  return {
    valid: true, asin, quantity: values[0], deliverByText: deliverLine ? deliverLine[0] : '', flag,
    shippingCostGBP: /^\\d+(\\.\\d+)?$/.test(sh) ? Number(sh) : null,
    salePriceGBP: priceBadge ? Number(priceBadge[1].replace(',', '')) : null,
    feesGBP: feeMatch ? Number(feeMatch[1].replace(',', '')) : null,
    title: titleCell.slice(0, 200),
  };
`);

/** Sets the order flag and submits the form. UNVERIFIED selectors beyond the select itself. */
export const srSetFlag = script(`
  const select = document.querySelector('select[name="OrderDetail.Flag"]');
  if (!select) return { ok: false, reason: 'Bayrak seçimi bulunamadı.' };
  const label = selectText(select, [args.flag]);
  const form = select.closest('form');
  const save = form ? (form.querySelector('button[type="submit"], input[type="submit"]') || [...form.querySelectorAll('button')].find(b => /kaydet|save|güncelle|update/i.test(b.textContent))) : null;
  if (!save) return { ok: true, saved: false, label, reason: 'Kaydet düğmesi bulunamadı; bayrak formda seçildi ama gönderilmedi.' };
  save.click();
  return { ok: true, saved: true, label };
`);

export const srFlagValue = script(`
  const select = document.querySelector('select[name="OrderDetail.Flag"]');
  return select ? select.value : null;
`);

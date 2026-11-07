import { asyncScript, script } from './common.js';

/** Where are we on amazon.com and which buttons are present. */
export const amazonPageState = script(`
  const buttonText = el => {
    const labelled = (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean).map(id => (document.getElementById(id) || {}).textContent || '').join(' ');
    return (labelled || el.getAttribute('aria-label') || el.value || el.textContent || '').replace(/\\s+/g, ' ').trim();
  };
  const continueButton = one('a[name="checkout-byg-ptc-button"], #checkout-byg-ptc-button a');
  const interstitial = !!one('#before-you-go-header') || !!continueButton;
  const checkout = /^\\/checkout\\//.test(location.pathname) && !interstitial;
  const proceed = continueButton || one('input[name="proceedToRetailCheckout"], input[name="proceedToCheckout"], #hlb-ptc-btn-native, #sc-buy-box-ptc-button input, #sc-buy-box-ptc-button a') || all('button,a,input[type="submit"]').find(el => /^proceed to checkout(?:\\s*\\(.*\\))?$/i.test((el.value || el.textContent).trim()));
  const add = one('#add-to-cart-button, input[name="submit.addToCart"]') || all('button,input[type="submit"]').find(el => !el.disabled && /^add to cart$/i.test(buttonText(el)));
  const rows = all('#sc-active-cart .sc-list-item[data-asin]').map(r => r.dataset.asin);
  const coupons = all('.apex-coupon-tile').map(t => { const box = t.querySelector('input[type="checkbox"]'); return { id: box ? box.id : '', checked: !!(box && box.checked), claimed: t.classList.contains('claimed'), disabled: !!(box && box.disabled) }; });
  return {
    url: location.href, ready: pageReady(),
    blocked: !!one('#captchacharacters, form[name="signIn"], #auth-mfa-otpcode'),
    checkout, interstitial, hasContinue: !!continueButton, hasProceed: !!proceed, hasAdd: !!add, cartAsins: rows, coupons,
    addressFormOpen: !!one('#address-ui-widgets-enterAddressFullName, #enterAddressFullName, input[name="address-ui-widgets-enterAddressFullName"]'),
    hasChangeAddress: !!one('a[aria-label="Change delivery address"], a[data-csa-c-slot-id="checkout-change-shipaddressselect"], a[data-topage="shipaddressselect"][data-frompage="spc"]'),
    hasAddAddress: !!one('#add-new-address-popover-link, #add-new-address-desktop-sasp-tango-link, [id^="add-new-address-"]'),
  };
`);

/** Clicks one well-known control by name. */
export const amazonClick = script(`
  const buttonText = el => {
    const labelled = (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean).map(id => (document.getElementById(id) || {}).textContent || '').join(' ');
    return (labelled || el.getAttribute('aria-label') || el.value || el.textContent || '').replace(/\\s+/g, ' ').trim();
  };
  const map = {
    continue: () => one('a[name="checkout-byg-ptc-button"], #checkout-byg-ptc-button a'),
    proceed: () => one('a[name="checkout-byg-ptc-button"], #checkout-byg-ptc-button a') || one('input[name="proceedToRetailCheckout"], input[name="proceedToCheckout"], #hlb-ptc-btn-native, #sc-buy-box-ptc-button input, #sc-buy-box-ptc-button a') || all('button,a,input[type="submit"]').find(el => /^proceed to checkout(?:\\s*\\(.*\\))?$/i.test((el.value || el.textContent).trim())),
    add: () => one('#add-to-cart-button, input[name="submit.addToCart"]') || all('button,input[type="submit"]').find(el => !el.disabled && /^add to cart$/i.test(buttonText(el))),
    changeAddress: () => one('a[aria-label="Change delivery address"], a[data-csa-c-slot-id="checkout-change-shipaddressselect"], a[data-topage="shipaddressselect"][data-frompage="spc"]'),
    addAddress: () => one('#add-new-address-popover-link, #add-new-address-desktop-sasp-tango-link, [id^="add-new-address-"]'),
    useAddress: () => one('input[data-csa-c-slot-id="address-ui-widgets-continue-address-btn-bottom"], input[data-testid="bottom-continue-button"][aria-labelledby="checkout-primary-continue-button-id-announce"], #address-ui-widgets-form-submit-button input, #address-ui-widgets-form-submit-button button, input[name="shipToThisAddress"]'),
    placeOrder: () => one('input#placeOrder, input[data-testid="SPC_selectPlaceOrder"], input[name="placeYourOrder1"], #submitOrderButtonId input, input[name="placeYourOrder"]'),
    coupon: () => { const box = document.getElementById(args.id); return box ? (box.closest('.apex-coupon-tile') || box).querySelector('label') || box : null; },
  };
  const el = map[args.which] ? map[args.which]() : null;
  if (!visible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') throw Error('Tıklanacak alan hazır değil: ' + args.which);
  el.click();
  return true;
`);

/**
 * Fills the new-address form with the warehouse address and business
 * preferences (Business, weekday 9-5, Saturday/Sunday per settings,
 * exception dates: No). Runs inside the page with its own pacing because
 * the form re-renders between fields. Returns when every field verified.
 */
export const amazonFillAddress = asyncScript(`
  const a = args.address; const weekend = args.weekend;
  const fields = {
    name: '#address-ui-widgets-enterAddressFullName, #enterAddressFullName, input[name="address-ui-widgets-enterAddressFullName"]',
    line1: '#address-ui-widgets-enterAddressLine1, #enterAddressAddressLine1, input[name="address-ui-widgets-enterAddressLine1"]',
    line2: '#address-ui-widgets-enterAddressLine2, #enterAddressAddressLine2, input[name="address-ui-widgets-enterAddressLine2"]',
    city: '#address-ui-widgets-enterAddressCity, #enterAddressCity, input[name="address-ui-widgets-enterAddressCity"]',
    state: '#address-ui-widgets-enterAddressStateOrRegion-dropdown-nativeId, #address-ui-widgets-enterAddressStateOrRegion, #enterAddressStateOrRegion',
    zip: '#address-ui-widgets-enterAddressPostalCode, #enterAddressPostalCode',
    phone: '#address-ui-widgets-enterAddressPhoneNumber, #enterAddressPhoneNumber'
  };
  const pace = () => delay(500 + Math.floor(Math.random() * 500));
  const wait = async (find, desc, timeout = 30000) => { const end = Date.now() + timeout; do { const f = find(); if (f) return f; await delay(200); } while (Date.now() < end); throw Error(desc + ' bulunamadı.'); };
  const stable = async (find, desc) => { let n = 0; const end = Date.now() + 30000; do { let r = null; try { r = pageReady() && find(); } catch (e) { r = null; } n = r ? n + 1 : 0; if (n >= 3) return r; await delay(200); } while (Date.now() < end); throw Error(desc + ' doğrulanamadı.'); };
  const country = () => one('#address-ui-widgets-countryCode-dropdown-nativeId, select[name="address-ui-widgets-countryCode"], #enterAddressCountryCode');
  await wait(() => one(fields.name), 'Adres formu');
  const steps = [];
  if (country()) { await pace(); selectText(country(), ['US', 'United States']); steps.push('country'); }
  for (const key of ['name', 'line1', 'line2', 'city', 'zip', 'phone']) {
    await pace(); await wait(() => one(fields[key]), key);
    writeValue(one(fields[key]), a[key]);
    await stable(() => one(fields[key]) && one(fields[key]).value === a[key], key);
    steps.push(key);
  }
  await pace();
  const st = one(fields.state);
  if (st instanceof HTMLSelectElement) selectText(st, [a.state, 'New Jersey']); else writeValue(st, a.state);
  const hourControls = group => {
    const start = document.getElementById('business_hours_start_' + group + '_delivery-instructions-cdpViewId_BUSINESS');
    const stop = document.getElementById('business_hours_stop_' + group + '_delivery-instructions-cdpViewId_BUSINESS');
    if (!start || !stop) throw Error(group + ' saat alanları bulunamadı.');
    let row = start.parentElement;
    while (row) {
      if (row.querySelectorAll('select[id^="business_hours_start_"]').length > 1) break;
      if (row.contains(stop)) {
        const matches = [...row.querySelectorAll('input[type="checkbox"]')].filter(box => {
          const labels = [...(box.labels || [])].map(l => l.textContent);
          const labelledBy = (box.getAttribute('aria-labelledby') || '').split(/\\s+/).map(id => (document.getElementById(id) || {}).textContent || '');
          const t = [...labels, ...labelledBy, box.getAttribute('aria-label'), (box.closest('.a-checkbox') || {}).textContent].join(' ');
          const label = box.closest('label') || [...(box.labels || [])].find(visible) || box.closest('.a-checkbox');
          return /Closed\\s+for\\s+deliveries/i.test(t) && (visible(box) || visible(label));
        });
        if (matches.length > 1) throw Error(group + ' için birden fazla teslimata kapalı kutusu bulundu.');
        if (matches.length === 1) return { start, stop, checkbox: matches[0] };
      }
      row = row.parentElement;
    }
    return { start, stop, checkbox: null };
  };
  const hours = async (group, open) => {
    const { checkbox } = hourControls(group);
    if (!open && !checkbox) throw Error(group + ' için Closed for deliveries kutusu bulunamadı.');
    if (checkbox && checkbox.checked === open) {
      await pace();
      const box = hourControls(group).checkbox;
      (visible(box) ? box : [...(box.labels || [])].find(visible) || box.closest('.a-checkbox')).click();
      await stable(() => hourControls(group).checkbox && hourControls(group).checkbox.checked === !open, group + ' kapalı seçimi');
    }
    if (open) {
      await pace(); selectText(hourControls(group).start, ['9:00 AM', '09:00 AM', '09:00']);
      await pace(); selectText(hourControls(group).stop, ['5:00 PM', '05:00 PM', '17:00']);
    }
    const { start, stop, checkbox: cb } = hourControls(group);
    if (!open) { if (!cb || !cb.checked) throw Error(group + ' teslimata kapalı seçimi doğrulanamadı.'); return; }
    if ((cb && cb.checked) || start.disabled || stop.disabled) throw Error(group + ' açık gün saatleri etkin değil.');
    if (!['900am', '0900am', '0900'].includes(normalize(start.selectedOptions[0].textContent)) || !['500pm', '0500pm', '1700'].includes(normalize(stop.selectedOptions[0].textContent))) throw Error(group + ' saatleri doğrulanamadı.');
  };
  const expander = () => all('.a-expander-prompt').find(el => /Add preferences, notes, access codes and more/i.test(el.textContent));
  if (!one('#ma-business-type-button-input')) { const ex = await wait(expander, 'Teslimat tercihleri'); await pace(); ex.click(); }
  const business = await stable(() => one('#ma-business-type-button-input'), 'Business sekmesi');
  if (business.getAttribute('aria-selected') !== 'true') { await pace(); business.click(); }
  await stable(() => one('#ma-business-type-button-input') && one('#ma-business-type-button-input').getAttribute('aria-selected') === 'true' && one('[id="business_hours_start_weekday_delivery-instructions-cdpViewId_BUSINESS"]'), 'Business seçimi ve iş günü saatleri');
  await hours('weekday', true);
  if (!one('[id="business_hours_start_SAT_delivery-instructions-cdpViewId_BUSINESS"]')) { const un = all('a[aria-label="Ungroup weekends"]')[0]; if (un) { await pace(); un.click(); } }
  await stable(() => one('[id="business_hours_start_SAT_delivery-instructions-cdpViewId_BUSINESS"]') && one('[id="business_hours_start_SUN_delivery-instructions-cdpViewId_BUSINESS"]'), 'Ayrı Cumartesi ve Pazar saatleri');
  await hours('SAT', weekend !== 'closed');
  await hours('SUN', weekend === 'both-open');
  const no = await wait(() => one('#exceptionDatesClose-announce'), 'İstisna tarihler No düğmesi');
  if (no.textContent.trim() !== 'No') throw Error('No düğmesi beklenen metinde değil.');
  if (no.getAttribute('aria-pressed') !== 'true') { await pace(); no.click(); }
  await stable(() => one('#exceptionDatesClose-announce') && one('#exceptionDatesClose-announce').getAttribute('aria-pressed') === 'true', 'No seçimi');
  // Final verification of the whole form.
  for (const key of ['name', 'line1', 'line2', 'city', 'zip', 'phone']) if ((one(fields[key]) || {}).value !== a[key]) throw Error('Kaydetmeden önce adres değişti: ' + key);
  if (country() && country().value !== 'US') throw Error('Ülke doğrulanamadı.');
  if (!['nj', 'newjersey'].includes(normalize((one(fields.state) || {}).value))) throw Error('Eyalet doğrulanamadı.');
  if (one('#ma-business-type-button-input').getAttribute('aria-selected') !== 'true') throw Error('Business tercihi doğrulanamadı.');
  return { ok: true, steps };
`);

/** Verifies the filled address is still intact and the save button is enabled. */
export const amazonAddressReady = script(`
  const a = args.address;
  const f = {
    name: '#address-ui-widgets-enterAddressFullName, #enterAddressFullName, input[name="address-ui-widgets-enterAddressFullName"]',
    line2: '#address-ui-widgets-enterAddressLine2, #enterAddressAddressLine2, input[name="address-ui-widgets-enterAddressLine2"]',
    zip: '#address-ui-widgets-enterAddressPostalCode, #enterAddressPostalCode'
  };
  for (const k of Object.keys(f)) if ((one(f[k]) || {}).value !== a[k]) return { ok: false, reason: 'Adres alanı değişti: ' + k };
  const button = one('input[data-csa-c-slot-id="address-ui-widgets-continue-address-btn-bottom"], input[data-testid="bottom-continue-button"][aria-labelledby="checkout-primary-continue-button-id-announce"], #address-ui-widgets-form-submit-button input, #address-ui-widgets-form-submit-button button, input[name="shipToThisAddress"]');
  return { ok: !!button && !button.disabled && button.getAttribute('aria-disabled') !== 'true' };
`);

/** Lists delivery options, including per-window tiles, like caparbot's shippingOptions(). */
export const amazonShippingOptions = script(`
  const radios = [...document.querySelectorAll('input[type="radio"]')].filter(r => r.closest('[data-action~="checkout-select-ship-option-radio"], .edg-option-in-tango') || /ship|delivery/i.test(r.name + ' ' + r.id));
  const options = radios.flatMap(input => {
    const label = input.closest('label') || (input.id && document.querySelector('label[for="' + CSS.escape(input.id) + '"]'));
    const row = input.closest('.edg-option-in-tango, .a-radio, .shipping-option, [data-a-delivery-option]') || label;
    if (!row || !(visible(input) || visible(label)) || input.disabled || row.getAttribute('aria-disabled') === 'true') return [];
    const price = row.querySelector('.col-delivery-price, [id^="delivery-price-"]');
    const promise = row.querySelector('.col-delivery-message, [id^="delivery-message-"]');
    const clean = el => el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
    const structured = !!row.closest('[data-action~="checkout-select-ship-option-radio"]') || row.matches('.edg-option-in-tango');
    const priceText = structured ? clean(price) || (price ? price.getAttribute('aria-label') : '') || '' : undefined;
    const promiseText = structured ? clean(promise) || '' : undefined;
    const t = structured ? [promiseText, priceText].join(' — ') : clean(label || row) || '';
    const selected = input.checked && (!row.hasAttribute('data-isselected') || row.getAttribute('data-isselected') === 'true');
    const group = input.name || row.getAttribute('data-a-input-name'); const key = group + '\\n' + (input.value || input.id);
    const slots = [...row.querySelectorAll('li[data-property="slotId"][data-value]')].flatMap((li, idx) => {
      const button = li.querySelector('button');
      return button && visible(button) && !button.disabled ? [{ slotValue: li.getAttribute('data-value'), label: (button.innerText || button.textContent).replace(/\\s+/g, ' ').trim(), chosen: !!li.querySelector('.a-button-selected'), idx }] : [];
    });
    const rowPrice = priceText === undefined ? t : priceText;
    if (slots.length) return slots.map(s => ({ text: s.label + ' — ' + rowPrice, priceText: /\\$/.test(s.label) ? s.label : rowPrice, promiseText: s.label, slotValue: s.slotValue, selected: selected && s.chosen, slotChosen: s.chosen, group, key: key + '\\n' + s.slotValue, inputChecked: input.checked }));
    return [{ text: t, priceText, promiseText, selected, group, key, inputChecked: input.checked }];
  });
  return { ready: pageReady(), addressFormOpen: !!one('#address-ui-widgets-enterAddressFullName, #enterAddressFullName'), options };
`);

/** Clicks the radio (and the window tile) that matches `key`. */
export const amazonSelectShipping = script(`
  const radios = [...document.querySelectorAll('input[type="radio"]')].filter(r => r.closest('[data-action~="checkout-select-ship-option-radio"], .edg-option-in-tango') || /ship|delivery/i.test(r.name + ' ' + r.id));
  for (const input of radios) {
    const label = input.closest('label') || (input.id && document.querySelector('label[for="' + CSS.escape(input.id) + '"]'));
    const row = input.closest('.edg-option-in-tango, .a-radio, .shipping-option, [data-a-delivery-option]') || label;
    if (!row) continue;
    const group = input.name || row.getAttribute('data-a-input-name'); const key = group + '\\n' + (input.value || input.id);
    if (args.slotValue) {
      if (!args.key.startsWith(key + '\\n')) continue;
      if (!input.checked) { (visible(input) ? input : label).click(); return { clicked: 'radio' }; }
      const li = [...row.querySelectorAll('li[data-property="slotId"][data-value]')].find(l => l.getAttribute('data-value') === args.slotValue);
      if (!li) throw Error('Teslimat penceresi artık yok.');
      if (!li.querySelector('.a-button-selected')) { li.querySelector('button').click(); return { clicked: 'slot' }; }
      return { clicked: 'none' };
    }
    if (key !== args.key) continue;
    if (!input.checked) { (visible(input) ? input : label).click(); return { clicked: 'radio' }; }
    return { clicked: 'none' };
  }
  throw Error('Teslimat seçeneği bulunamadı.');
`);

/** Reads the review page: ASINs, quantity, order total, place-order button. */
export const amazonReview = script(`
  const asinOf = href => { try { const u = new URL(href); return u.hostname === 'www.amazon.com' ? (u.pathname.match(/\\/(?:dp|gp\\/product)\\/([A-Z0-9]{10})(?:\\/|$)/) || [])[1] || null : null; } catch { return null; } };
  const productLinks = all('a[href*="/dp/"], a[href*="/gp/product/"]').filter(a => a.closest('#spc-orders, #order-summary, .shipment, [data-testid="order-items"], .checkout-experience-item-block'));
  const asins = new Set(productLinks.map(a => asinOf(a.href)).filter(Boolean));
  for (const block of all('.checkout-experience-item-block')) for (const marker of block.querySelectorAll('[data-testid^="Item_asin_"]')) { const v = marker.textContent.trim(); if (/^[A-Z0-9]{10}$/.test(v)) asins.add(v); }
  const quantities = all('select[name="quantity"], select[name^="quantity."], [data-testid="item-quantity"], fieldset[name="checkout-quantity-stepper"]');
  const quantity = quantities.length === 1 ? Number(quantities[0].getAttribute('data-steppervalue') || quantities[0].value || quantities[0].textContent.replace(/Quantity:|Qty:/gi, '').trim()) : NaN;
  const totals = all('#subtotals-marketplace-table tr, #order-summary tr, [data-testid="order-total"], .a-row, tr').filter(el => /\\bOrder total\\b/i.test(el.textContent));
  const rows = totals.filter(el => !totals.some(other => other !== el && el.contains(other)));
  const amounts = new Set();
  for (const row of rows) { const values = [...row.textContent.matchAll(/\\$\\s*([\\d,]+\\.\\d{2})/g)]; if (values.length === 1) amounts.add(Number(values[0][1].replace(/,/g, ''))); }
  const button = one('input#placeOrder, input[data-testid="SPC_selectPlaceOrder"], input[name="placeYourOrder1"], #submitOrderButtonId input, input[name="placeYourOrder"]');
  return { ready: pageReady(), asins: [...asins], quantityCount: quantities.length, quantity, totals: [...amounts], placeOrderEnabled: !!button && !button.disabled };
`);

export const amazonConfirmation = script(`
  const placed = all('.a-alert-inline-success .a-alert-heading, h4.a-color-success, h1, h2, h3, h4, [role="heading"]').some(el => /^Order placed,? (thanks|thank you)[!.]?$/i.test(el.textContent.replace(/\\s+/g, ' ').trim()));
  const ids = new Set();
  if (/thankyou|thank-you|order-confirmation/i.test(location.href)) {
    const param = new URL(location.href).searchParams.get('orderId');
    if (/^\\d{3}-\\d{7}-\\d{7}$/.test(param || '')) ids.add(param);
    for (const el of all('[data-order-id], #order-number, .order-number')) { const v = el.getAttribute('data-order-id') || el.textContent; for (const m of v.matchAll(/\\b\\d{3}-\\d{7}-\\d{7}\\b/g)) ids.add(m[0]); }
  }
  const successPage = /thankyou|thank-you|order-confirmation/i.test(location.pathname);
  const successText = all('h1,h2,[role="heading"],#thank-you-message,.a-alert-success,span,p').some(el => /^(?:your )?order (?:has been |was )?(?:placed|confirmed)|^thanks?[,!]? (?:you )?for (?:your )?order|^thank you[,!]? (?:your order|for your purchase)/i.test(el.textContent.trim()));
  return { placed, orderId: ids.size === 1 ? [...ids][0] : null, successPage: successPage && successText, url: location.href };
`);

/** Your Orders: find the order whose address carries our CS number. */
export const amazonOrderHistory = script(`
  const cs = 'CS-' + args.csNumber;
  const re = new RegExp(args.warehouseName + ' ' + cs + '\\\\b');
  for (const card of document.querySelectorAll('.order-card')) {
    const t = card.textContent.replace(/\\s+/g, ' ');
    if (!re.test(t)) continue;
    const ids = new Set(t.match(/\\b\\d{3}-\\d{7}-\\d{7}\\b/g) || []);
    if (ids.size === 1) return { found: [...ids][0] };
  }
  return { found: null, ready: pageReady() };
`);

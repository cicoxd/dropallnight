import { script } from './common.js';

export const comfyFormState = script(`
  return {
    ready: pageReady() && !!one('#SearchOrderID') && !!one('#GetOrderInfoBtn'),
    previousShipment: (one('#formCompletedAlertShipmentText') || {}).textContent ? one('#formCompletedAlertShipmentText').textContent.trim() : '',
    orderId: (one('#SearchOrderID') || {}).value || '',
    prices: all('input[id^="TransactionPrice_"]').map(el => ({ id: el.id, value: el.value, min: el.min })),
    sellerName: (document.getElementById('SellerName') || {}).value || '',
    senderTab: !!one('#nav-Sender-tab'),
    receiverTab: !!one('#nav-Receiver-tab'),
    autoSave: !!(one('#SaveAfterCarrierSelection') || {}).checked,
    saveEnabled: !!one('#SaveBtn') && !one('#SaveBtn').disabled,
  };
`);

export const comfyCarriers = script(`
  return all('.CargoPriceRowClick').map(el => ({
    price: (el.getAttribute('data-carrier-price') || '').trim() ? Number(el.getAttribute('data-carrier-price')) : NaN,
    currency: el.getAttribute('data-currency'),
    name: el.getAttribute('data-carrier-name'),
    service: el.getAttribute('data-service-type-name'),
    key: el.getAttribute('data-warehouse-carrier-id') + ':' + el.getAttribute('data-service-type-id'),
  }));
`);

export const comfyClickCarrier = script(`
  const rows = all('.CargoPriceRowClick');
  const row = rows.find(el => (el.getAttribute('data-warehouse-carrier-id') + ':' + el.getAttribute('data-service-type-id')) === args.key && Number(el.getAttribute('data-carrier-price')) === args.price);
  if (!row) throw Error('Taşıyıcı satırı artık yok veya fiyatı değişti.');
  if ((one('#SaveAfterCarrierSelection') || {}).checked) throw Error('Otomatik kayıt yeniden açıldı.');
  row.click();
  return true;
`);

export const comfyReceipt = script(`
  const alert = one('#formCompletedAlert');
  const codeEl = one('#formCompletedAlertShipmentText') || (alert && one('[id*="ShipmentText"]', alert));
  const code = ((codeEl ? codeEl.textContent : '') || (alert ? alert.textContent : '')).replace(/\\s+/g, ' ').match(/\\bCS-?\\s*(\\d{5,12})\\b/i);
  const link = one('#formCompletedAlertLink') || (alert && all('a[href*="ShipmentReceipt"]', alert)[0]);
  return code && link ? { csNumber: code[1], receiptUrl: link.href } : null;
`);

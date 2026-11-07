import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseDelivery, flagDecision, parseSrDeliverBy, classifyMail, declaredValue, deliveryInfo, cartUrl, shippingComparison } from './core.js';
import { defaultStoreSettings } from './settings.js';

const now = new Date(2026, 9, 5, 10); // Mon 5 Oct 2026

test('deliveryInfo reads a dated window', () => {
  const i = deliveryInfo('Thursday, Oct 8, 10 AM - 3 PM FREE', now);
  assert.equal(new Date(i.date).getDate(), 8);
  assert.equal(i.startHour, 10);
  assert.equal(i.endHour, 15);
});

test('chooseDelivery skips Sunday and paid options', () => {
  const best = chooseDelivery([
    { key: 'a', text: 'Sunday, Oct 11 — FREE' },
    { key: 'b', text: 'Tuesday, Oct 13 — FREE' },
    { key: 'c', text: 'Tomorrow, Oct 6 — $9.99' },
  ], now, 'sat-open');
  assert.equal(best.key, 'b');
});

test('flagDecision with days-before-deadline', () => {
  const s = defaultStoreSettings();
  const deliverBy = +new Date(2026, 9, 20);
  assert.equal(flagDecision(deliverBy, +new Date(2026, 9, 8), s, now).flag, 'Red');
  assert.equal(flagDecision(deliverBy, +new Date(2026, 9, 10), s, now).flag, 'Gray');
  assert.equal(flagDecision(deliverBy, +new Date(2026, 9, 15), s, now).flag, 'Black');
});

test('flagDecision with absolute max days', () => {
  const s = defaultStoreSettings();
  s.deliveryLimit = { mode: 'max-days', maxDays: 3, daysBeforeDeadline: 7 };
  assert.equal(flagDecision(+new Date(2026, 9, 30), +new Date(2026, 9, 9), s, now).flag, 'Black');
  assert.equal(flagDecision(+new Date(2026, 9, 30), +new Date(2026, 9, 7), s, now).buy, true);
});

test('parseSrDeliverBy reads Turkish months', () => {
  const ms = parseSrDeliverBy('Teslim edin: Cum, Eki 09, 2026 to Sal, Eki 13, 2026');
  assert.equal(new Date(ms).getDate(), 13);
});

test('classifyMail recognises every signal', () => {
  assert.deepEqual(classifyMail('Sold, dispatch now: B00W47YQWA 203-9740461-5675523'), { type: 'sold', ukOrderId: '203-9740461-5675523' });
  assert.deepEqual(classifyMail('(.UK) Yeni bir siparişiniz var: 205-4698204-7181127'), { type: 'sr-new-order', ukOrderId: '205-4698204-7181127' });
  assert.deepEqual(classifyMail('Return authorisation notification for Order 204-7980683-6726743'), { type: 'return-authorised', ukOrderId: '204-7980683-6726743' });
  assert.deepEqual(classifyMail('[Önemli] RETURN - #164898 case numaralı yeni bir takip oluşturuldu.'), { type: 'sr-return-case', caseNumber: '164898' });
  assert.equal(classifyMail('Weekly newsletter').type, 'ignore');
});

test('declaredValue and shipping comparison', () => {
  assert.equal(declaredValue(40), '10.00');
  assert.equal(declaredValue(4), '5.01');
  const s = defaultStoreSettings();
  const c = shippingComparison(10, 19, s);
  assert.equal(c.budgetUSD, 13.5);
  assert.equal(c.needsApproval, true);
});

test('cartUrl validates', () => {
  assert.match(cartUrl('B00W47YQWA', 2), /ASIN\.1=B00W47YQWA/);
  assert.throws(() => cartUrl('bad', 1));
});

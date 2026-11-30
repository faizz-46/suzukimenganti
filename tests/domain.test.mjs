import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateInstallment, jakartaDay, offerState, matchesPrice, inquiryMessage } from '../src/lib/domain.ts';

test('annuity for a positive nominal rate and zero interest', () => {
  assert.deepEqual(calculateInstallment(200_000_000, 50_000_000, 36, 12), {
    principal: 150_000_000, monthly: 4_982_146, total: 179_357_273, interest: 29_357_273,
  });
  assert.deepEqual(calculateInstallment(100_000_000, 10_000_000, 30, 0), {
    principal: 90_000_000, monthly: 3_000_000, total: 90_000_000, interest: 0,
  });
});
test('invalid calculator inputs are rejected', () => {
  for (const values of [
    [100,100,12,10], [100,-1,12,10], [0,0,12,10], [100,0,0,10], [100,0,1.5,10],
    [101.01,0,12,10], [100,0,121,10], [Infinity,0,12,10], [100,0,12,-1], [100,0,12,NaN],
  ]) assert.equal(calculateInstallment(...values), null);
});
test('date boundaries are inclusive in WIB and inactive outside the offer period', () => {
  assert.equal(jakartaDay(new Date('2026-11-29T16:59:59Z')), '2026-11-29');
  assert.equal(jakartaDay(new Date('2026-11-29T17:00:00Z')), '2026-11-30');
  assert.equal(offerState('2026-11-01', '2026-11-29', '2026-11-01'), 'active');
  assert.equal(offerState('2026-11-01', '2026-11-29', '2026-11-29'), 'active');
  assert.equal(offerState('2026-11-01', '2026-11-29', '2026-11-30'), 'expired');
  assert.equal(offerState('2026-11-01', '2026-11-29', '2026-10-31'), 'upcoming');
  assert.equal(offerState(undefined, '2026-11-29', '2026-11-27'), 'undated');
});
test('price filters combine query, model, transmission and relevant region', () => {
  const row = { model: 'Fronx', variant: 'GX AT', transmission: 'Otomatis', region: 'Wilayah Uji' };
  const filters = { query: '  FrOnX GX  ', model:'Fronx', transmission:'Otomatis', region:'Wilayah Uji' };
  assert.equal(matchesPrice(row, filters), true);
  for (const patch of [{ region:'Wilayah Lain' }, { transmission:'Manual' }, { model:'Carry' }, { query:'SGX' }]) {
    assert.equal(matchesPrice(row, { ...filters, ...patch }), false);
  }
});
test('the six inquiry intents are contextual, with a neutral blank-offer fallback', () => {
  const messages = ['general','model','price','finance','promotion','test-drive'].map(intent => inquiryMessage(intent,'Suzuki Fronx'));
  assert.equal(new Set(messages).size, 6);
  assert.match(messages[1], /Fronx/);
  assert.match(messages[2], /wilayah registrasi/);
  assert.match(messages[3], /pembiayaan/);
  assert.match(messages[4], /ketentuan/);
  assert.match(messages[5], /test drive/);
  assert.match(inquiryMessage('promotion'), /sedang berlaku/);
});

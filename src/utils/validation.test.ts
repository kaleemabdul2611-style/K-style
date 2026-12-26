import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSellerLedgerTotals,
  computeSellerPayoutBreakdown,
  isValidBankAccount,
  isValidEmail,
  isValidIfsc,
  isValidIndianMobile,
  isValidUpiId,
  maskAccountNumber,
  validatePayoutRequest,
  validateWaitlistInput,
} from './validation';

test('isValidEmail accepts standard emails and rejects malformed ones', () => {
  assert.equal(isValidEmail('roaster@example.com'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(isValidEmail(''), false);
});

test('isValidIndianMobile checks 10-digit Indian mobile numbers', () => {
  assert.equal(isValidIndianMobile('9876543210'), true);
  assert.equal(isValidIndianMobile('+91 98765 43210'), true);
  assert.equal(isValidIndianMobile('1234567890'), false);
  assert.equal(isValidIndianMobile('98765'), false);
});

test('isValidUpiId validates common VPA patterns', () => {
  assert.equal(isValidUpiId('studio.creator@okaxis'), true);
  assert.equal(isValidUpiId('9876543210@ybl'), true);
  assert.equal(isValidUpiId('invalid-upi'), false);
});

test('validateWaitlistInput enforces name and email fields', () => {
  assert.equal(validateWaitlistInput({ name: 'Asha', email: 'asha@coffee.in' }).ok, true);
  const noName = validateWaitlistInput({ name: 'A', email: 'asha@coffee.in' });
  assert.equal(noName.ok, false);
  if (!noName.ok) assert.equal(noName.field, 'name');
  const badEmail = validateWaitlistInput({ name: 'Asha', email: 'nope' });
  assert.equal(badEmail.ok, false);
  if (!badEmail.ok) assert.equal(badEmail.field, 'email');
});

test('computeSellerPayoutBreakdown calculates transparent creator split', () => {
  const split = computeSellerPayoutBreakdown(500);
  assert.equal(split.grossInr, 500);
  assert.equal(split.platformFeeInr, 40);
  assert.equal(split.gatewayFeeInr, 10);
  assert.equal(split.netSellerInr, 450);
});

test('isValidIfsc, isValidBankAccount, and maskAccountNumber validate bank payout inputs', () => {
  assert.equal(isValidIfsc('UBIN0532410'), true);
  assert.equal(isValidIfsc('BADIFSC'), false);
  assert.equal(isValidBankAccount('520101234567890'), true);
  assert.equal(isValidBankAccount('12345'), false);
  assert.equal(maskAccountNumber('520101234567890'), '••••7890');
});

test('computeSellerLedgerTotals and validatePayoutRequest compute balances accurately', () => {
  const totals = computeSellerLedgerTotals(
    [
      { amountInr: 1000, status: 'paid' },
      { amountInr: 200, status: 'refunded' },
      { amountInr: 300, status: 'pending' },
    ],
    [{ amountInr: 400, status: 'settled' }]
  );
  assert.equal(totals.grossPaidInr, 1000);
  assert.equal(totals.totalFeesInr, 100);
  assert.equal(totals.netEarnedInr, 900);
  assert.equal(totals.totalWithdrawnInr, 400);
  assert.equal(totals.availableBalanceInr, 500);
  assert.equal(totals.refundedInr, 200);

  assert.equal(validatePayoutRequest(50, 500, true).ok, false);
  assert.equal(validatePayoutRequest(600, 500, true).ok, false);
  assert.equal(validatePayoutRequest(200, 500, false).ok, false);
  assert.equal(validatePayoutRequest(250, 500, true).ok, true);
});

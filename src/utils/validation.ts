export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function isValidIndianMobile(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  const normalized = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(normalized);
}

export function isValidUpiId(upiId: string): boolean {
  const trimmed = upiId.trim();
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(trimmed);
}

export function validateWaitlistInput(input: {
  name: string;
  email: string;
}): { ok: true } | { ok: false; field: 'name' | 'email'; message: string } {
  if (!input.name || input.name.trim().length < 2) {
    return {
      ok: false,
      field: 'name',
      message: 'Please enter your name (at least 2 characters).',
    };
  }
  if (!isValidEmail(input.email)) {
    return {
      ok: false,
      field: 'email',
      message: 'Please enter a valid email address.',
    };
  }
  return { ok: true };
}

export function computeSellerPayoutBreakdown(grossInr: number): {
  grossInr: number;
  platformFeeInr: number;
  gatewayFeeInr: number;
  netSellerInr: number;
} {
  const safeGross = Math.max(0, Math.round(grossInr));
  const platformFeeInr = Math.round(safeGross * 0.08);
  const gatewayFeeInr = Math.round(safeGross * 0.02);
  const netSellerInr = Math.max(0, safeGross - platformFeeInr - gatewayFeeInr);
  return { grossInr: safeGross, platformFeeInr, gatewayFeeInr, netSellerInr };
}

export function isValidIfsc(ifsc: string): boolean {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.trim().toUpperCase());
}

export function isValidBankAccount(accountNumber: string): boolean {
  const digits = accountNumber.replace(/\s+/g, '');
  return /^\d{9,18}$/.test(digits);
}

export function maskAccountNumber(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, '');
  if (digits.length < 4) return digits ? `••••${digits}` : 'Not set';
  return `••••${digits.slice(-4)}`;
}

export function computeSellerLedgerTotals(
  purchases: Array<{ amountInr: number; status: 'paid' | 'pending' | 'refunded' }>,
  payouts: Array<{ amountInr: number; status: 'processing' | 'settled' }>
): {
  grossPaidInr: number;
  totalFeesInr: number;
  netEarnedInr: number;
  totalWithdrawnInr: number;
  availableBalanceInr: number;
  refundedInr: number;
} {
  let grossPaidInr = 0;
  let refundedInr = 0;
  for (const p of purchases) {
    if (p.status === 'paid') {
      grossPaidInr += Math.max(0, Math.round(p.amountInr));
    } else if (p.status === 'refunded') {
      refundedInr += Math.max(0, Math.round(p.amountInr));
    }
  }
  const breakdown = computeSellerPayoutBreakdown(grossPaidInr);
  const totalWithdrawnInr = payouts.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.amountInr)),
    0
  );
  const availableBalanceInr = Math.max(0, breakdown.netSellerInr - totalWithdrawnInr);
  return {
    grossPaidInr,
    totalFeesInr: breakdown.platformFeeInr + breakdown.gatewayFeeInr,
    netEarnedInr: breakdown.netSellerInr,
    totalWithdrawnInr,
    availableBalanceInr,
    refundedInr,
  };
}

export function validatePayoutRequest(
  amountInr: number,
  availableBalanceInr: number,
  hasDestination: boolean
): { ok: true } | { ok: false; message: string } {
  if (!hasDestination) {
    return {
      ok: false,
      message: 'Save a valid UPI ID or bank account in Payment Settings first.',
    };
  }
  if (!Number.isFinite(amountInr) || amountInr < 100) {
    return { ok: false, message: 'Minimum payout withdrawal is ₹100.' };
  }
  if (amountInr > availableBalanceInr) {
    return {
      ok: false,
      message: 'Withdrawal amount exceeds your available balance.',
    };
  }
  return { ok: true };
}

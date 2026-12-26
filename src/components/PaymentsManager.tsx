import React, { useState } from 'react';
import { ArrowDownToLine, Check, Download, RotateCcw } from 'lucide-react';
import type { PayoutRecord, PayoutSettings, PurchaseRecord } from '../types';
import {
  computeSellerLedgerTotals,
  isValidBankAccount,
  isValidIfsc,
  isValidUpiId,
  maskAccountNumber,
  validatePayoutRequest,
} from '../utils/validation';

function formatRupees(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

interface PaymentsManagerProps {
  purchases: PurchaseRecord[];
  payouts: PayoutRecord[];
  settings: PayoutSettings;
  onSaveSettings: (next: PayoutSettings) => Promise<void>;
  onUpdateOrderStatus: (id: string, status: PurchaseRecord['status']) => Promise<void>;
  onRequestPayout: (payload: {
    amountInr: number;
    method: 'UPI Direct' | 'Bank Transfer (IMPS)';
    destination: string;
  }) => Promise<void>;
  onUpdatePayoutStatus: (id: string, status: PayoutRecord['status']) => Promise<void>;
}

export default function PaymentsManager({
  purchases,
  payouts,
  settings,
  onSaveSettings,
  onUpdateOrderStatus,
  onRequestPayout,
  onUpdatePayoutStatus,
}: PaymentsManagerProps) {
  const [form, setForm] = useState<PayoutSettings>(settings);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [settingsErr, setSettingsErr] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState<'UPI Direct' | 'Bank Transfer (IMPS)'>(
    settings.defaultMethod === 'Razorpay + Bank' ? 'Bank Transfer (IMPS)' : 'UPI Direct'
  );
  const [payoutMsg, setPayoutMsg] = useState<string | null>(null);
  const [payoutErr, setPayoutErr] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  const [orderFilter, setOrderFilter] = useState<'all' | 'paid' | 'refunded'>('all');
  const [orderQuery, setOrderQuery] = useState('');

  const totals = computeSellerLedgerTotals(purchases, payouts);

  const filteredOrders = purchases.filter((p) => {
    const matchesStatus = orderFilter === 'all' || p.status === orderFilter;
    const q = orderQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      p.templateTitle.toLowerCase().includes(q) ||
      p.reference.toLowerCase().includes(q) ||
      (p.productType ?? 'template').toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsMsg(null);
    setSettingsErr(null);

    if (form.upiId.trim() && !isValidUpiId(form.upiId)) {
      setSettingsErr('Enter a valid UPI ID (e.g. name@okaxis).');
      return;
    }
    if (form.accountNumber.trim() && !isValidBankAccount(form.accountNumber)) {
      setSettingsErr('Bank account number must be 9–18 digits.');
      return;
    }
    if (form.ifsc.trim() && !isValidIfsc(form.ifsc)) {
      setSettingsErr('IFSC code must match standard format (e.g. UBIN0532410).');
      return;
    }

    setSavingSettings(true);
    try {
      await onSaveSettings({
        ...form,
        ifsc: form.ifsc.trim().toUpperCase(),
        upiId: form.upiId.trim(),
        accountNumber: form.accountNumber.replace(/\s+/g, ''),
      });
      setSettingsMsg('Payment and payout details saved.');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutMsg(null);
    setPayoutErr(null);
    const amount = Number(withdrawAmount);
    const destination =
      withdrawMethod === 'UPI Direct'
        ? settings.upiId.trim()
        : settings.accountNumber
          ? `${settings.bankName || 'Union Bank'} ${maskAccountNumber(settings.accountNumber)}`
          : '';

    const check = validatePayoutRequest(
      amount,
      totals.availableBalanceInr,
      Boolean(destination)
    );
    if (!check.ok) {
      setPayoutErr(check.message);
      return;
    }

    setRequesting(true);
    try {
      await onRequestPayout({
        amountInr: Math.round(amount),
        method: withdrawMethod,
        destination,
      });
      setWithdrawAmount('');
      setPayoutMsg(`Withdrawal of ${formatRupees(amount)} submitted.`);
    } catch (err) {
      setPayoutErr(err instanceof Error ? err.message : 'Withdrawal request failed.');
    } finally {
      setRequesting(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['Reference', 'Product', 'Type', 'Method', 'Amount INR', 'Status', 'Date'];
    const rows = purchases.map((p) => [
      p.reference,
      `"${p.templateTitle.replace(/"/g, '""')}"`,
      p.productType || 'template',
      p.method,
      String(p.amountInr),
      p.status,
      p.createdAt,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kmartstyle-payments-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const paidCount = purchases.filter((p) => p.status === 'paid').length;

  return (
    <div className="space-y-10">
      {/* KPI Ledger Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Gross Paid Sales',
            value: formatRupees(totals.grossPaidInr),
            sub: `${paidCount} paid ${paidCount === 1 ? 'order' : 'orders'}`,
          },
          {
            label: 'Platform & Gateway Fees',
            value: formatRupees(totals.totalFeesInr),
            sub: '8% platform · 2% gateway',
          },
          {
            label: 'Available Balance',
            value: formatRupees(totals.availableBalanceInr),
            sub: 'Ready to withdraw',
          },
          {
            label: 'Total Withdrawn',
            value: formatRupees(totals.totalWithdrawnInr),
            sub: `${payouts.length} payout ${payouts.length === 1 ? 'request' : 'requests'}`,
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-[#0F1420] border border-[#1E2638] rounded-xl p-5"
          >
            <p className="text-xs text-slate-400">{stat.label}</p>
            <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
              {stat.value}
            </p>
            <p className="mt-1 text-xs text-slate-500">{stat.sub}</p>
          </div>
        ))}
      </div>

      {/* Payment Settings & Withdrawals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveSettings}
          className="bg-[#0E131E] border border-[#1E2638] rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Payment & Bank Account Settings
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Manage where earnings from your posters, templates, and eBooks settle.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="text-slate-400">
              Account holder name
              <input
                type="text"
                value={form.accountHolder}
                onChange={(e) => setForm({ ...form, accountHolder: e.target.value })}
                placeholder="Full name as on bank"
                className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="text-slate-400">
              Primary UPI ID
              <input
                type="text"
                value={form.upiId}
                onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                placeholder="creator@okaxis"
                className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="text-slate-400">
              Bank name
              <input
                type="text"
                value={form.bankName}
                onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                placeholder="Union Bank of India"
                className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="text-slate-400">
              IFSC code
              <input
                type="text"
                value={form.ifsc}
                onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
                placeholder="UBIN0532410"
                className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white font-mono"
              />
            </label>
            <label className="text-slate-400 sm:col-span-2">
              Bank account number
              <input
                type="text"
                value={form.accountNumber}
                onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                placeholder="15-digit account number"
                className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white font-mono tabular-nums"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
            <label className="flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={form.autoSettle}
                onChange={(e) => setForm({ ...form, autoSettle: e.target.checked })}
                className="accent-blue-500"
              />
              Auto-settle weekly payouts
            </label>
            <select
              aria-label="Default payout method"
              value={form.defaultMethod}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultMethod: e.target.value as PayoutSettings['defaultMethod'],
                })
              }
              className="bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              <option value="UPI Direct">UPI Direct</option>
              <option value="Razorpay + Bank">Razorpay + Bank</option>
            </select>
          </div>

          {settingsErr && <p className="text-xs text-rose-300">{settingsErr}</p>}
          {settingsMsg && (
            <p className="text-xs text-emerald-400 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" />
              {settingsMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={savingSettings}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-medium text-white"
          >
            {savingSettings ? 'Saving...' : 'Save Payment Details'}
          </button>
        </form>

        <form
          onSubmit={handleRequestPayout}
          className="bg-[#0E131E] border border-[#1E2638] rounded-xl p-6 flex flex-col gap-4"
        >
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Withdraw Earnings
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Minimum withdrawal ₹100. Available balance:{' '}
              <span className="text-white tabular-nums">
                {formatRupees(totals.availableBalanceInr)}
              </span>
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <div className="text-slate-400">
              <span>Withdrawal method</span>
              <div className="mt-1.5 flex gap-2" role="group" aria-label="Withdrawal method">
                {(['UPI Direct', 'Bank Transfer (IMPS)'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={withdrawMethod === m}
                    onClick={() => setWithdrawMethod(m)}
                    className={`flex-1 py-2 px-3 rounded-lg border text-xs font-medium ${
                      withdrawMethod === m
                        ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                        : 'bg-[#131926] border-[#243047] text-slate-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-slate-400">
              Amount (INR)
              <input
                type="number"
                min={100}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder="e.g. 500"
                className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white tabular-nums"
              />
            </label>

            <p className="text-slate-400">
              Destination:{' '}
              <span className="text-slate-200 font-mono">
                {withdrawMethod === 'UPI Direct'
                  ? settings.upiId || 'Not configured'
                  : settings.accountNumber
                    ? `${settings.bankName || 'Union Bank'} ${maskAccountNumber(settings.accountNumber)}`
                    : 'Not configured'}
              </span>
            </p>
          </div>

          <div className="pt-3 border-t border-[#1A2232] text-xs space-y-1.5 text-slate-400">
            <div className="flex justify-between">
              <span>UPI Direct settlement</span>
              <span className="text-slate-200">Instant (0% MDR)</span>
            </div>
            <div className="flex justify-between">
              <span>Union Bank IMPS</span>
              <span className="text-slate-200">1–2 business days</span>
            </div>
            <div className="flex justify-between tabular-nums">
              <span>Net earned to date</span>
              <span className="text-slate-200">{formatRupees(totals.netEarnedInr)}</span>
            </div>
          </div>

          {payoutErr && <p className="text-xs text-rose-300">{payoutErr}</p>}
          {payoutMsg && (
            <p className="text-xs text-emerald-400 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" />
              {payoutMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={requesting}
            className="mt-auto px-4 py-2.5 rounded-lg bg-[#1A2438] hover:bg-[#23314D] border border-[#2D3E5E] text-xs font-medium text-white flex items-center justify-center gap-1.5"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            {requesting ? 'Submitting...' : 'Request Payout'}
          </button>
        </form>
      </div>

      {/* Orders & Refunds Ledger */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-white">
            Orders & Transactions
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={orderQuery}
              onChange={(e) => setOrderQuery(e.target.value)}
              placeholder="Search orders..."
              className="bg-[#121724] border border-[#243047] rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
            />
            <div className="flex gap-1 p-1 bg-[#121724] rounded-lg">
              {(['all', 'paid', 'refunded'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOrderFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded capitalize ${
                    orderFilter === st ? 'bg-[#222C42] text-white' : 'text-slate-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#243047] text-xs text-slate-300 hover:text-white"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="border border-[#1E2638] rounded-xl p-8 text-center text-sm text-slate-400">
            No matching orders yet. Buy or list a poster, template, or eBook to see transactions here.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#1E2638] rounded-xl">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#111622] text-xs text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Reference</th>
                  <th className="py-3 px-4 font-medium">Item</th>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Method</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2232]">
                {filteredOrders.map((p) => (
                  <tr key={p.id} className="hover:bg-[#101623]">
                    <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums">
                      {p.reference}
                    </td>
                    <td className="py-3 px-4 text-white">{p.templateTitle}</td>
                    <td className="py-3 px-4 text-xs text-slate-400 capitalize">
                      {p.productType || 'template'}
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs">{p.method}</td>
                    <td className="py-3 px-4 text-right font-mono text-slate-100 tabular-nums">
                      {formatRupees(p.amountInr)}
                    </td>
                    <td
                      className={`py-3 px-4 text-xs font-medium capitalize ${
                        p.status === 'paid'
                          ? 'text-emerald-400'
                          : p.status === 'refunded'
                            ? 'text-amber-300'
                            : 'text-slate-300'
                      }`}
                    >
                      {p.status}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {p.status === 'paid' ? (
                        <button
                          type="button"
                          onClick={() => void onUpdateOrderStatus(p.id, 'refunded')}
                          className="inline-flex items-center gap-1 text-xs text-amber-300 hover:text-amber-200"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Refund
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onUpdateOrderStatus(p.id, 'paid')}
                          className="text-xs text-blue-400 hover:text-blue-300"
                        >
                          Mark Paid
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Payout History */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-semibold text-white">Payout History</h2>
        {payouts.length === 0 ? (
          <div className="border border-[#1E2638] rounded-xl p-6 text-sm text-slate-400">
            No payout withdrawals requested yet.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#1E2638] rounded-xl">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#111622] text-xs text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Reference</th>
                  <th className="py-3 px-4 font-medium">Method</th>
                  <th className="py-3 px-4 font-medium">Destination</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2232]">
                {payouts.map((po) => (
                  <tr key={po.id} className="hover:bg-[#101623]">
                    <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums">
                      {po.reference}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300">{po.method}</td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-400">
                      {po.destination}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-100 tabular-nums">
                      {formatRupees(po.amountInr)}
                    </td>
                    <td
                      className={`py-3 px-4 text-xs font-medium capitalize ${
                        po.status === 'settled' ? 'text-emerald-400' : 'text-blue-300'
                      }`}
                    >
                      {po.status}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {po.status === 'processing' && (
                        <button
                          type="button"
                          onClick={() => void onUpdatePayoutStatus(po.id, 'settled')}
                          className="text-xs text-emerald-400 hover:text-emerald-300"
                        >
                          Mark Settled
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, FileDown, Smartphone, X } from 'lucide-react';
import type {
  DesignTemplate,
  PayoutRecord,
  PayoutSettings,
  ProductType,
  PurchaseRecord,
  TemplateCategory,
} from '../types';
import { buildUpiDeepLink, formatInr } from '../utils/canvasMath';
import { downloadEbookAsPdf } from '../utils/exportCanvas';
import { computeSellerPayoutBreakdown, isValidUpiId } from '../utils/validation';
import PaymentsManager from './PaymentsManager';

interface TemplatesMarketplaceProps {
  templates: DesignTemplate[];
  purchases: PurchaseRecord[];
  payouts: PayoutRecord[];
  payoutSettings: PayoutSettings;
  activeDesign: DesignTemplate;
  onUseTemplate: (tpl: DesignTemplate) => void;
  onPublishTemplate: (tpl: DesignTemplate) => Promise<void>;
  onRecordPurchase: (record: {
    templateId: string;
    templateTitle: string;
    productType?: ProductType;
    amountInr: number;
    method: 'UPI Direct' | 'Razorpay Checkout';
    upiId?: string;
  }) => Promise<void>;
  onSavePayoutSettings: (next: PayoutSettings) => Promise<void>;
  onUpdateOrderStatus: (id: string, status: PurchaseRecord['status']) => Promise<void>;
  onRequestPayout: (payload: {
    amountInr: number;
    method: 'UPI Direct' | 'Bank Transfer (IMPS)';
    destination: string;
  }) => Promise<void>;
  onUpdatePayoutStatus: (id: string, status: PayoutRecord['status']) => Promise<void>;
  initialPublishOpen?: boolean;
  onClosePublish?: () => void;
}

const FILTERS: Array<'All' | TemplateCategory> = [
  'All',
  'Instagram Post',
  'Instagram Reel',
  'Menu',
  'Wedding Card',
  'Festival Poster',
];

const PRODUCT_TYPE_LABEL: Record<ProductType, string> = {
  poster: 'Poster',
  template: 'Template',
  ebook: 'eBook',
};

function resolveProductType(tpl: DesignTemplate): ProductType {
  if (tpl.productType) return tpl.productType;
  if (tpl.category === 'eBook') return 'ebook';
  if (tpl.category === 'Festival Poster') return 'poster';
  return 'template';
}

export default function TemplatesMarketplace({
  templates,
  purchases,
  payouts,
  payoutSettings,
  activeDesign,
  onUseTemplate,
  onPublishTemplate,
  onRecordPurchase,
  onSavePayoutSettings,
  onUpdateOrderStatus,
  onRequestPayout,
  onUpdatePayoutStatus,
  initialPublishOpen = false,
  onClosePublish,
}: TemplatesMarketplaceProps) {
  const [productFilter, setProductFilter] = useState<'all' | ProductType>('all');
  const [filter, setFilter] = useState<'All' | TemplateCategory>('All');
  const [subTab, setSubTab] = useState<'browse' | 'payments' | 'purchases' | 'setup'>('browse');
  const [checkoutTarget, setCheckoutTarget] = useState<DesignTemplate | null>(null);
  const [payMethod, setPayMethod] = useState<'UPI Direct' | 'Razorpay Checkout'>('UPI Direct');
  const [buyerUpi, setBuyerUpi] = useState('');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);

  const [publishOpen, setPublishOpen] = useState(initialPublishOpen);
  const [sellType, setSellType] = useState<ProductType>(() => resolveProductType(activeDesign));
  const [sellPrice, setSellPrice] = useState(199);
  const [sellUpi, setSellUpi] = useState(payoutSettings.upiId || 'creator@okaxis');
  const [sellDesc, setSellDesc] = useState(
    activeDesign.description || 'Editable multi-layer product ready for instant download.'
  );
  const [sellError, setSellError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPublishOpen) {
      setSellType(resolveProductType(activeDesign));
      setSellUpi(payoutSettings.upiId || 'creator@okaxis');
      setSellDesc(
        activeDesign.description || 'Editable multi-layer product ready for instant download.'
      );
      setPublishOpen(true);
    }
  }, [initialPublishOpen, activeDesign, payoutSettings.upiId]);

  const ownedIds = new Set(
    purchases.filter((p) => p.status !== 'refunded').map((p) => p.templateId)
  );

  const filtered = templates.filter((t) => {
    const pType = resolveProductType(t);
    const matchesProduct = productFilter === 'all' || pType === productFilter;
    const matchesCategory =
      productFilter === 'ebook' || filter === 'All' || t.category === filter;
    return matchesProduct && matchesCategory;
  });

  const payout = computeSellerPayoutBreakdown(sellPrice);

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutTarget) return;
    if (payMethod === 'UPI Direct' && !isValidUpiId(buyerUpi)) {
      setCheckoutError('Enter a valid UPI ID (for example name@okaxis).');
      return;
    }
    setCheckoutError(null);
    setCheckoutBusy(true);
    try {
      await onRecordPurchase({
        templateId: checkoutTarget.id,
        templateTitle: checkoutTarget.title,
        productType: resolveProductType(checkoutTarget),
        amountInr: checkoutTarget.priceInr,
        method: payMethod,
        upiId: payMethod === 'UPI Direct' ? buyerUpi.trim() : undefined,
      });
      const bought = checkoutTarget;
      setCheckoutTarget(null);
      setBuyerUpi('');
      onUseTemplate({ ...bought, purchased: true });
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidUpiId(sellUpi)) {
      setSellError('Enter a valid payout UPI ID (e.g. name@okaxis).');
      return;
    }
    if (sellPrice < 0 || sellPrice > 25000) {
      setSellError('Price must be between ₹0 and ₹25,000.');
      return;
    }
    setSellError(null);
    await onPublishTemplate({
      ...activeDesign,
      id: `${sellType}-${Date.now()}`,
      productType: sellType,
      category:
        sellType === 'ebook'
          ? 'eBook'
          : activeDesign.category === 'eBook'
            ? sellType === 'poster'
              ? 'Festival Poster'
              : 'Instagram Post'
            : activeDesign.category,
      priceInr: Math.round(sellPrice),
      author: activeDesign.author || 'Studio Creator',
      authorUpi: sellUpi.trim(),
      description:
        sellDesc.trim() ||
        `Editable KMARTSTYLE ${PRODUCT_TYPE_LABEL[sellType].toLowerCase()}.`,
      purchased: true,
      createdAt: new Date().toISOString(),
    });
    setPublishOpen(false);
    onClosePublish?.();
  };

  const handleDownloadEbook = async (tpl: DesignTemplate) => {
    await downloadEbookAsPdf({
      title: tpl.title,
      author: tpl.author || 'Studio Creator',
      description: tpl.description || '',
      backgroundColor: tpl.backgroundColor,
      chapters:
        tpl.ebookChapters && tpl.ebookChapters.length > 0
          ? tpl.ebookChapters
          : [{ title: 'Overview', content: tpl.description || '' }],
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-8 border-b border-[#1E2638]">
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">
            Marketplace & Payments
          </h1>
          <p className="mt-2 text-sm text-slate-400 max-w-lg">
            Buy and sell posters, editable templates, and digital eBooks in INR. Manage UPI and bank payouts with zero mandatory subscriptions.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0 flex-nowrap overflow-x-auto">
          <div className="flex gap-1 p-1 bg-[#121724] rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setSubTab('browse')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'browse' ? 'bg-[#222C42] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Browse
            </button>
            <button
              type="button"
              onClick={() => setSubTab('payments')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'payments' ? 'bg-[#222C42] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Payments
            </button>
            <button
              type="button"
              onClick={() => setSubTab('purchases')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'purchases' ? 'bg-[#222C42] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Purchases ({purchases.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('setup')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'setup' ? 'bg-[#222C42] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Android & Backend Plan
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setSellType(resolveProductType(activeDesign));
              setPublishOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap"
          >
            List Product
          </button>
        </div>
      </div>

      {subTab === 'browse' && (
        <>
          <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex gap-1 p-1 bg-[#121724] rounded-lg w-fit" role="tablist" aria-label="Product type filter">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'poster', label: 'Poster' },
                  { id: 'template', label: 'Template' },
                  { id: 'ebook', label: 'eBook' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={productFilter === t.id}
                  onClick={() => {
                    setProductFilter(t.id);
                    if (t.id === 'ebook') setFilter('All');
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    productFilter === t.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {productFilter !== 'ebook' && (
              <div className="flex flex-wrap gap-1.5">
                {FILTERS.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      filter === cat
                        ? 'bg-blue-600/20 text-blue-200 border border-blue-500/50'
                        : 'bg-[#111622] text-slate-400 border border-[#1E2638] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((tpl) => {
              const pType = resolveProductType(tpl);
              const isOwned = tpl.priceInr === 0 || tpl.purchased || ownedIds.has(tpl.id);
              const chapterCount = tpl.ebookChapters?.length ?? 0;
              return (
                <article
                  key={tpl.id}
                  className="bg-[#0F1420] border border-[#1E2638] rounded-xl overflow-hidden flex flex-col"
                >
                  <div
                    className="h-56 relative overflow-hidden flex items-center justify-center p-6"
                    style={{ backgroundColor: tpl.backgroundColor }}
                  >
                    {tpl.previewImage ? (
                      <img
                        src={tpl.previewImage}
                        alt={tpl.title}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="relative text-center px-4">
                        <p className="text-[11px] uppercase tracking-wider text-blue-300 mb-2">
                          {pType === 'ebook' ? 'Digital eBook · A4 PDF' : tpl.category}
                        </p>
                        <p className="font-display text-2xl font-bold text-white leading-tight">
                          {tpl.title}
                        </p>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0A0D14]/85 via-transparent to-transparent" />
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex items-center flex-wrap gap-2 text-xs text-slate-400 mb-1.5">
                      <span className="text-blue-300">{PRODUCT_TYPE_LABEL[pType]}</span>
                      <span aria-hidden="true">·</span>
                      {pType === 'ebook' ? (
                        <span className="tabular-nums">
                          {chapterCount} {chapterCount === 1 ? 'chapter' : 'chapters'}
                        </span>
                      ) : (
                        <span className="tabular-nums">{tpl.width}×{tpl.height}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{tpl.author}</span>
                    </div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      {tpl.title}
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-400 leading-relaxed flex-1">
                      {tpl.description}
                    </p>
                    <div className="mt-5 pt-4 border-t border-[#1C2434] flex items-center justify-between gap-2">
                      <span className="text-base font-semibold text-white tabular-nums">
                        {formatInr(tpl.priceInr)}
                      </span>
                      {isOwned ? (
                        <div className="flex items-center gap-2">
                          {pType === 'ebook' && (
                            <button
                              type="button"
                              onClick={() => void handleDownloadEbook(tpl)}
                              className="flex items-center gap-1 px-3 py-2 rounded-lg border border-[#26324A] hover:border-blue-500/60 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              Download PDF
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onUseTemplate(tpl)}
                            className="px-3.5 py-2 rounded-lg bg-[#1A2438] hover:bg-[#23314D] text-xs font-medium text-white transition-colors whitespace-nowrap"
                          >
                            Open in Studio
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCheckoutTarget(tpl);
                            setCheckoutError(null);
                          }}
                          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap"
                        >
                          Buy with UPI
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {subTab === 'payments' && (
        <div className="py-8">
          <PaymentsManager
            purchases={purchases}
            payouts={payouts}
            settings={payoutSettings}
            onSaveSettings={onSavePayoutSettings}
            onUpdateOrderStatus={onUpdateOrderStatus}
            onRequestPayout={onRequestPayout}
            onUpdatePayoutStatus={onUpdatePayoutStatus}
          />
        </div>
      )}

      {subTab === 'purchases' && (
        <div className="py-8">
          {purchases.length === 0 ? (
            <div className="border border-[#1E2638] rounded-xl p-10 text-center">
              <p className="text-sm text-slate-300">No template purchases recorded yet.</p>
              <button
                type="button"
                onClick={() => setSubTab('browse')}
                className="mt-4 px-4 py-2 rounded-lg bg-blue-600 text-xs font-medium text-white"
              >
                Browse Templates
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#1E2638] rounded-xl">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#111622] text-xs text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Reference</th>
                    <th className="py-3 px-4 font-medium">Product</th>
                    <th className="py-3 px-4 font-medium">Type</th>
                    <th className="py-3 px-4 font-medium">Method</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2232]">
                  {purchases.map((p) => (
                    <tr key={p.id} className="hover:bg-[#101623]">
                      <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums">
                        {p.reference}
                      </td>
                      <td className="py-3 px-4 text-white">{p.templateTitle}</td>
                      <td className="py-3 px-4 text-slate-400">
                        {PRODUCT_TYPE_LABEL[p.productType ?? 'template']}
                      </td>
                      <td className="py-3 px-4 text-slate-400">{p.method}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-100 tabular-nums">
                        {formatInr(p.amountInr)}
                      </td>
                      <td
                        className={`py-3 px-4 text-xs font-medium capitalize ${
                          p.status === 'refunded'
                            ? 'text-rose-300'
                            : p.status === 'pending'
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                        }`}
                      >
                        {p.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'setup' && (
        <div className="py-8 grid grid-cols-1 md:grid-cols-2 gap-8">
          <section className="border border-[#1E2638] rounded-xl p-6 bg-[#0E131E]">
            <h2 className="font-display text-xl font-semibold text-white">
              01. Lightweight Backend & Payout Flow
            </h2>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              Low-cost architecture built around Express + local JSON/SQLite or free-tier managed storage, zero mandatory monthly subscriptions.
            </p>
            <dl className="mt-5 space-y-3 text-sm">
              <div className="pb-3 border-b border-[#1A2233]">
                <dt className="text-slate-200 font-medium">Template & Upload Storage</dt>
                <dd className="text-slate-400 mt-0.5">
                  Save editable JSON manifests plus compressed PNG previews in object storage with CDN caching.
                </dd>
              </div>
              <div className="pb-3 border-b border-[#1A2233]">
                <dt className="text-slate-200 font-medium">Accounts & Sign-In</dt>
                <dd className="text-slate-400 mt-0.5">
                  Mobile number + OTP as primary Indian sign-in flow, with optional Google Sign-In connected here via Firebase Auth.
                </dd>
              </div>
              <div>
                <dt className="text-slate-200 font-medium">Payments & Union Bank Payouts</dt>
                <dd className="text-slate-400 mt-0.5">
                  Support Razorpay UPI Checkout alongside direct UPI intent links (`upi://pay`) for zero-MDR settlements. Verify UTR/webhook signatures server-side before releasing paid template downloads, then batch creator payouts to Union Bank via IMPS/UPI.
                </dd>
              </div>
            </dl>
          </section>

          <section className="border border-[#1E2638] rounded-xl p-6 bg-[#0E131E]">
            <div className="flex items-center gap-2 text-white">
              <Smartphone className="w-5 h-5 text-blue-400" />
              <h2 className="font-display text-xl font-semibold">
                02. Android-First & Web Setup Guide
              </h2>
            </div>
            <ol className="mt-4 space-y-3 text-sm text-slate-300 list-decimal list-inside leading-relaxed">
              <li>
                Web: run <code className="font-mono text-xs text-blue-300">npm install && npm run dev</code> on Node 20+.
              </li>
              <li>
                Build static bundle with <code className="font-mono text-xs text-blue-300">npm run build</code> and deploy Express server (`npm start`).
              </li>
              <li>
                Android wrapper: wrap the responsive web app with Capacitor (<code className="font-mono text-xs text-blue-300">npx cap add android</code>) or React Native WebView for fast APK builds.
              </li>
              <li>
                Enable native UPI intent routing (<code className="font-mono text-xs text-blue-300">upi://pay</code>) inside AndroidManifest queries so GPay, PhonePe, and Paytm open seamlessly.
              </li>
              <li>
                Add your Razorpay webhook secret and SMS OTP provider key to server environment variables before accepting live payments.
              </li>
            </ol>
          </section>
        </div>
      )}

      {/* UPI / Razorpay Checkout Modal */}
      {checkoutTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-heading"
        >
          <form
            onSubmit={handleConfirmPurchase}
            className="w-full max-w-md bg-[#0F1420] border border-[#243047] rounded-xl p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="checkout-heading" className="font-display text-xl font-semibold text-white">
                  Complete Purchase
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {checkoutTarget.title} · {formatInr(checkoutTarget.priceInr)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close checkout"
                onClick={() => setCheckoutTarget(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 flex gap-2">
              {(['UPI Direct', 'Razorpay Checkout'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayMethod(m)}
                  className={`flex-1 py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    payMethod === m
                      ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                      : 'bg-[#131926] border-[#243047] text-slate-400'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            {payMethod === 'UPI Direct' && (
              <div className="mt-4">
                <label className="block text-xs text-slate-400 mb-1.5" htmlFor="buyer-upi">
                  Your UPI ID
                </label>
                <input
                  id="buyer-upi"
                  type="text"
                  value={buyerUpi}
                  onChange={(e) => setBuyerUpi(e.target.value)}
                  placeholder="name@okaxis"
                  className="w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
                <a
                  href={buildUpiDeepLink({
                    pa: checkoutTarget.authorUpi || 'kmartstyle@okicici',
                    pn: 'KMARTSTYLE Studio',
                    am: checkoutTarget.priceInr,
                    tn: checkoutTarget.title,
                  })}
                  className="mt-2.5 inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
                >
                  Open UPI app link
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            <p className="mt-4 text-xs text-slate-400 leading-relaxed">
              This records the transaction locally in preview mode so you can unlock and edit the template immediately.
            </p>

            {checkoutError && (
              <p className="mt-3 text-xs text-rose-300">{checkoutError}</p>
            )}

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCheckoutTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={checkoutBusy}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
              >
                <Check className="w-3.5 h-3.5" />
                {checkoutBusy ? 'Processing...' : `Pay ${formatInr(checkoutTarget.priceInr)}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* List / Sell Template Modal */}
      {publishOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-heading"
        >
          <form
            onSubmit={handlePublishSubmit}
            className="w-full max-w-md bg-[#0F1420] border border-[#243047] rounded-xl p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="publish-heading" className="font-display text-xl font-semibold text-white">
                  List {PRODUCT_TYPE_LABEL[sellType]} for Sale
                </h2>
                <p className="text-xs text-slate-400 mt-1">{activeDesign.title}</p>
              </div>
              <button
                type="button"
                aria-label="Close publish dialog"
                onClick={() => {
                  setPublishOpen(false);
                  onClosePublish?.();
                }}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 space-y-3 text-xs">
              <div>
                <span className="block text-slate-400 mb-1.5">Product type</span>
                <div className="flex gap-1 p-1 bg-[#131926] rounded-lg">
                  {(['poster', 'template', 'ebook'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSellType(t)}
                      className={`flex-1 py-1.5 rounded-md font-medium transition-colors ${
                        sellType === t
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {PRODUCT_TYPE_LABEL[t]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block text-slate-400">
                Price (INR)
                <input
                  type="number"
                  min={0}
                  max={25000}
                  value={sellPrice}
                  onChange={(e) => setSellPrice(Number(e.target.value) || 0)}
                  className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white tabular-nums"
                />
              </label>
              <label className="block text-slate-400">
                Creator payout UPI ID
                <input
                  type="text"
                  value={sellUpi}
                  onChange={(e) => setSellUpi(e.target.value)}
                  className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-slate-400">
                Short description
                <textarea
                  rows={2}
                  value={sellDesc}
                  onChange={(e) => setSellDesc(e.target.value)}
                  className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white"
                />
              </label>
            </div>

            <div className="mt-4 pt-3 border-t border-[#1E2638] text-xs space-y-1.5 tabular-nums">
              <div className="flex justify-between text-slate-400">
                <span>Platform fee (8%)</span>
                <span>{formatInr(payout.platformFeeInr)}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Gateway fee (2%)</span>
                <span>{formatInr(payout.gatewayFeeInr)}</span>
              </div>
              <div className="flex justify-between text-white font-semibold">
                <span>Net payout to creator</span>
                <span>{formatInr(payout.netSellerInr)}</span>
              </div>
            </div>

            {sellError && <p className="mt-3 text-xs text-rose-300">{sellError}</p>}

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPublishOpen(false);
                  onClosePublish?.();
                }}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
              >
                Publish {PRODUCT_TYPE_LABEL[sellType]}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

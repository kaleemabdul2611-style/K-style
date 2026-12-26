import React, { Suspense, lazy, useEffect, useState } from 'react';
import { INITIAL_TEMPLATES } from './data/templates';
import type {
  DesignTemplate,
  PayoutRecord,
  PayoutSettings,
  ProductType,
  PurchaseRecord,
  StudioSessionUser,
  StudioView,
  WaitlistSignup,
} from './types';
import StudioEditor from './components/StudioEditor';

const loadTemplates = () => import('./components/TemplatesMarketplace');
const loadTrainer = () => import('./components/VoiceTrainer');
const loadRoastery = () => import('./components/RoasteryLaunch');
const loadGmail = () => import('./components/GmailWorkspace');
const loadAccount = () => import('./components/AccountModal');

const TemplatesMarketplace = lazy(loadTemplates);
const VoiceTrainer = lazy(loadTrainer);
const RoasteryLaunch = lazy(loadRoastery);
const GmailWorkspace = lazy(loadGmail);
const AccountModal = lazy(loadAccount);

function prefetchView(view: StudioView): void {
  if (view === 'templates') void loadTemplates();
  else if (view === 'trainer') void loadTrainer();
  else if (view === 'roastery') void loadRoastery();
  else if (view === 'gmail') void loadGmail();
}

function ViewFallback() {
  return (
    <div className="flex items-center justify-center min-h-[40vh] text-xs text-slate-400">
      Loading view…
    </div>
  );
}

const STORAGE_KEYS = {
  design: 'kmartstyle_active_design_v1',
  waitlist: 'kmartstyle_waitlist_v1',
  templates: 'kmartstyle_custom_templates_v1',
  purchases: 'kmartstyle_purchases_v1',
  payouts: 'kmartstyle_payouts_v1',
  payoutSettings: 'kmartstyle_payout_settings_v1',
  session: 'kmartstyle_session_v1',
};

const DEFAULT_PAYOUT_SETTINGS: PayoutSettings = {
  accountHolder: '',
  upiId: '',
  bankName: 'Union Bank of India',
  accountNumber: '',
  ifsc: '',
  defaultMethod: 'UPI Direct',
  autoSettle: false,
};

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [view, setView] = useState<StudioView>('studio');
  const [activeDesign, setActiveDesign] = useState<DesignTemplate>(() =>
    readLocal<DesignTemplate>(STORAGE_KEYS.design, INITIAL_TEMPLATES[0])
  );
  const [customTemplates, setCustomTemplates] = useState<DesignTemplate[]>(() =>
    readLocal<DesignTemplate[]>(STORAGE_KEYS.templates, [])
  );
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() =>
    readLocal<PurchaseRecord[]>(STORAGE_KEYS.purchases, [])
  );
  const [payouts, setPayouts] = useState<PayoutRecord[]>(() =>
    readLocal<PayoutRecord[]>(STORAGE_KEYS.payouts, [])
  );
  const [payoutSettings, setPayoutSettings] = useState<PayoutSettings>(() =>
    readLocal<PayoutSettings>(STORAGE_KEYS.payoutSettings, DEFAULT_PAYOUT_SETTINGS)
  );
  const [waitlist, setWaitlist] = useState<WaitlistSignup[]>(() =>
    readLocal<WaitlistSignup[]>(STORAGE_KEYS.waitlist, [])
  );
  const [sessionUser, setSessionUser] = useState<StudioSessionUser | null>(() =>
    readLocal<StudioSessionUser | null>(STORAGE_KEYS.session, null)
  );
  const [accountOpen, setAccountOpen] = useState(false);
  const [openPublishOnTemplates, setOpenPublishOnTemplates] = useState(false);

  // Single batched hydration request from Express in-memory cache on mount
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch('/api/bootstrap', { signal: controller.signal });
        if (!res.ok) return;
        const d = await res.json();
        if (Array.isArray(d.waitlist) && d.waitlist.length > 0) {
          setWaitlist(d.waitlist);
        }
        if (Array.isArray(d.templates) && d.templates.length > 0) {
          setCustomTemplates(d.templates);
        }
        if (Array.isArray(d.purchases) && d.purchases.length > 0) {
          setPurchases(d.purchases);
        }
        if (d.payoutSettings) {
          setPayoutSettings((prev) => ({ ...prev, ...d.payoutSettings }));
        }
        if (Array.isArray(d.payouts) && d.payouts.length > 0) {
          setPayouts(d.payouts);
        }
      } catch {
        // Fallback to localStorage state already hydrated
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.design, JSON.stringify(activeDesign));
    } catch {
      // ignore storage quota errors
    }
  }, [activeDesign]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.waitlist, JSON.stringify(waitlist));
    } catch {
      // ignore
    }
  }, [waitlist]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.templates, JSON.stringify(customTemplates));
    } catch {
      // ignore
    }
  }, [customTemplates]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.purchases, JSON.stringify(purchases));
    } catch {
      // ignore
    }
  }, [purchases]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.payouts, JSON.stringify(payouts));
    } catch {
      // ignore
    }
  }, [payouts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.payoutSettings, JSON.stringify(payoutSettings));
    } catch {
      // ignore
    }
  }, [payoutSettings]);

  useEffect(() => {
    try {
      if (sessionUser) {
        localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(sessionUser));
      } else {
        localStorage.removeItem(STORAGE_KEYS.session);
      }
    } catch {
      // ignore
    }
  }, [sessionUser]);

  const allTemplates = [...customTemplates, ...INITIAL_TEMPLATES];

  const handleAddWaitlistSignup = async (payload: {
    name: string;
    email: string;
    roastPreference: WaitlistSignup['roastPreference'];
    frequency: WaitlistSignup['frequency'];
    neighborhood: string;
  }) => {
    const res = await fetch('/api/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save signup.');
    const saved = data.signup as WaitlistSignup;
    setWaitlist((prev) =>
      prev.some((x) => x.email === saved.email) ? prev : [saved, ...prev]
    );
    return { signup: saved, duplicate: Boolean(data.duplicate) };
  };

  const handlePublishTemplate = async (tpl: DesignTemplate) => {
    const res = await fetch('/api/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tpl),
    });
    const data = await res.json();
    const record: DesignTemplate = res.ok && data.template ? data.template : tpl;
    setCustomTemplates((prev) => [record, ...prev]);
  };

  const handleRecordPurchase = async (payload: {
    templateId: string;
    templateTitle: string;
    productType?: ProductType;
    amountInr: number;
    method: 'UPI Direct' | 'Razorpay Checkout';
    upiId?: string;
  }) => {
    const res = await fetch('/api/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not complete checkout.');
    const rec = data.purchase as PurchaseRecord;
    setPurchases((prev) => [rec, ...prev]);
  };

  const handleSavePayoutSettings = async (next: PayoutSettings) => {
    const res = await fetch('/api/payout-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save payout settings.');
    setPayoutSettings((data.settings as PayoutSettings) ?? next);
  };

  const handleUpdateOrderStatus = async (
    id: string,
    status: PurchaseRecord['status']
  ) => {
    const res = await fetch(`/api/purchases/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not update order status.');
    const updated = data.purchase as PurchaseRecord;
    setPurchases((prev) => prev.map((p) => (p.id === id ? updated : p)));
  };

  const handleRequestPayout = async (payload: {
    amountInr: number;
    method: 'UPI Direct' | 'Bank Transfer (IMPS)';
    destination: string;
  }) => {
    const res = await fetch('/api/payouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not request payout.');
    const rec = data.payout as PayoutRecord;
    setPayouts((prev) => [rec, ...prev]);
  };

  const handleUpdatePayoutStatus = async (
    id: string,
    status: PayoutRecord['status']
  ) => {
    const res = await fetch(`/api/payouts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not update payout status.');
    const updated = data.payout as PayoutRecord;
    setPayouts((prev) => prev.map((po) => (po.id === id ? updated : po)));
  };

  const navItems: Array<{ id: StudioView; label: string }> = [
    { id: 'studio', label: 'Studio' },
    { id: 'templates', label: 'Templates' },
    { id: 'trainer', label: 'Voice Trainer' },
    { id: 'roastery', label: 'Roastery' },
    { id: 'gmail', label: 'Gmail' },
  ];

  return (
    <div className="min-h-screen bg-[#0A0D14] text-slate-100 flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 px-4 sm:px-6 bg-[#0A0D14]/95 backdrop-blur border-b border-[#1E2638] flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setView('studio')}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          KMARTSTYLE
        </button>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="flex items-center gap-4 sm:gap-6 overflow-x-auto">
          {navItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => prefetchView(item.id)}
                onFocus={() => prefetchView(item.id)}
                onClick={() => {
                  setView(item.id);
                  if (item.id !== 'templates') setOpenPublishOnTemplates(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'text-white border-blue-500'
                    : 'text-slate-400 border-transparent hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <button
          type="button"
          onMouseEnter={() => void loadAccount()}
          onFocus={() => void loadAccount()}
          onClick={() => setAccountOpen(true)}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          {sessionUser ? sessionUser.displayName.split(' ')[0] : 'Sign In'}
        </button>
      </header>

      <div className="flex-1">
        {view === 'studio' && (
          <StudioEditor
            design={activeDesign}
            onChange={setActiveDesign}
            onOpenPublish={() => {
              setOpenPublishOnTemplates(true);
              setView('templates');
            }}
          />
        )}

        <Suspense fallback={<ViewFallback />}>
          {view === 'templates' && (
            <TemplatesMarketplace
              templates={allTemplates}
              purchases={purchases}
              payouts={payouts}
              payoutSettings={payoutSettings}
              activeDesign={activeDesign}
              initialPublishOpen={openPublishOnTemplates}
              onClosePublish={() => setOpenPublishOnTemplates(false)}
              onUseTemplate={(tpl) => {
                setActiveDesign(tpl);
                setView('studio');
              }}
              onPublishTemplate={handlePublishTemplate}
              onRecordPurchase={handleRecordPurchase}
              onSavePayoutSettings={handleSavePayoutSettings}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onRequestPayout={handleRequestPayout}
              onUpdatePayoutStatus={handleUpdatePayoutStatus}
            />
          )}

          {view === 'trainer' && <VoiceTrainer />}

          {view === 'roastery' && (
            <RoasteryLaunch
              signups={waitlist}
              onAddSignup={handleAddWaitlistSignup}
            />
          )}

          {view === 'gmail' && <GmailWorkspace />}
        </Suspense>
      </div>

      {accountOpen && (
        <Suspense fallback={null}>
          <AccountModal
            user={sessionUser}
            onSignedIn={setSessionUser}
            onSignOut={() => {
              setSessionUser(null);
              void import('./services/firebaseAuth').then((m) => m.signOutGoogle());
            }}
            onClose={() => setAccountOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

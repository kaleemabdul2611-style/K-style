import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { WaitlistSignup } from '../types';
import { ROASTERY_BEANS_IMAGE, ROASTERY_HERO_IMAGE } from '../data/templates';
import { validateWaitlistInput } from '../utils/validation';

interface RoasteryLaunchProps {
  signups: WaitlistSignup[];
  onAddSignup: (payload: {
    name: string;
    email: string;
    roastPreference: WaitlistSignup['roastPreference'];
    frequency: WaitlistSignup['frequency'];
    neighborhood: string;
  }) => Promise<{ signup: WaitlistSignup; duplicate: boolean }>;
}

const PLANS = [
  {
    name: 'Morning Pour',
    cadence: '250g · Every 2 weeks',
    price: '₹620',
    desc: 'Single-origin filter roast rested 48 hours before doorstep drop.',
  },
  {
    name: 'Shared Table',
    cadence: '500g · Every 2 weeks',
    price: '₹1,140',
    desc: 'Balanced medium seasonal blend ideal for V60, AeroPress, or Moka pot.',
  },
  {
    name: 'Home Espresso',
    cadence: '500g · Weekly',
    price: '₹1,180',
    desc: 'Sweet, syrupy washed and natural lots profiled for milk drinks.',
  },
];

export default function RoasteryLaunch({ signups, onAddSignup }: RoasteryLaunchProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roastPreference, setRoastPreference] =
    useState<WaitlistSignup['roastPreference']>('Balanced Medium');
  const [frequency, setFrequency] =
    useState<WaitlistSignup['frequency']>('Every 2 Weeks');
  const [neighborhood, setNeighborhood] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedNotice(null);
    const check = validateWaitlistInput({ name, email });
    if (!check.ok) {
      setError(check.message);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const result = await onAddSignup({
        name: name.trim(),
        email: email.trim(),
        roastPreference,
        frequency,
        neighborhood: neighborhood.trim(),
      });
      setSubmittedNotice(
        result.duplicate
          ? `You're already on the founding list (${result.signup.email}).`
          : `Saved your spot, ${result.signup.name}. We'll email before our first roast day.`
      );
      setName('');
      setEmail('');
      setNeighborhood('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your signup.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#F5F1EB] text-[#1F1A16] min-h-[calc(100vh-65px)]">
      {/* Calm Hero Split */}
      <section className="max-w-6xl mx-auto px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
        <div>
          <p className="text-xs text-[#6B5B4D] tracking-wide">
            Neighborhood Small-Batch Roastery · Launching Spring 2027
          </p>
          <h1
            className="mt-4 font-serif-editorial text-4xl sm:text-5xl leading-[1.1] tracking-tight text-[#1E1712]"
            style={{ textWrap: 'balance' }}
          >
            Quiet mornings, roasted two blocks from your door.
          </h1>
          <p className="mt-5 text-base text-[#52463C] leading-relaxed max-w-lg">
            Every Tuesday we roast small lots from Chikmagalur and Coorg and deliver whole beans on Wednesday mornings—no long-term lock-ins, pause anytime.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <a
              href="#waitlist"
              className="px-6 py-3 rounded-lg bg-[#2B211A] hover:bg-[#3C2F26] text-sm font-medium text-[#FBF8F3] transition-colors whitespace-nowrap"
            >
              Join the Waitlist
            </a>
            <span className="text-sm text-[#6B5B4D] tabular-nums">
              {signups.length} {signups.length === 1 ? 'neighbor' : 'neighbors'} waiting
            </span>
          </div>
        </div>

        <div className="rounded-2xl overflow-hidden bg-[#E5DDD2] aspect-[16/10] shadow-sm">
          <img
            src={ROASTERY_HERO_IMAGE}
            alt="Sunlight streaming across a calm neighborhood coffee roastery pour-over counter"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {/* Subscription Offerings */}
      <section className="max-w-6xl mx-auto px-6 py-12 border-t border-[#E3DBD0]">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-12 items-start">
          <div className="rounded-2xl overflow-hidden bg-[#E5DDD2] aspect-[4/3]">
            <img
              src={ROASTERY_BEANS_IMAGE}
              alt="Freshly roasted whole coffee beans in a speckled ceramic bowl"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="space-y-6">
            <h2 className="font-serif-editorial text-3xl text-[#1E1712]">
              Simple subscription tiers
            </h2>
            <div className="divide-y divide-[#DFD6C9] border-t border-b border-[#DFD6C9]">
              {PLANS.map((plan) => (
                <div key={plan.name} className="py-5 flex items-baseline justify-between gap-6">
                  <div>
                    <h3 className="text-base font-semibold text-[#1E1712]">{plan.name}</h3>
                    <p className="text-xs text-[#6B5B4D] mt-0.5">{plan.cadence}</p>
                    <p className="text-sm text-[#52463C] mt-1.5 max-w-md leading-relaxed">
                      {plan.desc}
                    </p>
                  </div>
                  <span className="font-serif-editorial text-xl text-[#1E1712] tabular-nums shrink-0">
                    {plan.price}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Waitlist Form */}
      <section id="waitlist" className="max-w-6xl mx-auto px-6 py-16 border-t border-[#E3DBD0]">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-start">
          <div>
            <h2 className="font-serif-editorial text-3xl text-[#1E1712]">
              Reserve a founding roast bag
            </h2>
            <p className="mt-3 text-sm text-[#52463C] leading-relaxed max-w-md">
              We open subscriptions in small neighborhood batches so every bag arrives within 48 hours of roasting. Leave your details to be notified first.
            </p>

            {signups.length > 0 && (
              <div className="mt-8 pt-6 border-t border-[#DFD6C9]">
                <p className="text-xs text-[#6B5B4D] mb-3 tabular-nums">
                  Saved waitlist entries ({signups.length})
                </p>
                <ul className="space-y-2 text-sm">
                  {signups.slice(0, 6).map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-4 py-1.5 border-b border-[#E7E0D6]"
                    >
                      <span className="font-medium text-[#1E1712] truncate">{s.name}</span>
                      <span className="text-xs text-[#6B5B4D] whitespace-nowrap">
                        {s.roastPreference} · {s.frequency}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="bg-[#FAF8F4] border border-[#DDD4C6] rounded-2xl p-6 sm:p-8 space-y-4"
          >
            <div>
              <label htmlFor="wl-name" className="block text-xs font-medium text-[#52463C] mb-1.5">
                Full name
              </label>
              <input
                id="wl-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Asha Kulkarni"
                className="w-full bg-white border border-[#D4C9BA] rounded-lg px-3.5 py-2.5 text-sm text-[#1E1712] focus:outline-none focus:border-[#6B5B4D]"
              />
            </div>

            <div>
              <label htmlFor="wl-email" className="block text-xs font-medium text-[#52463C] mb-1.5">
                Email address
              </label>
              <input
                id="wl-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="asha@neighborhood.in"
                className="w-full bg-white border border-[#D4C9BA] rounded-lg px-3.5 py-2.5 text-sm text-[#1E1712] focus:outline-none focus:border-[#6B5B4D]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="wl-roast" className="block text-xs font-medium text-[#52463C] mb-1.5">
                  Roast preference
                </label>
                <select
                  id="wl-roast"
                  value={roastPreference}
                  onChange={(e) =>
                    setRoastPreference(e.target.value as WaitlistSignup['roastPreference'])
                  }
                  className="w-full bg-white border border-[#D4C9BA] rounded-lg px-3 py-2.5 text-sm text-[#1E1712]"
                >
                  <option value="Light & Floral">Light & Floral</option>
                  <option value="Balanced Medium">Balanced Medium</option>
                  <option value="Deep Espresso">Deep Espresso</option>
                </select>
              </div>
              <div>
                <label htmlFor="wl-freq" className="block text-xs font-medium text-[#52463C] mb-1.5">
                  Delivery cadence
                </label>
                <select
                  id="wl-freq"
                  value={frequency}
                  onChange={(e) =>
                    setFrequency(e.target.value as WaitlistSignup['frequency'])
                  }
                  className="w-full bg-white border border-[#D4C9BA] rounded-lg px-3 py-2.5 text-sm text-[#1E1712]"
                >
                  <option value="Weekly">Weekly</option>
                  <option value="Every 2 Weeks">Every 2 Weeks</option>
                  <option value="Monthly">Monthly</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="wl-area" className="block text-xs font-medium text-[#52463C] mb-1.5">
                Neighborhood (optional)
              </label>
              <input
                id="wl-area"
                type="text"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                placeholder="Indiranagar, Bandra, or Koramangala"
                className="w-full bg-white border border-[#D4C9BA] rounded-lg px-3.5 py-2.5 text-sm text-[#1E1712] focus:outline-none focus:border-[#6B5B4D]"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs text-rose-700 font-medium">
                {error}
              </p>
            )}

            {submittedNotice && (
              <p
                role="status"
                className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2"
              >
                <Check className="w-4 h-4 shrink-0" />
                {submittedNotice}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-lg bg-[#2B211A] hover:bg-[#3C2F26] disabled:opacity-60 text-sm font-medium text-[#FBF8F3] transition-colors"
            >
              {submitting ? 'Saving...' : 'Save My Spot'}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}

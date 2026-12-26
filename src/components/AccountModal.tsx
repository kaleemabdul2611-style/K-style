import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { StudioSessionUser } from '../types';
import { isValidIndianMobile } from '../utils/validation';
import { signInWithGoogleGmail } from '../services/firebaseAuth';

interface AccountModalProps {
  user: StudioSessionUser | null;
  onSignedIn: (user: StudioSessionUser) => void;
  onSignOut: () => void;
  onClose: () => void;
}

export default function AccountModal({
  user,
  onSignedIn,
  onSignOut,
  onClose,
}: AccountModalProps) {
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSendOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidIndianMobile(phone)) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    setError(null);
    setOtpSent(true);
  };

  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(otpCode.trim())) {
      setError('Enter the 4–6 digit OTP code to sign in (preview accepts any 4–6 digits).');
      return;
    }
    const clean = phone.replace(/\D/g, '').slice(-10);
    onSignedIn({
      mode: 'mobile_otp',
      displayName: `+91 ${clean.slice(0, 5)} ${clean.slice(5)}`,
      phone: `+91${clean}`,
    });
    onClose();
  };

  const handleGoogleLogin = async () => {
    setBusy(true);
    setError(null);
    try {
      const { user: gUser } = await signInWithGoogleGmail();
      onSignedIn({
        mode: 'google',
        displayName: gUser.displayName || gUser.email || 'Google Account',
        email: gUser.email ?? undefined,
        photoURL: gUser.photoURL ?? undefined,
      });
      onClose();
    } catch {
      setError('Google sign-in was cancelled or blocked.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-heading"
    >
      <div className="w-full max-w-sm bg-[#0F1420] border border-[#243047] rounded-xl p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="account-heading" className="font-display text-xl font-semibold text-white">
            {user ? 'Your Account' : 'Sign In'}
          </h2>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {user ? (
          <div className="mt-5 space-y-4">
            <div className="p-3 rounded-lg bg-[#131926] border border-[#222B3F] text-sm">
              <p className="font-medium text-white">{user.displayName}</p>
              <p className="text-xs text-slate-400 mt-0.5">
                {user.mode === 'google' ? user.email : 'Mobile OTP Session'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSignOut();
                onClose();
              }}
              className="w-full py-2.5 rounded-lg border border-[#2A3752] text-xs font-medium text-slate-200 hover:text-white"
            >
              Sign out
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {!otpSent ? (
              <form onSubmit={handleSendOtp} className="space-y-3 text-xs">
                <label className="block text-slate-400">
                  Mobile number (India +91)
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="98765 43210"
                    className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </label>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                >
                  Send OTP
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3 text-xs">
                <p className="text-slate-400">
                  Preview mode: enter any 4–6 digit OTP to sign in with {phone}.
                </p>
                <label className="block text-slate-400">
                  OTP code
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white font-mono tracking-widest"
                  />
                </label>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                >
                  Verify & Continue
                </button>
              </form>
            )}

            <div className="pt-4 border-t border-[#1E2638] space-y-2.5 text-center">
              <p className="text-xs text-slate-500">Or continue optionally with Google</p>
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleLogin}
                className="gsi-material-button w-full"
              >
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg viewBox="0 0 48 48" style={{ display: 'block' }}>
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">Sign in with Google</span>
                </div>
              </button>
            </div>

            {error && <p className="text-xs text-rose-300 text-center">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

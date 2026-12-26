import React, { useEffect, useState } from 'react';
import { LogOut, Mail, RefreshCw, Send, X } from 'lucide-react';
import type { GmailMessageSummary } from '../types';
import {
  getCachedAccessToken,
  initGmailAuth,
  signInWithGoogleGmail,
  signOutGoogle,
} from '../services/firebaseAuth';
import type { User } from 'firebase/auth';

function GoogleSignInButton({
  onClick,
  disabled,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="gsi-material-button"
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
        <span className="gsi-material-button-contents">{label}</span>
      </div>
    </button>
  );
}

export default function GmailWorkspace() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);

  // Compose & mandatory confirmation dialog
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendStatus, setSendStatus] = useState<string | null>(null);

  const fetchInbox = async (token: string) => {
    setLoadingInbox(true);
    setInboxError(null);
    try {
      const res = await fetch('/api/gmail/messages', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setNeedsAuth(true);
        setAccessToken(null);
        setAuthNotice('Your Gmail session expired. Please sign in again.');
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load Gmail messages.');
      setMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch (err) {
      setInboxError(err instanceof Error ? err.message : 'Failed to load messages.');
    } finally {
      setLoadingInbox(false);
    }
  };

  useEffect(() => {
    const unsub = initGmailAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void fetchInbox(token);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  const handleLogin = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await signInWithGoogleGmail();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
      await fetchInbox(result.accessToken);
    } catch {
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogle();
    setMessages([]);
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
  };

  const handleRequestSend = (e: React.FormEvent) => {
    e.preventDefault();
    setSendStatus(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to.trim())) {
      setSendStatus('Please enter a valid recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setSendStatus('Please enter a subject line before sending.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmedSend = async () => {
    const token = accessToken || getCachedAccessToken();
    if (!token) {
      setConfirmOpen(false);
      setNeedsAuth(true);
      return;
    }
    setSending(true);
    setSendStatus(null);
    try {
      const res = await fetch('/api/gmail/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ to: to.trim(), subject: subject.trim(), body }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send email.');
      setSendStatus('Email sent successfully.');
      setTo('');
      setSubject('');
      setBody('');
      setConfirmOpen(false);
      void fetchInbox(token);
    } catch (err) {
      setSendStatus(err instanceof Error ? err.message : 'Failed to send email.');
      setConfirmOpen(false);
    } finally {
      setSending(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-24 text-center text-sm text-slate-400">
        Checking Google account status...
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="max-w-xl mx-auto px-6 py-20 text-center">
        <div className="border border-[#1E2638] bg-[#0E131E] rounded-2xl p-10">
          <Mail className="w-8 h-8 text-blue-400 mx-auto" />
          <h1 className="mt-4 font-display text-2xl font-bold text-white">
            Connect Gmail
          </h1>
          <p className="mt-2.5 text-sm text-slate-400 leading-relaxed">
            Sign in with your Google account to read recent messages and send order confirmations or studio receipts with your permission.
          </p>
          {authNotice && (
            <p className="mt-4 text-xs text-amber-300">{authNotice}</p>
          )}
          <div className="mt-6 flex justify-center">
            <GoogleSignInButton onClick={handleLogin} disabled={isSigningIn} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-8">
      <section>
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-[#1E2638]">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Gmail Inbox</h1>
            <p className="text-xs text-slate-400 mt-0.5">{user?.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => accessToken && void fetchInbox(accessToken)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141C2B] border border-[#243047] text-xs text-slate-200 hover:text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingInbox ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#243047] text-xs text-slate-300 hover:text-white"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>

        {inboxError && (
          <div className="mt-4 p-3 rounded-lg bg-rose-950/50 border border-rose-800/60 text-xs text-rose-200">
            {inboxError}
          </div>
        )}

        <div className="mt-4 divide-y divide-[#1A2233]">
          {loadingInbox ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="py-4 space-y-2 animate-pulse">
                <div className="h-4 w-1/3 bg-[#151C2B] rounded" />
                <div className="h-3 w-2/3 bg-[#121826] rounded" />
              </div>
            ))
          ) : messages.length === 0 ? (
            <p className="py-12 text-sm text-slate-400">
              No messages found in your inbox.
            </p>
          ) : (
            messages.map((msg) => (
              <article key={msg.id} className="py-4">
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="text-sm font-semibold text-white truncate">{msg.subject}</h2>
                  <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                    {msg.date ? new Date(msg.date).toLocaleDateString() : ''}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5 truncate">{msg.from}</p>
                <p className="text-xs text-slate-300 mt-1.5 line-clamp-2 leading-relaxed">
                  {msg.snippet}
                </p>
              </article>
            ))
          )}
        </div>
      </section>

      <aside className="border border-[#1E2638] bg-[#0E131E] rounded-xl p-6 h-fit">
        <h2 className="font-display text-lg font-semibold text-white mb-4">
          Send Receipt or Update
        </h2>
        <form onSubmit={handleRequestSend} className="space-y-3 text-xs">
          <label className="block text-slate-400">
            To
            <input
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="buyer@example.com"
              className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="block text-slate-400">
            Subject
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Your KMARTSTYLE Studio template receipt"
              className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="block text-slate-400">
            Message
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Thank you for your order..."
              className="mt-1 w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </label>
          {sendStatus && (
            <p className="text-xs text-blue-300">{sendStatus}</p>
          )}
          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center justify-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            Review & Send Email
          </button>
        </form>
      </aside>

      {/* Mandatory Confirmation Dialog before sending email */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
        >
          <div className="w-full max-w-md bg-[#0F1420] border border-[#243047] rounded-xl p-6">
            <div className="flex items-start justify-between gap-4">
              <h3 id="gmail-confirm-title" className="font-display text-lg font-semibold text-white">
                Send this email via Gmail?
              </h3>
              <button
                type="button"
                aria-label="Close confirmation"
                onClick={() => setConfirmOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 text-xs space-y-2 text-slate-300">
              <p><span className="text-slate-500">To:</span> {to}</p>
              <p><span className="text-slate-500">Subject:</span> {subject}</p>
              <p className="pt-2 border-t border-[#1E2638] whitespace-pre-wrap max-h-32 overflow-y-auto">
                {body || '(Empty message body)'}
              </p>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleConfirmedSend()}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-medium text-white"
              >
                {sending ? 'Sending...' : 'Confirm & Send'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

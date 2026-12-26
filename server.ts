import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

interface StoreData {
  waitlist: Array<{
    id: string;
    name: string;
    email: string;
    roastPreference: string;
    frequency: string;
    neighborhood?: string;
    createdAt: string;
  }>;
  templates: Array<Record<string, unknown>>;
  purchases: Array<Record<string, unknown>>;
  payoutSettings: Record<string, unknown> | null;
  payouts: Array<Record<string, unknown>>;
}

function emptyStore(): StoreData {
  return { waitlist: [], templates: [], purchases: [], payoutSettings: null, payouts: [] };
}

let storeCache: StoreData | null = null;
let flushTimer: NodeJS.Timeout | null = null;
let flushPromise: Promise<void> = Promise.resolve();

function loadStoreFromDisk(): StoreData {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return emptyStore();
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      waitlist: Array.isArray(parsed.waitlist) ? parsed.waitlist : [],
      templates: Array.isArray(parsed.templates) ? parsed.templates : [],
      purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      payoutSettings:
        parsed.payoutSettings && typeof parsed.payoutSettings === 'object'
          ? parsed.payoutSettings
          : null,
      payouts: Array.isArray(parsed.payouts) ? parsed.payouts : [],
    };
  } catch {
    return emptyStore();
  }
}

function readStore(): StoreData {
  if (!storeCache) {
    storeCache = loadStoreFromDisk();
  }
  return storeCache;
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const snapshot = storeCache ? JSON.stringify(storeCache) : null;
    if (!snapshot) return;
    flushPromise = flushPromise
      .then(async () => {
        await fs.promises.mkdir(DATA_DIR, { recursive: true });
        const tmpPath = `${STORE_PATH}.tmp`;
        await fs.promises.writeFile(tmpPath, snapshot, 'utf-8');
        await fs.promises.rename(tmpPath, STORE_PATH);
      })
      .catch((err) => {
        console.error('Store persistence error:', err);
      });
  }, 50);
}

function writeStore(data: StoreData): void {
  storeCache = data;
  scheduleFlush();
}

// Separate module-scope Gemini SDK clients with required User-Agent header.
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const mediaBetaAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { timeout: 300_000, headers: { 'User-Agent': 'aistudio-build' } },
});

function extractApiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const statusMatch = rawMessage.match(/\b(400|401|403|404|429|500|503)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : 500;
  if (rawMessage.includes('API_KEY_INVALID') || status === 401) {
    return {
      status: 401,
      message: 'API key is missing or invalid. Please check Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      message:
        'Quota reached or billing-enabled API key required for this model. Select a paid key in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('PERMISSION_DENIED') || status === 403) {
    return {
      status: 403,
      message: 'This model requires a billing-enabled API key in Settings > Secrets.',
    };
  }
  return { status, message: rawMessage };
}

function encodeBase64Url(str: string): string {
  return Buffer.from(str, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function startServer() {
  // Warm in-memory store once at startup so API GETs avoid blocking disk I/O
  readStore();

  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'weak');
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, uptimeSec: Math.round(process.uptime()) });
  });

  // Single batched initial load endpoint to avoid 5 separate round-trips on mount
  app.get('/api/bootstrap', (_req, res) => {
    const store = readStore();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      waitlist: store.waitlist,
      templates: store.templates,
      purchases: store.purchases,
      payoutSettings: store.payoutSettings,
      payouts: store.payouts,
    });
  });

  // --- Lightweight persistent local backend routes ---
  app.get('/api/waitlist', (_req, res) => {
    const store = readStore();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ signups: store.waitlist });
  });

  app.post('/api/waitlist', (req, res) => {
    const { name, email, roastPreference, frequency, neighborhood } = req.body ?? {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const store = readStore();
    const existing = store.waitlist.find((item) => item.email === cleanEmail);
    if (existing) {
      return res.json({ signup: existing, duplicate: true, count: store.waitlist.length });
    }

    const entry = {
      id: `wl-${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      roastPreference:
        roastPreference === 'Light & Floral' ||
        roastPreference === 'Balanced Medium' ||
        roastPreference === 'Deep Espresso'
          ? roastPreference
          : 'Balanced Medium',
      frequency:
        frequency === 'Weekly' || frequency === 'Every 2 Weeks' || frequency === 'Monthly'
          ? frequency
          : 'Every 2 Weeks',
      neighborhood: typeof neighborhood === 'string' ? neighborhood.trim().slice(0, 80) : '',
      createdAt: new Date().toISOString(),
    };

    store.waitlist.unshift(entry);
    writeStore(store);
    res.status(201).json({ signup: entry, duplicate: false, count: store.waitlist.length });
  });

  app.get('/api/templates', (_req, res) => {
    const store = readStore();
    res.json({ templates: store.templates });
  });

  app.post('/api/templates', (req, res) => {
    const template = req.body;
    if (!template || typeof template.title !== 'string' || !Array.isArray(template.layers)) {
      return res.status(400).json({ error: 'Template title and layers are required.' });
    }
    const store = readStore();
    const record = {
      ...template,
      id: typeof template.id === 'string' && template.id ? template.id : `tpl-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    store.templates.unshift(record);
    writeStore(store);
    res.status(201).json({ template: record });
  });

  app.get('/api/purchases', (_req, res) => {
    const store = readStore();
    res.json({ purchases: store.purchases });
  });

  app.post('/api/purchases', (req, res) => {
    const { templateId, templateTitle, productType, amountInr, method, upiId } = req.body ?? {};
    if (typeof templateId !== 'string' || typeof templateTitle !== 'string') {
      return res.status(400).json({ error: 'Invalid purchase details.' });
    }
    const store = readStore();
    const record = {
      id: `pay-${Date.now()}`,
      templateId,
      templateTitle,
      productType:
        productType === 'poster' || productType === 'ebook' ? productType : 'template',
      amountInr: Math.max(0, Math.round(Number(amountInr) || 0)),
      method: method === 'Razorpay Checkout' ? 'Razorpay Checkout' : 'UPI Direct',
      upiId: typeof upiId === 'string' ? upiId.trim() : undefined,
      status: 'paid',
      reference: `KMS-${Math.floor(100000 + Math.random() * 899999)}`,
      createdAt: new Date().toISOString(),
    };
    store.purchases.unshift(record);
    writeStore(store);
    res.status(201).json({ purchase: record });
  });

  app.patch('/api/purchases/:id', (req, res) => {
    const { status } = req.body ?? {};
    if (status !== 'paid' && status !== 'pending' && status !== 'refunded') {
      return res.status(400).json({ error: 'Invalid order status.' });
    }
    const store = readStore();
    const idx = store.purchases.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    store.purchases[idx] = { ...store.purchases[idx], status };
    writeStore(store);
    res.json({ purchase: store.purchases[idx] });
  });

  app.get('/api/payout-settings', (_req, res) => {
    const store = readStore();
    res.json({ settings: store.payoutSettings });
  });

  app.post('/api/payout-settings', (req, res) => {
    const { accountHolder, upiId, bankName, accountNumber, ifsc, defaultMethod, autoSettle } = req.body ?? {};
    const record = {
      accountHolder: typeof accountHolder === 'string' ? accountHolder.trim() : '',
      upiId: typeof upiId === 'string' ? upiId.trim() : '',
      bankName: typeof bankName === 'string' ? bankName.trim() : 'Union Bank of India',
      accountNumber: typeof accountNumber === 'string' ? accountNumber.replace(/\s+/g, '') : '',
      ifsc: typeof ifsc === 'string' ? ifsc.trim().toUpperCase() : '',
      defaultMethod: defaultMethod === 'Razorpay + Bank' ? 'Razorpay + Bank' : 'UPI Direct',
      autoSettle: Boolean(autoSettle),
      updatedAt: new Date().toISOString(),
    };
    const store = readStore();
    store.payoutSettings = record;
    writeStore(store);
    res.json({ settings: record });
  });

  app.get('/api/payouts', (_req, res) => {
    const store = readStore();
    res.json({ payouts: store.payouts });
  });

  app.post('/api/payouts', (req, res) => {
    const { amountInr, method, destination } = req.body ?? {};
    const amt = Math.round(Number(amountInr) || 0);
    if (amt < 100 || typeof destination !== 'string' || !destination.trim()) {
      return res.status(400).json({ error: 'Minimum payout is ₹100 with a valid destination.' });
    }
    const store = readStore();
    const record = {
      id: `po-${Date.now()}`,
      amountInr: amt,
      method: method === 'Bank Transfer (IMPS)' ? 'Bank Transfer (IMPS)' : 'UPI Direct',
      destination: destination.trim(),
      status: 'processing',
      reference: `UTR-${Math.floor(10000000 + Math.random() * 89999999)}`,
      createdAt: new Date().toISOString(),
    };
    store.payouts.unshift(record);
    writeStore(store);
    res.status(201).json({ payout: record });
  });

  app.patch('/api/payouts/:id', (req, res) => {
    const { status } = req.body ?? {};
    if (status !== 'processing' && status !== 'settled') {
      return res.status(400).json({ error: 'Invalid payout status.' });
    }
    const store = readStore();
    const idx = store.payouts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Payout not found.' });
    }
    store.payouts[idx] = { ...store.payouts[idx], status };
    writeStore(store);
    res.json({ payout: store.payouts[idx] });
  });

  // --- Conversational Ordering Trainer (Gemini Helium + structured pronunciation feedback) ---
  app.post('/api/trainer/turn', async (req, res) => {
    try {
      const { message, scenario, history, audioBase64, audioMimeType } = req.body ?? {};
      let transcript = typeof message === 'string' ? message.trim() : '';

      if (!transcript && audioBase64 && typeof audioBase64 === 'string') {
        const transInteraction = await audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: audioBase64,
              mime_type:
                typeof audioMimeType === 'string' && audioMimeType ? audioMimeType : 'audio/webm',
            },
            { type: 'text', text: 'Transcribe this spoken café order accurately.' },
          ],
          store: false,
        });
        transcript = (transInteraction.output_text ?? '').trim();
      }

      if (!transcript) {
        return res.status(400).json({ error: 'Please speak or type your order first.' });
      }

      const historyText = Array.isArray(history)
        ? history
            .slice(-6)
            .map((t: { role?: string; text?: string }) =>
              `${t.role === 'barista' ? 'Barista' : 'Guest'}: ${t.text ?? ''}`
            )
            .join('\n')
        : '';

      const scenarioLabel =
        typeof scenario === 'string' && scenario.trim()
          ? scenario.trim()
          : 'Neighborhood Specialty Coffee Bar';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: `You are a warm, conversational, encouraging barista and speaking coach at "${scenarioLabel}".
1. Reply naturally in 1–2 concise sentences to take the guest's order or ask one helpful follow-up (size, milk, iced/hot, sweetness, or pairing).
2. Provide 1–3 gentle, actionable pronunciation notes tailored to the exact words the guest ordered (focusing on syllable stress, vowels, natural rhythm, or clarity — never harsh or robotic).`,
        input: `${historyText ? `Recent conversation:\n${historyText}\n\n` : ''}Guest said: "${transcript}"`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description: 'Natural friendly barista response in 1-2 short sentences.',
              },
              pronunciationNotes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    phrase: { type: 'string' },
                    tip: { type: 'string' },
                    focus: {
                      type: 'string',
                      enum: ['stress', 'vowel', 'pacing', 'clarity'],
                    },
                  },
                  required: ['phrase', 'tip', 'focus'],
                },
              },
            },
            required: ['reply', 'pronunciationNotes'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const raw = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(raw || '{}');
      res.json({
        transcript,
        reply: parsed.reply ?? 'Sure thing! Anything else I can get started for you?',
        pronunciationNotes: Array.isArray(parsed.pronunciationNotes)
          ? parsed.pronunciationNotes
          : [],
      });
    } catch (err) {
      const apiErr = extractApiError(err);
      res.status(apiErr.status).json({ error: apiErr.message });
    }
  });

  // --- Text-to-Speech (Gemini 3.8 Flash Lite TTS -> unary WAV) ---
  app.post('/api/tts', async (req, res) => {
    try {
      const { text, voice, style } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Text is required for speech playback.' });
      }
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.trim().slice(0, 600),
            annotations: [
              {
                type: 'speech_metadata',
                style:
                  typeof style === 'string' && style
                    ? style
                    : 'Warm, relaxed, friendly neighborhood barista',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice: typeof voice === 'string' && voice ? voice : 'Kore',
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ error: 'No audio returned from TTS model.' });
      }
      // Unary TTS returns a complete RIFF WAV file directly.
      const wavBuffer = Buffer.from(audio.data, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.send(wavBuffer);
    } catch (err) {
      const apiErr = extractApiError(err);
      res.status(apiErr.status).json({ error: apiErr.message });
    }
  });

  // --- Fast copy suggestion for Studio canvas (gemini-3.5-flash-lite) ---
  app.post('/api/copy-suggest', async (req, res) => {
    try {
      const { prompt, category } = req.body ?? {};
      if (typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'Please describe the headline you need.' });
      }
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction:
          'Write 3 short, crisp, punchy headline options suitable for a graphic design poster. No markdown bullets, return JSON only.',
        input: `Category: ${category || 'Poster'}\nBrief: ${prompt.trim()}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              options: { type: 'array', items: { type: 'string' } },
            },
            required: ['options'],
          },
        },
        store: false,
      });
      const parsed = JSON.parse((interaction.output_text ?? '{"options":[]}').trim());
      res.json({ options: Array.isArray(parsed.options) ? parsed.options : [] });
    } catch (err) {
      const apiErr = extractApiError(err);
      res.status(apiErr.status).json({ error: apiErr.message });
    }
  });

  // --- Grounded Web Search (gemini-helium with google_search) ---
  app.post('/api/search', async (req, res) => {
    try {
      const { query } = req.body ?? {};
      if (typeof query !== 'string' || !query.trim()) {
        return res.status(400).json({ error: 'Search query is required.' });
      }
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: query.trim(),
        tools: [{ type: 'google_search' }],
        store: false,
      });
      const sources: Array<{ url: string; title?: string }> = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url) {
                  sources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }
      res.json({ text: interaction.output_text ?? '', sources });
    } catch (err) {
      const apiErr = extractApiError(err);
      res.status(apiErr.status).json({ error: apiErr.message });
    }
  });

  // --- Nano Banana 3 High-Res Image (billing-enabled key required) ---
  app.post('/api/media/image', async (req, res) => {
    try {
      const { prompt, aspectRatio, imageSize } = req.body ?? {};
      if (typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'Image prompt is required.' });
      }
      const interaction = await mediaBetaAi.interactions.create({
        model: 'gemini-nano-banana-3',
        input: prompt.trim(),
        response_format: {
          type: 'image',
          aspect_ratio:
            aspectRatio === '16:9' || aspectRatio === '3:4' || aspectRatio === '9:16'
              ? aspectRatio
              : '1:1',
          image_size: imageSize === '2K' || imageSize === '4K' ? imageSize : '1K',
        },
        store: false,
      });
      const img = interaction.output_image;
      if (!img?.data) {
        return res.status(502).json({ error: 'No image output returned.' });
      }
      res.json({
        imageUrl: `data:${img.mime_type || 'image/png'};base64,${img.data}`,
      });
    } catch (err) {
      const apiErr = extractApiError(err);
      res.status(apiErr.status).json({ error: apiErr.message });
    }
  });

  // --- Gmail API Proxy (client-side OAuth Bearer token) ---
  app.get('/api/gmail/messages', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing Gmail access token.' });
    }
    try {
      const listRes = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=12',
        { headers: { Authorization: authHeader } }
      );
      if (!listRes.ok) {
        const text = await listRes.text();
        return res.status(listRes.status).json({ error: text || 'Failed to read Gmail inbox.' });
      }
      const listData = (await listRes.json()) as {
        messages?: Array<{ id: string; threadId: string }>;
      };
      const items = listData.messages ?? [];
      const details = await Promise.all(
        items.slice(0, 10).map(async (m) => {
          const msgRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
            { headers: { Authorization: authHeader } }
          );
          if (!msgRes.ok) return null;
          const msgJson = (await msgRes.json()) as {
            id: string;
            threadId: string;
            snippet?: string;
            payload?: { headers?: Array<{ name: string; value: string }> };
          };
          const headers = msgJson.payload?.headers ?? [];
          const find = (name: string) =>
            headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
          return {
            id: msgJson.id,
            threadId: msgJson.threadId,
            snippet: msgJson.snippet ?? '',
            subject: find('Subject') || '(No subject)',
            from: find('From') || 'Unknown sender',
            date: find('Date') || '',
          };
        })
      );
      res.json({ messages: details.filter(Boolean) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gmail request failed.' });
    }
  });

  app.post('/api/gmail/send', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing Gmail access token.' });
    }
    const { to, subject, body } = req.body ?? {};
    if (
      typeof to !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to.trim()) ||
      typeof subject !== 'string' ||
      !subject.trim()
    ) {
      return res.status(400).json({ error: 'Valid recipient email and subject are required.' });
    }
    try {
      const mime = [
        `To: ${to.trim()}`,
        `Subject: ${subject.trim().replace(/[\r\n]+/g, ' ')}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset="UTF-8"',
        '',
        typeof body === 'string' ? body : '',
      ].join('\r\n');

      const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw: encodeBase64Url(mime) }),
      });
      if (!sendRes.ok) {
        const text = await sendRes.text();
        return res.status(sendRes.status).json({ error: text || 'Failed to send email.' });
      }
      const result = await sendRes.json();
      res.json({ sent: true, id: result.id });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to send email.' });
    }
  });

  // --- Attach Vite dev middleware (or serve built dist with cache headers in prod) ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
        etag: true,
      })
    );
    app.use(
      '/src/assets',
      express.static(path.join(distDir, 'src/assets'), {
        maxAge: '7d',
        etag: true,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        etag: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  // Keep proxy TCP connections warm to lower repeat request latency
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  // --- Live API WebSocket bridge (/live -> gemini-4-live) ---
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url ?? '').split('?')[0];
    if (urlPath === '/live' || urlPath === '/transcribe-live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, urlPath);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs: WebSocket, _req: http.IncomingMessage, urlPath: string) => {
    if (urlPath === '/transcribe-live') {
      let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
      try {
        session = await liveAi.live.connect({
          model: 'gemini-3.5-transcribe-live',
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: { languageCodes: [] },
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.interimInputTranscription?.text && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({ interimTranscript: content.interimInputTranscription.text })
                );
              }
              if (content?.inputTranscription?.text && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ transcript: content.inputTranscription.text }));
              }
            },
          },
        });
      } catch (err) {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ error: extractApiError(err).message }));
          clientWs.close();
        }
        return;
      }

      clientWs.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString());
          if (parsed.audio && session) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          }
        } catch {
          // ignore malformed audio frame
        }
      });

      clientWs.on('close', () => {
        session?.close();
      });
      return;
    }

    // Default: /live -> gemini-4-live real-time voice ordering trainer
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    try {
      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction:
            'You are a warm, encouraging barista at a neighborhood specialty coffee roastery. Take the user order naturally in 1–2 short spoken sentences, then end your reply with one very gentle, helpful pronunciation tip on a word they used.',
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
        },
      });
      clientWs.send(JSON.stringify({ ready: true }));
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: extractApiError(err).message }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (data) => {
      try {
        const parsed = JSON.parse(data.toString());
        if (parsed.audio && session) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (parsed.text && session) {
          session.sendRealtimeInput({ text: String(parsed.text) });
        }
      } catch {
        // ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      session?.close();
    });
  });

  const flushSyncOnExit = () => {
    if (flushTimer && storeCache) {
      clearTimeout(flushTimer);
      flushTimer = null;
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(STORE_PATH, JSON.stringify(storeCache), 'utf-8');
      } catch {
        // ignore shutdown write errors
      }
    }
  };
  process.once('SIGTERM', flushSyncOnExit);
  process.once('SIGINT', flushSyncOnExit);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KMARTSTYLE Studio server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});

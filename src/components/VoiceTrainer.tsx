import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Search, Send, Volume2 } from 'lucide-react';
import type { TrainerTurn } from '../types';

const SCENARIOS = [
  'Neighborhood Specialty Coffee Bar',
  'Artisan Bakery & Croissant Counter',
  'Evening Chai & Street Food Stall',
];

function pcm16ToBase64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export default function VoiceTrainer() {
  const [scenario, setScenario] = useState(SCENARIOS[0]);
  const [turns, setTurns] = useState<TrainerTurn[]>([
    {
      id: 'welcome-1',
      role: 'barista',
      text: 'Welcome in! What can I brew or warm up for you today? Speak your order out loud or type it below.',
      pronunciationNotes: [
        {
          phrase: 'Could I have a...',
          tip: 'Link "could I" softly ("kuh-dai") so your order flows naturally at the counter.',
          focus: 'pacing',
        },
      ],
      timestamp: new Date().toISOString(),
    },
  ]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [liveActive, setLiveActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  // Grounded coffee/menu lookup
  const [searchQuery, setSearchQuery] = useState('');
  const [searchAnswer, setSearchAnswer] = useState<{
    text: string;
    sources: Array<{ url: string; title?: string }>;
  } | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      stopLiveSession();
      audioRef.current?.pause();
    };
  }, []);

  const playTtsReply = async (turnId: string, text: string) => {
    setPlayingId(turnId);
    setError(null);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voice: 'Kore',
          style: 'Warm, relaxed, friendly neighborhood barista',
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Voice playback unavailable.' }));
        throw new Error(data.error || 'Voice playback unavailable.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      audioRef.current?.pause();
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPlayingId(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPlayingId(null);
      };
      await audio.play();
    } catch (err) {
      setPlayingId(null);
      setError(err instanceof Error ? err.message : 'Could not play voice reply.');
    }
  };

  const submitTurn = async (payload: {
    message?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/trainer/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          scenario,
          history: turns.slice(-6).map((t) => ({ role: t.role, text: t.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Trainer reply failed.');

      const userTurn: TrainerTurn = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: data.transcript || payload.message || '',
        timestamp: new Date().toISOString(),
      };
      const baristaId = `b-${Date.now() + 1}`;
      const baristaTurn: TrainerTurn = {
        id: baristaId,
        role: 'barista',
        text: data.reply,
        pronunciationNotes: data.pronunciationNotes ?? [],
        timestamp: new Date().toISOString(),
      };
      setTurns((prev) => [...prev, userTurn, baristaTurn]);
      setDraft('');
      // Attempt natural spoken reply automatically
      void playTtsReply(baristaId, data.reply);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSending(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          const base64 = result.split(',')[1];
          if (base64) {
            void submitTurn({
              audioBase64: base64,
              audioMimeType: blob.type || 'audio/webm',
            });
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone access was blocked. Allow microphone permission or type your order.');
    }
  };

  const playLivePcmChunk = (base64: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const raw = atob(base64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 0x8000;
    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
  };

  const stopLiveSession = () => {
    wsRef.current?.close();
    wsRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    void inputCtxRef.current?.close();
    void outputCtxRef.current?.close();
    inputCtxRef.current = null;
    outputCtxRef.current = null;
    nextStartTimeRef.current = 0;
    setLiveActive(false);
  };

  const startLiveSession = async () => {
    setError(null);
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${protocol}://${window.location.host}/live`);
      wsRef.current = ws;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.error) {
          setError(msg.error);
          stopLiveSession();
          return;
        }
        if (msg.audio) playLivePcmChunk(msg.audio);
        if (msg.outputTranscript) {
          setTurns((prev) => {
            const last = prev[prev.length - 1];
            if (last?.id.startsWith('live-b-')) {
              return [
                ...prev.slice(0, -1),
                { ...last, text: `${last.text}${msg.outputTranscript}` },
              ];
            }
            return [
              ...prev,
              {
                id: `live-b-${Date.now()}`,
                role: 'barista',
                text: msg.outputTranscript,
                timestamp: new Date().toISOString(),
              },
            ];
          });
        }
        if (msg.inputTranscript) {
          setTurns((prev) => [
            ...prev,
            {
              id: `live-u-${Date.now()}`,
              role: 'user',
              text: msg.inputTranscript,
              timestamp: new Date().toISOString(),
            },
          ]);
        }
      };

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        source.connect(processor);
        processor.connect(inputCtx.destination);
        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const b64 = pcm16ToBase64(e.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: b64 }));
        };
        setLiveActive(true);
      };

      ws.onclose = () => {
        setLiveActive(false);
      };
    } catch {
      setError('Could not start live voice session. Check microphone permissions.');
      stopLiveSession();
    }
  };

  const handleGroundedSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed.');
      setSearchAnswer({ text: data.text, sources: data.sources ?? [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearchBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-8">
      <div className="flex flex-col">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#1E2638]">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white">
              Voice Ordering Trainer
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              Practice ordering out loud, hear natural replies, and get gentle pronunciation notes after each turn.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Practice scenario"
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              className="bg-[#121724] border border-[#243047] rounded-lg px-3 py-2 text-xs text-slate-100"
            >
              {SCENARIOS.map((sc) => (
                <option key={sc} value={sc}>
                  {sc}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={liveActive ? stopLiveSession : startLiveSession}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                liveActive
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'bg-[#182235] hover:bg-[#22304A] border border-[#2B3A57] text-slate-100'
              }`}
            >
              {liveActive ? <PhoneOff className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
              {liveActive ? 'End Live Call' : 'Start Live Voice'}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 px-4 py-3 rounded-lg bg-rose-950/50 border border-rose-800/60 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="flex-1 py-6 space-y-5 min-h-[380px]">
          {turns.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col ${
                turn.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  turn.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#111622] border border-[#1E2638] text-slate-100'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p>{turn.text}</p>
                  {turn.role === 'barista' && (
                    <button
                      type="button"
                      aria-label="Play barista reply"
                      onClick={() => void playTtsReply(turn.id, turn.text)}
                      className={`p-1 rounded hover:bg-[#1E2638] shrink-0 transition-colors ${
                        playingId === turn.id ? 'text-blue-400' : 'text-slate-400'
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {turn.pronunciationNotes && turn.pronunciationNotes.length > 0 && (
                <div className="mt-2 max-w-[85%] space-y-1.5 pl-1">
                  {turn.pronunciationNotes.map((note, idx) => (
                    <p key={idx} className="text-xs text-slate-400 leading-relaxed">
                      <span className="text-blue-300 font-medium">{note.phrase}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{note.tip}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim() || sending) return;
            void submitTurn({ message: draft.trim() });
          }}
          className="pt-4 border-t border-[#1E2638] flex items-center gap-2"
        >
          <button
            type="button"
            onClick={toggleRecording}
            aria-label={recording ? 'Stop recording order' : 'Record order with microphone'}
            className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              recording
                ? 'bg-rose-600 border-rose-500 text-white'
                : 'bg-[#121724] border-[#243047] text-slate-200 hover:border-blue-500/60'
            }`}
          >
            {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {recording ? 'Stop' : 'Speak'}
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Try: Can I get a cardamom oat latte with less sugar?"
            className="flex-1 bg-[#121724] border border-[#243047] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />

          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? 'Replying...' : 'Order'}
          </button>
        </form>
      </div>

      <aside className="space-y-6">
        <div className="border border-[#1E2638] rounded-xl p-5 bg-[#0D111A]">
          <h2 className="font-display text-base font-semibold text-white">
            Coffee & Pronunciation Lookup
          </h2>
          <p className="mt-1 text-xs text-slate-400 leading-relaxed">
            Search drinks, origin notes, or pronunciation guides using live web search.
          </p>
          <form onSubmit={handleGroundedSearch} className="mt-3 flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. How to pronounce cortado"
              className="flex-1 min-w-0 bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={searchBusy || !searchQuery.trim()}
              aria-label="Search"
              className="p-2 rounded-lg bg-[#1A2438] hover:bg-[#23314D] text-slate-200 disabled:opacity-50 shrink-0"
            >
              <Search className="w-4 h-4" />
            </button>
          </form>
          {searchAnswer && (
            <div className="mt-3 text-xs text-slate-300 leading-relaxed space-y-2">
              <p>{searchAnswer.text}</p>
              {searchAnswer.sources.length > 0 && (
                <div className="pt-2 border-t border-[#1E2638] flex flex-col gap-1">
                  {searchAnswer.sources.slice(0, 3).map((src, i) => (
                    <a
                      key={i}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-400 hover:underline truncate"
                    >
                      {src.title || src.url}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="border border-[#1E2638] rounded-xl p-5 bg-[#0D111A]">
          <h2 className="font-display text-base font-semibold text-white mb-2">
            Quick Practice Prompts
          </h2>
          <div className="flex flex-col gap-2">
            {[
              'Hi, could I please get an iced oat milk cortado?',
              'Two butter croissants warmed up and a pour-over to stay.',
              'Can I swap whole milk for almond milk in the cardamom latte?',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => void submitTurn({ message: sample })}
                className="text-left text-xs text-slate-300 hover:text-white p-2.5 rounded-lg bg-[#131926] border border-[#222B3F] hover:border-blue-500/50 transition-colors"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}

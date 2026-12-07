// Native reference audio. Providers are interchangeable: the open-source
// Kokoro model (free, runs in the browser) or Azure Neural TTS.
// Uploaded human recordings will plug in as a third AudioSource later.
import { getSettings, setSentenceAudio } from '../data/repo';
import type { AppSettings, PronSentence } from '../data/types';
import { profileReference } from '../engine/client';
import { decodeToMono16k, encodeWav, resampleLinear } from '../lib/audio';
import { createStore } from '../lib/store';

export const KOKORO_VOICES = [
  { id: 'af_heart', label: 'Heart · 여성 (기본)' },
  { id: 'af_bella', label: 'Bella · 여성' },
  { id: 'am_michael', label: 'Michael · 남성' },
  { id: 'am_puck', label: 'Puck · 남성' },
];
export const AZURE_VOICES = [
  { id: 'en-US-JennyNeural', label: 'Jenny · 여성' },
  { id: 'en-US-GuyNeural', label: 'Guy · 남성' },
  { id: 'en-US-AnaNeural', label: 'Ana · 어린이' },
];

export const ttsStatus = createStore<{ state: 'idle' | 'loading' | 'ready' | 'error'; progress: number; error?: string }>({
  state: 'idle',
  progress: 0,
});

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: { samples: Float32Array; sampleRate: number }) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' });
  ttsStatus.set({ state: 'loading', progress: 0 });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      if (ttsStatus.get().state !== 'ready') ttsStatus.set({ state: 'loading', progress: m.total ? m.loaded / m.total : 0 });
      return;
    }
    if (m.type === 'ready') {
      if (ttsStatus.get().state !== 'ready') ttsStatus.set({ state: 'ready', progress: 1 });
      return;
    }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve({ samples: m.samples, sampleRate: m.sampleRate });
    else {
      if (ttsStatus.get().state !== 'ready') ttsStatus.set({ state: 'error', progress: 0, error: m.error });
      p.reject(new Error(m.error));
    }
  };
  worker.onerror = (e) => {
    // Usually the dev server was stopped or the page is stale. Drop the worker
    // so the next request starts a fresh one instead of staying broken.
    e.preventDefault();
    const msg = e.message || '음성 엔진 파일을 불러오지 못했습니다. 서버가 켜져 있는지 확인하고 새로고침해 주세요.';
    ttsStatus.set({ state: 'error', progress: 0, error: msg });
    pending.forEach((p) => p.reject(new Error(msg)));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function kokoro(text: string, voice: string) {
  const id = ++seq;
  return new Promise<{ samples: Float32Array; sampleRate: number }>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, text, voice });
  });
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// NOT YET VERIFIED against a live Azure key (see engine/azure.ts).
async function azure(text: string, voice: string, s: AppSettings): Promise<Blob> {
  if (!s.azure_key) throw new Error('Azure 키가 설정되지 않았습니다.');
  const res = await fetch(`https://${s.azure_region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': s.azure_key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
    },
    body: `<speak version='1.0' xml:lang='en-US'><voice name='${xml(voice)}'>${xml(text)}</voice></speak>`,
  });
  if (!res.ok) throw new Error(`Azure 음성 합성 실패 (${res.status})`);
  return res.blob();
}

/** Text the TTS reads: typographic quotes confuse some voices. */
const speakable = (text: string) => text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");

/** Synthesize one sentence, build its timing profile and store both. */
export async function generateSentenceAudio(sentence: PronSentence): Promise<void> {
  const s = await getSettings();
  let blob: Blob;
  let samples16k: Float32Array;
  if (s.tts_provider === 'azure') {
    const voice = AZURE_VOICES.some((v) => v.id === s.tts_voice) ? s.tts_voice : AZURE_VOICES[0].id;
    blob = await azure(speakable(sentence.text), voice, s);
    samples16k = await decodeToMono16k(blob);
  } else {
    const voice = KOKORO_VOICES.some((v) => v.id === s.tts_voice) ? s.tts_voice : KOKORO_VOICES[0].id;
    const out = await kokoro(speakable(sentence.text), voice);
    blob = encodeWav(out.samples, out.sampleRate);
    samples16k = resampleLinear(out.samples, out.sampleRate, 16000);
  }
  const reference = await profileReference(samples16k, sentence.text).catch(() => null);
  await setSentenceAudio(
    sentence.id,
    { source: 'tts', provider: s.tts_provider, voice: s.tts_voice, blob, duration_sec: samples16k.length / 16000 },
    reference,
  );
}

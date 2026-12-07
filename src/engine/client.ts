// Main-thread entry point for pronunciation analysis. Picks the engine from
// settings; screens only ever call assess() / profileReference().
import { getSettings } from '../data/repo';
import { decodeToMono16k } from '../lib/audio';
import { createStore } from '../lib/store';
import { assessAzure } from './azure';
import type { AssessmentResult, ReferenceProfile } from './types';

export interface EngineStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  /** 0–1 while the model downloads */
  progress: number;
  error?: string;
}
export const engineStatus = createStore<EngineStatus>({ state: 'idle', progress: 0 });

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./local.worker.ts', import.meta.url), { type: 'module' });
  engineStatus.set({ state: 'loading', progress: 0 });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      if (engineStatus.get().state !== 'ready') engineStatus.set({ state: 'loading', progress: m.total ? m.loaded / m.total : 0 });
      return;
    }
    if (m.type === 'ready') {
      if (engineStatus.get().state !== 'ready') engineStatus.set({ state: 'ready', progress: 1 });
      return;
    }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.result);
    else {
      if (engineStatus.get().state !== 'ready') engineStatus.set({ state: 'error', progress: 0, error: m.error });
      p.reject(new Error(m.error));
    }
  };
  worker.onerror = (e) => {
    // Usually the dev server was stopped or the page is stale. Drop the worker
    // so the next request starts a fresh one instead of staying broken.
    e.preventDefault();
    const msg = e.message || '분석 엔진 파일을 불러오지 못했습니다. 서버가 켜져 있는지 확인하고 새로고침해 주세요.';
    engineStatus.set({ state: 'error', progress: 0, error: msg });
    pending.forEach((p) => p.reject(new Error(msg)));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function call<T>(msg: Record<string, unknown>): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, ...msg });
  });
}

/** Start downloading the local model ahead of time (about 240 MB, cached by the browser afterwards). */
export function preloadLocalEngine(): Promise<void> {
  const s = engineStatus.get().state;
  if (s === 'loading' || s === 'ready') return Promise.resolve();
  return call<void>({ type: 'load' });
}

export async function assess(
  audio: Blob | Float32Array,
  referenceText: string,
  reference: ReferenceProfile | null,
): Promise<AssessmentResult> {
  const samples = audio instanceof Blob ? await decodeToMono16k(audio) : audio;
  if (samples.length < 16000 * 0.3) throw new Error('녹음이 너무 짧아요. 문장을 끝까지 읽어 주세요.');
  const settings = await getSettings();
  if (settings.engine === 'azure') {
    return assessAzure({ audio: samples, referenceText, reference }, settings.azure_key, settings.azure_region);
  }
  return call<AssessmentResult>({ type: 'assess', audio: samples, text: referenceText, reference });
}

/** Timing profile of native audio; only the local engine can build one. */
export async function profileReference(samples16k: Float32Array, text: string): Promise<ReferenceProfile | null> {
  const settings = await getSettings();
  if (settings.engine !== 'local') return null;
  return call<ReferenceProfile>({ type: 'profile', audio: samples16k, text });
}

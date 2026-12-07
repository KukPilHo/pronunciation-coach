/// <reference lib="webworker" />
// Runs the open-source phoneme model off the main thread.
import { assessLocal, loadModel, profileLocal } from './w2v';

type Req =
  | { id: number; type: 'load' }
  | { id: number; type: 'assess'; audio: Float32Array; text: string; reference: any }
  | { id: number; type: 'profile'; audio: Float32Array; text: string };

const files = new Map<string, { loaded: number; total: number }>();
const onProgress = (info: any) => {
  if (info.status !== 'progress' || !info.file || !info.total) return;
  files.set(info.file, { loaded: info.loaded, total: info.total });
  let loaded = 0;
  let total = 0;
  for (const f of files.values()) {
    loaded += f.loaded;
    total += f.total;
  }
  self.postMessage({ type: 'progress', loaded, total });
};

self.onmessage = async (e: MessageEvent<Req>) => {
  const msg = e.data;
  try {
    await loadModel(onProgress);
    self.postMessage({ type: 'ready' });
    if (msg.type === 'load') {
      self.postMessage({ id: msg.id, ok: true, result: null });
    } else if (msg.type === 'assess') {
      const result = await assessLocal(msg.audio, msg.text, msg.reference);
      self.postMessage({ id: msg.id, ok: true, result });
    } else {
      const result = await profileLocal(msg.audio, msg.text);
      self.postMessage({ id: msg.id, ok: true, result });
    }
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};

/// <reference lib="webworker" />
// Open-source neural TTS (Kokoro-82M) running in the browser.
import { KokoroTTS } from 'kokoro-js';

let tts: Promise<KokoroTTS> | null = null;
const files = new Map<string, { loaded: number; total: number }>();

function load() {
  tts ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (info: any) => {
      if (info.status !== 'progress' || !info.file || !info.total) return;
      files.set(info.file, { loaded: info.loaded, total: info.total });
      let loaded = 0;
      let total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      self.postMessage({ type: 'progress', loaded, total });
    },
  }).catch((e) => {
    tts = null;
    throw e;
  });
  return tts;
}

self.onmessage = async (e: MessageEvent<{ id: number; text: string; voice: string }>) => {
  const { id, text, voice } = e.data;
  try {
    const model = await load();
    self.postMessage({ type: 'ready' });
    const audio = await model.generate(text, { voice: voice as any });
    const samples = audio.audio as Float32Array;
    (self as unknown as Worker).postMessage({ id, ok: true, samples, sampleRate: audio.sampling_rate }, [samples.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};

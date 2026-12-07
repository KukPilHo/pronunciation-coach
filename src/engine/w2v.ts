// Loads the open-source phoneme recognition model and runs it on audio.
// Works in a browser worker (WASM/WebGPU) and in Node (for tests).
import { AutoModelForCTC, AutoProcessor } from '@huggingface/transformers';
import { g2p } from './g2p';
import { assessFromModel, profileFromModel, type ModelOutput } from './score';
import type { AssessmentResult, ReferenceProfile } from './types';

export const MODEL_ID = 'onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX';
export const MODEL_DTYPE = 'q4';

type Progress = (info: { status: string; file?: string; progress?: number; loaded?: number; total?: number }) => void;

interface Loaded {
  processor: any;
  model: any;
  vocab: Record<string, number>;
  vocabTokens: string[];
  blankId: number;
}

let loading: Promise<Loaded> | null = null;

export function loadModel(onProgress?: Progress, device?: string): Promise<Loaded> {
  if (!loading) {
    loading = (async () => {
      const vocab: Record<string, number> = await (
        await fetch(`https://huggingface.co/${MODEL_ID}/resolve/main/vocab.json`)
      ).json();
      const processor = await AutoProcessor.from_pretrained(MODEL_ID, { progress_callback: onProgress as any });
      const model = await AutoModelForCTC.from_pretrained(MODEL_ID, {
        dtype: MODEL_DTYPE,
        ...(device ? { device: device as any } : {}),
        progress_callback: onProgress as any,
      });
      const vocabTokens = Object.keys(vocab)
        .filter((t) => !t.startsWith('<'))
        .sort((a, b) => b.length - a.length);
      return { processor, model, vocab, vocabTokens, blankId: vocab['<pad>'] ?? 0 };
    })().catch((err) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

async function run(m: Loaded, audio: Float32Array): Promise<ModelOutput> {
  const inputs = await m.processor(audio);
  const { logits } = await m.model(inputs);
  const [, T, V] = logits.dims as number[];
  const data = logits.data as Float32Array;
  const probs = new Float32Array(T * V);
  for (let t = 0; t < T; t++) {
    let max = -Infinity;
    for (let v = 0; v < V; v++) if (data[t * V + v] > max) max = data[t * V + v];
    let sum = 0;
    for (let v = 0; v < V; v++) {
      const e = Math.exp(data[t * V + v] - max);
      probs[t * V + v] = e;
      sum += e;
    }
    for (let v = 0; v < V; v++) probs[t * V + v] /= sum;
  }
  return { probs, T, V, vocab: m.vocab, blankId: m.blankId };
}

export async function assessLocal(
  audio: Float32Array,
  referenceText: string,
  reference?: ReferenceProfile | null,
  onProgress?: Progress,
  device?: string,
): Promise<AssessmentResult> {
  const m = await loadModel(onProgress, device);
  const words = await g2p(referenceText, m.vocabTokens);
  const out = await run(m, audio);
  return assessFromModel(out, words, audio, reference);
}

export async function profileLocal(
  audio: Float32Array,
  referenceText: string,
  onProgress?: Progress,
  device?: string,
): Promise<ReferenceProfile> {
  const m = await loadModel(onProgress, device);
  const words = await g2p(referenceText, m.vocabTokens);
  const out = await run(m, audio);
  return profileFromModel(out, words, audio);
}

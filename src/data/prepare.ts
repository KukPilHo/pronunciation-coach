// Demo convenience: load pre-generated native audio + word-level timing profiles
// for the 12 seeded sample sentences from /sample-audio/ so students never need
// to download the 90 MB Kokoro TTS model on first visit.
import type { ReferenceProfile } from '../engine/types';
import { createStore } from '../lib/store';
import { generateSentenceAudio } from '../tts/client';
import { listSentences, listTexts, setSentenceAudio } from './repo';
import { SAMPLE_TITLE } from './seed';

interface SampleManifestItem {
  order: number;
  text: string;
  file: string;
  durationSec: number;
  reference: ReferenceProfile;
}

interface SampleManifest {
  version: number;
  provider: 'kokoro';
  voice: string;
  items: SampleManifestItem[];
}

export const samplePrep = createStore<{ running: boolean; done: number; total: number; error?: string }>({
  running: false,
  done: 0,
  total: 0,
});

let started = false;

function hasWordTimings(ref: ReferenceProfile | null | undefined): boolean {
  return !!ref && ref.words.length > 0 && typeof ref.words[0]?.start === 'number' && typeof ref.words[0]?.end === 'number';
}

export async function prepareSampleAudio(): Promise<void> {
  if (started) return;
  started = true;
  const sample = (await listTexts()).find((t) => t.title === SAMPLE_TITLE);
  if (!sample) return;

  const sentences = await listSentences(sample.id);
  const targets = sentences.filter((s) => !s.audio_id || !hasWordTimings(s.reference));
  if (!targets.length) return;

  try {
    const manifestRes = await fetch('/sample-audio/manifest.json');
    if (manifestRes.ok) {
      const manifest = (await manifestRes.json()) as SampleManifest;
      const byText = new Map(manifest.items.map((item) => [item.text, item]));
      const byOrder = new Map(manifest.items.map((item) => [item.order, item]));

      const matched = targets
        .map((s) => ({ sentence: s, item: byText.get(s.text) ?? byOrder.get(s.ord) }))
        .filter((x): x is { sentence: (typeof targets)[number]; item: SampleManifestItem } => !!x.item);

      if (matched.length > 0) {
        samplePrep.set({ running: true, done: 0, total: matched.length });
        let done = 0;
        await Promise.all(
          matched.map(async ({ sentence, item }) => {
            const res = await fetch(`/sample-audio/${item.file}`);
            if (!res.ok) throw new Error(`샘플 음원 불러오기 실패 (${item.file})`);
            const blob = await res.blob();
            await setSentenceAudio(
              sentence.id,
              { source: 'tts', provider: manifest.provider, voice: manifest.voice, blob, duration_sec: item.durationSec },
              item.reference,
            );
            done += 1;
            samplePrep.set({ running: true, done, total: matched.length });
          }),
        );
        samplePrep.set({ running: false, done: matched.length, total: matched.length });
        return;
      }
    }
  } catch {
    // Fall back to in-browser synthesis only if pre-generated files are missing.
  }

  const missing = sentences.filter((s) => !s.audio_id);
  if (!missing.length) return;
  samplePrep.set({ running: true, done: 0, total: missing.length });
  try {
    for (let i = 0; i < missing.length; i++) {
      await generateSentenceAudio(missing[i]);
      samplePrep.set({ running: true, done: i + 1, total: missing.length });
    }
    samplePrep.set({ running: false, done: missing.length, total: missing.length });
  } catch (e) {
    started = false;
    samplePrep.set({ running: false, done: 0, total: missing.length, error: e instanceof Error ? e.message : String(e) });
  }
}

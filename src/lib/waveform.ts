// Lightweight acoustic waveform extraction & sample-accurate segment playback
// using Web Audio API. Decodes audio blobs once and caches AudioBuffers per Blob.

export interface WaveformData {
  /** Normalized 0–1 amplitude bars (typically 84 bars). */
  peaks: number[];
  /** Total decoded audio duration in seconds. */
  duration: number;
}

export interface TimedWordLike {
  start?: number;
  end?: number;
}

let sharedCtx: AudioContext | null = null;
function getAudioContext(): AudioContext {
  sharedCtx ??= new AudioContext();
  return sharedCtx;
}

const bufferCache = new WeakMap<Blob, Promise<AudioBuffer>>();
const waveformCache = new WeakMap<Blob, Promise<WaveformData>>();

function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  const cached = bufferCache.get(blob);
  if (cached) return cached;
  const promise = blob.arrayBuffer().then((ab) => getAudioContext().decodeAudioData(ab.slice(0)));
  bufferCache.set(blob, promise);
  return promise;
}

/**
 * Extract normalized amplitude bars from an audio Blob (WAV, WebM, MP4, etc.).
 * Results are cached per Blob reference so re-renders never re-decode audio.
 */
export function extractWaveform(blob: Blob, barCount = 84): Promise<WaveformData> {
  const cached = waveformCache.get(blob);
  if (cached) return cached;

  const promise = (async (): Promise<WaveformData> => {
    const buf = await decodeBlob(blob);
    const channel = buf.getChannelData(0);
    const total = channel.length;
    if (total === 0) return { peaks: new Array(barCount).fill(0), duration: 0 };

    const blockSize = Math.max(1, Math.floor(total / barCount));
    const raw: number[] = [];
    let maxVal = 0;

    for (let i = 0; i < barCount; i++) {
      const start = Math.floor((i * total) / barCount);
      const end = Math.min(total, start + blockSize);
      let sumSq = 0;
      let peak = 0;
      for (let j = start; j < end; j++) {
        const v = Math.abs(channel[j]);
        sumSq += v * v;
        if (v > peak) peak = v;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, end - start));
      // Blend RMS and peak so both speech envelopes and consonant bursts are crisp.
      const energy = rms * 0.65 + peak * 0.35;
      raw.push(energy);
      if (energy > maxVal) maxVal = energy;
    }

    const scale = maxVal > 1e-4 ? 1 / maxVal : 1;
    // Slight gamma compression makes quiet consonants visible without flattening peaks.
    const peaks = raw.map((v) => Math.min(1, Math.pow(v * scale, 0.78)));
    return { peaks, duration: buf.duration };
  })();

  waveformCache.set(blob, promise);
  return promise;
}

/**
 * Compute natural acoustic slice bounds [from, to] for word `index` using CTC
 * word timestamps. Adds a brief pre-roll for initial plosives and extends the
 * tail into the release without bleeding into the next word.
 */
export function wordClipBounds(
  words: TimedWordLike[] | null | undefined,
  index: number,
  totalDuration?: number | null,
): [number, number] | null {
  if (!words || index < 0 || index >= words.length) return null;
  const w = words[index];
  if (typeof w?.start !== 'number' || typeof w?.end !== 'number' || w.end <= w.start) return null;

  // Find previous & next valid words to avoid bleeding into neighbors.
  let prevEnd = 0;
  for (let i = index - 1; i >= 0; i--) {
    const p = words[i];
    if (typeof p?.end === 'number' && p.end > 0) {
      prevEnd = p.end;
      break;
    }
  }
  let nextStart: number | null = null;
  for (let i = index + 1; i < words.length; i++) {
    const n = words[i];
    if (typeof n?.start === 'number' && n.start > w.start) {
      nextStart = n.start;
      break;
    }
  }

  const prePad = Math.min(0.045, Math.max(0.015, (w.start - prevEnd) * 0.35));
  const from = Math.max(0, w.start - prePad);

  let to: number;
  if (nextStart !== null && nextStart > w.end) {
    // Allow natural consonant release into the gap, stopping cleanly before next word onset.
    const gap = nextStart - w.end;
    const tail = Math.min(0.11, Math.max(0.03, gap * 0.72));
    to = Math.min(nextStart - 0.012, w.end + tail);
    if (to <= w.end + 0.02) to = Math.min(nextStart, w.end + 0.04);
  } else {
    to = w.end + 0.16;
  }

  if (totalDuration && totalDuration > 0) {
    to = Math.min(totalDuration, to);
  }
  if (to <= from + 0.04) to = from + 0.08;
  return [from, to];
}

let activeSource: AudioBufferSourceNode | null = null;
let activePlaySeq = 0;

export function stopActiveSegment() {
  activePlaySeq++;
  if (activeSource) {
    try {
      activeSource.onended = null;
      activeSource.stop();
      activeSource.disconnect();
    } catch {
      // Already stopped.
    }
    activeSource = null;
  }
}

/**
 * Play a sample-accurate `[startSec, endSec]` slice from an audio Blob using
 * Web Audio API with a short fade-in/fade-out envelope (no clicks or jitter).
 */
export function playBlobSegment(
  blob: Blob,
  startSec: number,
  endSec: number,
  onEnd?: () => void,
  options?: { rate?: number; padSec?: number },
): void {
  stopActiveSegment();
  window.speechSynthesis?.cancel();

  const mySeq = activePlaySeq;
  const pad = options?.padSec ?? 0;
  const rate = options?.rate ?? 1;

  void (async () => {
    try {
      const ac = getAudioContext();
      if (ac.state === 'suspended') await ac.resume();
      const buffer = await decodeBlob(blob);
      if (mySeq !== activePlaySeq) return;

      const from = Math.max(0, Math.min(buffer.duration - 0.05, startSec - pad));
      const to = Math.max(from + 0.06, Math.min(buffer.duration, endSec + pad));
      const clipDur = to - from;
      const playDur = clipDur / rate;

      const source = ac.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;

      // Subtle 10 ms fade-in & 18 ms fade-out eliminates slice clicks.
      const gain = ac.createGain();
      const now = ac.currentTime;
      const fadeIn = Math.min(0.01, playDur * 0.2);
      const fadeOut = Math.min(0.018, playDur * 0.3);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(1, now + fadeIn);
      gain.gain.setValueAtTime(1, Math.max(now + fadeIn, now + playDur - fadeOut));
      gain.gain.linearRampToValueAtTime(0.0001, now + playDur);

      source.connect(gain);
      gain.connect(ac.destination);

      activeSource = source;
      source.onended = () => {
        if (activeSource === source) {
          activeSource = null;
        }
        try {
          gain.disconnect();
        } catch {
          // Ignore.
        }
        onEnd?.();
      };

      source.start(now, from, clipDur);
    } catch {
      if (mySeq === activePlaySeq) onEnd?.();
    }
  })();
}

/** Fallback speech synthesis only when no native audio recording exists. */
export function speakWord(word: string, rate = 0.85, onEnd?: () => void): void {
  stopActiveSegment();
  if (!window.speechSynthesis) {
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(word);
  u.lang = 'en-US';
  u.rate = rate;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  window.speechSynthesis.speak(u);
}

let wordManifestPromise: Promise<Record<string, string> | null> | null = null;
const wordBlobCache = new Map<string, Promise<Blob | null>>();

function loadWordManifest(): Promise<Record<string, string> | null> {
  wordManifestPromise ??= fetch('/sample-audio/words/manifest.json')
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as { words?: Record<string, string> };
      return json.words ?? null;
    })
    .catch(() => null);
  return wordManifestPromise;
}

function fetchSampleWordBlob(normalizedWord: string): Promise<Blob | null> {
  const existing = wordBlobCache.get(normalizedWord);
  if (existing) return existing;
  const p = (async () => {
    const manifest = await loadWordManifest();
    const file = manifest?.[normalizedWord];
    if (!file) return null;
    const res = await fetch(`/sample-audio/words/${file}`);
    return res.ok ? res.blob() : null;
  })().catch(() => null);
  wordBlobCache.set(normalizedWord, p);
  return p;
}

/**
 * Play a crisp standalone Kokoro native word recording if pre-generated for
 * this word (zero sentence-slicing artifacts). Returns true if played.
 */
export async function playStandaloneWord(word: string, onEnd?: () => void): Promise<boolean> {
  const key = word
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (!key) return false;
  const blob = await fetchSampleWordBlob(key);
  if (!blob) return false;
  stopActiveSegment();
  window.speechSynthesis?.cancel();

  const mySeq = activePlaySeq;
  try {
    const ac = getAudioContext();
    if (ac.state === 'suspended') await ac.resume();
    const buffer = await decodeBlob(blob);
    if (mySeq !== activePlaySeq) return true;
    const source = ac.createBufferSource();
    source.buffer = buffer;
    source.connect(ac.destination);
    activeSource = source;
    source.onended = () => {
      if (activeSource === source) activeSource = null;
      onEnd?.();
    };
    source.start();
    return true;
  } catch {
    return false;
  }
}

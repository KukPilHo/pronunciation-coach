// Sanity test for the local engine: synthesize native + deliberately wrong
// readings with Kokoro, then score them against the reference text.
import { KokoroTTS } from 'kokoro-js';
import { assessLocal, profileLocal } from '../src/engine/w2v';

function resample(x: Float32Array, from: number, to: number) {
  const n = Math.floor((x.length * to) / from);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i * from) / to;
    const a = Math.floor(p);
    const b = Math.min(a + 1, x.length - 1);
    y[i] = x[a] + (x[b] - x[a]) * (p - a);
  }
  return y;
}

const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
const say = async (text: string, voice = 'af_heart') => {
  const a = await tts.generate(text, { voice: voice as any });
  return resample(a.audio as Float32Array, a.sampling_rate, 16000);
};

const cases: { ref: string; spoken: string; voice?: string; label: string }[] = [
  { label: 'native, same voice', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'There was once a young man called Perseus, whose mother was very beautiful.' },
  { label: 'native, male voice', voice: 'am_michael', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'There was once a young man called Perseus, whose mother was very beautiful.' },
  { label: 'th->d, v->b', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'Dare was once a young man called Perseus, whose mudder was berry beautiful.' },
  { label: 'words omitted', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'There was a man called Perseus.' },
  { label: 'native 2', ref: 'I think the rice is very good.', spoken: 'I think the rice is very good.' },
  { label: 'th->s, r->l, v->b', ref: 'I think the rice is very good.', spoken: 'I sink the lice is berry good.' },
  { label: 'f->p', ref: 'My father found five fish.', spoken: 'My pather pound pive pish.' },
  { label: 'totally different', ref: 'I think the rice is very good.', spoken: 'Where are you going tomorrow morning?' },
];

const profiles = new Map<string, any>();
for (const c of cases) {
  if (!profiles.has(c.ref)) profiles.set(c.ref, await profileLocal(await say(c.ref), c.ref));
  const audio = await say(c.spoken, c.voice);
  const t0 = Date.now();
  const r = await assessLocal(audio, c.ref, profiles.get(c.ref));
  console.log(`\n## ${c.label}  (${Date.now() - t0}ms)\n   spoken: ${c.spoken}`);
  console.log('   scores', JSON.stringify(r.scores), 'rate', r.speechRate, 'ratio', r.rateRatio);
  console.log(
    '   words ',
    r.words
      .map((w) => `${w.text}:${w.score}${w.errorType === 'none' ? '' : w.errorType === 'omission' ? '(OMIT)' : '(X)'}${w.stress && !w.stress.ok ? '(STRESS)' : ''}`)
      .join(' '),
  );
  const flagged = r.words.flatMap((w) => w.phonemes.filter((p) => p.issue).map((p) => `${w.text}[${p.ipa}${p.heard ? '→' + p.heard : ''} ${p.score} ${p.issue}]`));
  console.log('   flagged', flagged.join(' ') || '-');
  if (process.env.DETAIL) for (const w of r.words) console.log('      ', w.text.padEnd(10), w.phonemes.map((p) => `${p.ipa}:${p.p}${p.alt ? `(${p.alt} ${p.altP})` : ''}`).join('  '));
  console.log('   feedback', r.feedback.summary, '|', r.feedback.praise, '|', r.feedback.tips.map((t) => `${t.title}(${t.words.join(',')})`).join(' / '));
}

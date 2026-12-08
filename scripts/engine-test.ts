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

const cases: { ref: string; spoken: string; voice?: string; label: string; noise?: number }[] = [
  { label: 'native, same voice', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'There was once a young man called Perseus, whose mother was very beautiful.' },
  { label: 'native, male voice', voice: 'am_michael', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'There was once a young man called Perseus, whose mother was very beautiful.' },
  { label: 'th->d, v->b', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'Dare was once a young man called Perseus, whose mudder was berry beautiful.' },
  { label: 'words omitted', ref: 'There was once a young man called Perseus, whose mother was very beautiful.', spoken: 'There was a man called Perseus.' },
  { label: 'native 2', ref: 'I think the rice is very good.', spoken: 'I think the rice is very good.' },
  { label: 'th->s, r->l, v->b', ref: 'I think the rice is very good.', spoken: 'I sink the lice is berry good.' },
  { label: 'f->p', ref: 'My father found five fish.', spoken: 'My pather pound pive pish.' },
  { label: 'totally different', ref: 'I think the rice is very good.', spoken: 'Where are you going tomorrow morning?' },
  { label: 'native: big man', ref: 'The big man came home.', spoken: 'The big man came home.' },
  { label: 'nasalization', ref: 'The big man came home.', spoken: 'The bing man came home.' },
  { label: 'native: big cake', ref: 'He made a big cake with milk.', spoken: 'He made a big cake with milk.' },
  { label: 'epenthesis', ref: 'He made a big cake with milk.', spoken: 'He made a biggu cakeu with milkeu.' },
  { label: 'native: woman wool', ref: 'The woman had soft wool.', spoken: 'The woman had soft wool.' },
  { label: 'w-drop', ref: 'The woman had soft wool.', spoken: 'The ooman had soft ool.' },
  { label: 'native: girl bird', ref: 'The girl saw a bird.', spoken: 'The girl saw a bird.' },
  { label: 'r-vowel', ref: 'The girl saw a bird.', spoken: 'The gull saw a bud.' },
  { label: 'native + heavy noise', ref: 'I think the rice is very good.', spoken: 'I sink the lice is berry good.', noise: 0.08 },
  // A word said with wrong sounds is a mispronunciation, not a skipped word.
  { label: 'native: proud of', ref: 'A hare was very proud of how fast he could run.', spoken: 'A hare was very proud of how fast he could run.' },
  { label: 'word said wrong: of -> op', ref: 'A hare was very proud of how fast he could run.', spoken: 'A hare was bery plowd op how past he could lun.' },
  { label: 'word skipped: of', ref: 'A hare was very proud of how fast he could run.', spoken: 'A hare was very proud how fast he could run.' },
  { label: 'word said wrong: The -> Ze', ref: 'The hare thought this was a very funny idea.', spoken: 'Ze hare sought dis was a bery punny idea.' },
  { label: 'word skipped: The', ref: 'The hare thought this was a very funny idea.', spoken: 'Hare thought this was a very funny idea.' },
  { label: 'word skipped: and', ref: 'I like milk and cake.', spoken: 'I like milk cake.' },
  { label: 'word skipped: very', ref: 'I have a very big van.', spoken: 'I have a big van.' },
  // Vowel added after a consonant, with the next consonant dropped ("stoppeu").
  { label: 'native: stopped', ref: 'He never stopped, and he never looked back.', spoken: 'He never stopped, and he never looked back.' },
  { label: 'epenthesis: stoppeu lookeu backeu', ref: 'He never stopped, and he never looked back.', spoken: 'He nebeo stoppeu, and he nebeo lookeu backeu.' },
  { label: 'epenthesis: stoptu', ref: 'He never stopped, and he never looked back.', spoken: 'He never stoptu, and he never looktu back.' },
  { label: 'native: stop now', ref: 'Stop now and pick me up.', spoken: 'Stop now and pick me up.' },
  { label: 'epenthesis: stoppu pikku', ref: 'Stop now and pick me up.', spoken: 'Stoppu now and pikku me uppu.' },
];

const profiles = new Map<string, any>();
for (const c of cases) {
  if (!profiles.has(c.ref)) profiles.set(c.ref, await profileLocal(await say(c.ref), c.ref));
  const audio = await say(c.spoken, c.voice);
  if (c.noise) for (let i = 0; i < audio.length; i++) audio[i] += (Math.random() * 2 - 1) * c.noise;
  const t0 = Date.now();
  const r = await assessLocal(audio, c.ref, profiles.get(c.ref));
  console.log(`\n## ${c.label}  (${Date.now() - t0}ms)\n   spoken: ${c.spoken}`);
  console.log('   scores', JSON.stringify(r.scores), 'quality', r.quality?.level, r.quality?.snrDb, 'retry', r.retry ? 'Y' : '-');
  console.log(
    '   words ',
    r.words
      .map((w) => `${w.text}:${w.score}${w.errorType === 'none' ? '' : w.errorType === 'omission' ? '(OMIT)' : '(X)'}${w.uncertain ? '(?)' : ''}`)
      .join(' '),
  );
  console.log('   issues', (r.issues ?? []).map((i) => `${r.focus?.includes(i.key) ? '★' : ''}P${i.priority}${i.uncertain ? '?' : ''} ${i.key}[${i.words.map((w) => r.words[w].text).join(',')}]`).join(' | ') || '-');
  const ins = r.words.flatMap((w) => w.phonemes.filter((p) => p.inserted).map((p) => `${w.text}[${p.ipa}+${p.inserted} ${p.insertedP}]`));
  if (ins.length) console.log('   inserted', ins.join(' '));
  if (process.env.DETAIL) for (const w of r.words) console.log('      ', w.text.padEnd(10), w.phonemes.map((p) => `${p.ipa}:${p.p}${p.alt ? `(${p.alt} ${p.altP})` : ''}`).join('  '));
}

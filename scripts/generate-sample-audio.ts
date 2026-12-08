// Pre-generate the 12 seeded demo sentences' native Kokoro audio + wav2vec2
// reference profiles into public/sample-audio/ (see pack-audio.ts).
// Run: npx tsx scripts/generate-sample-audio.ts
import { generatePack } from './pack-audio';

await generatePack('sample-audio', [
  'A hare was very proud of how fast he could run.',
  'He laughed at the tortoise for being so slow.',
  '"Let us have a race," said the tortoise with a quiet smile.',
  'The hare thought this was a very funny idea.',
  'The race began, and the hare ran far ahead through the valley.',
  'Feeling sure that he would win, he lay down under a tree to rest.',
  'Soon he fell fast asleep in the warm afternoon sun.',
  'The tortoise walked on, one careful step after another.',
  'He never stopped, and he never looked back.',
  'When the hare woke up, the tortoise was already near the finish line.',
  'The hare ran as fast as he could, but it was too late.',
  'Slow and steady wins the race.',
]);

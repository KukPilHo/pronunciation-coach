// Pre-generate native audio + reference profiles for the pilot evaluation set
// (src/pilot/set.ts) into public/pilot-audio/, so every device plays exactly
// the same model audio. Run: npx tsx scripts/generate-pilot-audio.ts
import { PILOT_SET } from '../src/pilot/set';
import { generatePack } from './pack-audio';

await generatePack('pilot-audio', PILOT_SET.map((s) => s.text));

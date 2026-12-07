import { useLiveQuery } from 'dexie-react-hooks';
import { getAudioAsset, getStorageBlob } from './repo';
import type { PronAudioAsset, PronSentence } from './types';

// Audio files are referenced by storage path. The demo reads them from the
// browser; stage 2 swaps getStorageBlob for a signed-URL fetch.

export function useStorageBlob(path: string | null | undefined): Blob | null {
  return useLiveQuery(async () => (path ? getStorageBlob(path) : null), [path]) ?? null;
}

/** Native audio of a sentence: the asset row and its file. */
export function useSentenceAudio(sentence: Pick<PronSentence, 'audio_id'> | null | undefined): {
  asset: PronAudioAsset | null;
  blob: Blob | null;
} {
  const asset = useLiveQuery(async () => (sentence?.audio_id ? ((await getAudioAsset(sentence.audio_id)) ?? null) : null), [sentence?.audio_id]) ?? null;
  const blob = useStorageBlob(asset?.storage_path);
  return { asset, blob };
}

// Free English -> Korean translation using Chrome's built-in on-device
// Translator API (desktop Chrome 138+). Returns null where it is unavailable,
// in which case the teacher types translations by hand.

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
interface TranslatorLike {
  translate(text: string): Promise<string>;
}
interface TranslatorStatic {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Availability>;
  create(o: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: EventTarget) => void;
  }): Promise<TranslatorLike>;
}

const pair = { sourceLanguage: 'en', targetLanguage: 'ko' };
const api = (): TranslatorStatic | undefined => (globalThis as { Translator?: TranslatorStatic }).Translator;

export async function translatorAvailable(): Promise<boolean> {
  try {
    const t = api();
    return !!t && (await t.availability(pair)) !== 'unavailable';
  } catch {
    return false;
  }
}

let instance: Promise<TranslatorLike> | null = null;

/** Must be called from a click handler the first time (Chrome may need to download the language pack). */
export async function translateToKorean(text: string, onDownload?: (fraction: number) => void): Promise<string> {
  const t = api();
  if (!t) throw new Error('이 브라우저는 내장 번역을 지원하지 않습니다.');
  instance ??= t.create({
    ...pair,
    monitor: (m) =>
      m.addEventListener('downloadprogress', (e) => onDownload?.((e as ProgressEvent).loaded)),
  });
  return (await instance).translate(text);
}

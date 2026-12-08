// Azure Speech Pronunciation Assessment adapter (REST, short audio up to ~30 s).
// Maps Azure's response onto the same AssessmentResult the local engine returns.
//
// NOT YET VERIFIED against a live Azure key — written from Microsoft's REST
// documentation. Test with a real key before relying on it.
//
// Demo note: the key is sent straight from the browser. For production, issue
// short-lived tokens from a server instead.
import { encodeWav } from '../lib/audio';
import { buildFeedback, buildIssues, selectFocus } from './feedback';
import { RETRY_BELOW, scoreHeld } from './levels';
import { assessQuality } from './quality';
import type { AssessmentResult, AssessRequest, PhonemeResult, WordResult } from './types';

const TICK = 1e-7;

export async function assessAzure(req: AssessRequest, key: string, region: string): Promise<AssessmentResult> {
  if (!key) throw new Error('Azure 키가 설정되지 않았습니다. 설정에서 키를 입력해 주세요.');
  const params = {
    ReferenceText: req.referenceText,
    GradingSystem: 'HundredMark',
    Granularity: 'Phoneme',
    Dimension: 'Comprehensive',
    EnableMiscue: true,
    EnableProsodyAssessment: true,
    PhonemeAlphabet: 'IPA',
  };
  const header = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(params))));
  const res = await fetch(
    `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`,
    {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        Accept: 'application/json',
        'Pronunciation-Assessment': header,
      },
      body: encodeWav(req.audio, 16000),
    },
  );
  if (!res.ok) throw new Error(`Azure 요청 실패 (${res.status}). 키와 지역을 확인해 주세요.`);
  const json = await res.json();
  const nb = json?.NBest?.[0];
  if (!nb) throw new Error('Azure가 음성을 인식하지 못했습니다.');
  const top = nb.PronunciationAssessment ?? nb;

  const words: WordResult[] = (nb.Words ?? [])
    .filter((w: any) => (w.PronunciationAssessment ?? w).ErrorType !== 'Insertion')
    .map((w: any, index: number): WordResult => {
      const pa = w.PronunciationAssessment ?? w;
      const start = (w.Offset ?? 0) * TICK;
      const phonemes: PhonemeResult[] = (w.Phonemes ?? []).map((p: any) => {
        const score = Math.round((p.PronunciationAssessment ?? p).AccuracyScore ?? 0);
        const pStart = (p.Offset ?? 0) * TICK;
        return {
          ipa: p.Phoneme,
          score,
          issue: score < 60 ? 'unclear' : undefined,
          start: pStart,
          end: pStart + (p.Duration ?? 0) * TICK,
        };
      });
      return {
        index,
        text: w.Word,
        score: Math.round(pa.AccuracyScore ?? 0),
        errorType: pa.ErrorType === 'Omission' ? 'omission' : pa.ErrorType === 'Mispronunciation' ? 'mispronunciation' : 'none',
        start,
        end: start + (w.Duration ?? 0) * TICK,
        phonemes,
      };
    });

  const scores = {
    overall: Math.round(top.PronScore ?? 0),
    accuracy: Math.round(top.AccuracyScore ?? 0),
    fluency: Math.round(top.FluencyScore ?? 0),
    completeness: Math.round(top.CompletenessScore ?? 0),
    prosody: top.ProsodyScore === undefined ? null : Math.round(top.ProsodyScore),
  };
  // Azure's own scores are kept; issues, focus and coaching use the shared rules.
  const issues = buildIssues(words, [], null);
  const focus = selectFocus(issues);
  const quality = assessQuality(req.audio);
  return {
    engine: 'azure',
    engineVersion: 'azure-rest/v1',
    scores,
    words,
    pauses: [],
    speechRate: 0,
    rateRatio: null,
    durationSec: req.audio.length / 16000,
    issues,
    focus,
    quality,
    retry: scores.overall < RETRY_BELOW ? '아직 알아듣기 어려운 곳이 많아요. 음원을 한 번 더 듣고 다시 녹음해 보세요.' : null,
    base: { fluency: scores.fluency, prosody: scores.prosody },
    feedback: buildFeedback(scores, issues, focus, words, scoreHeld({ quality })),
  };
}

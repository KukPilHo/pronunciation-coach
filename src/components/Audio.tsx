import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useObjectUrl } from '../lib/audio';
import { cx } from './ui';

let current: HTMLAudioElement | null = null;

/** Play/pause for a stored recording. Only one clip plays at a time across the app. */
export function PlayButton({
  blob,
  rate = 1,
  label,
  variant = 'soft',
  size = 'md',
  fallbackText,
}: {
  blob: Blob | null | undefined;
  rate?: number;
  label?: string;
  variant?: 'solid' | 'soft';
  size?: 'sm' | 'md' | 'lg';
  /** Spoken with the device voice when there is no stored audio yet. */
  fallbackText?: string;
}) {
  const url = useObjectUrl(blob);
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate, url]);
  useEffect(() => {
    setPlaying(false);
    return () => {
      ref.current?.pause();
      window.speechSynthesis?.cancel();
    };
  }, [url]);

  const toggle = () => {
    if (!url) {
      if (!fallbackText || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      if (playing) return setPlaying(false);
      const u = new SpeechSynthesisUtterance(fallbackText);
      u.lang = 'en-US';
      u.rate = rate;
      u.onend = u.onerror = () => setPlaying(false);
      setPlaying(true);
      window.speechSynthesis.speak(u);
      return;
    }
    const a = ref.current!;
    if (playing) {
      a.pause();
      return;
    }
    if (current && current !== a) current.pause();
    current = a;
    a.currentTime = 0;
    a.playbackRate = rate;
    void a.play();
  };

  const disabled = !url && !fallbackText;
  const dims = size === 'lg' ? 'h-14 px-5 text-base' : size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-10 px-3.5 text-sm';
  const icon = size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';
  return (
    <>
      {url && <audio ref={ref} src={url} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />}
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        className={cx(
          'inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
          dims,
          variant === 'solid' ? 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200',
        )}
      >
        {playing ? <Pause className={icon} /> : <Play className={icon} />}
        {label}
      </button>
    </>
  );
}

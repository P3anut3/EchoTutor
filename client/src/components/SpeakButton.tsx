import React, { useState } from 'react';
import { Volume2, Square, Loader2 } from 'lucide-react';
import { getAudioUrl } from '../lib/api';
import { playAudioUrl, playEnglishText, speakWithBrowserTts, stopAllAudio } from '../lib/audio';

interface Props {
  audioFile?: string | null;
  text?: string;
  ttsMode?: 'edge-tts' | 'openai-tts' | 'browser';
  label?: string;
  variant?: 'default' | 'subtle' | 'inverted';
  size?: 'sm' | 'md';
}

export const SpeakButton: React.FC<Props> = ({
  audioFile,
  text,
  ttsMode = 'edge-tts',
  label,
  variant = 'default',
  size = 'sm',
}) => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing'>('idle');

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (status === 'playing') {
      stopAllAudio();
      setStatus('idle');
      return;
    }

    setStatus('loading');
    try {
      if (audioFile) {
        setStatus('playing');
        await playAudioUrl(getAudioUrl(audioFile), () => setStatus('idle'));
        return;
      }
      if (text) {
        if (ttsMode === 'browser') {
          setStatus('playing');
          speakWithBrowserTts(text, () => setStatus('idle'));
          return;
        }
        setStatus('playing');
        await playEnglishText(text, ttsMode, () => setStatus('idle'));
        return;
      }
      setStatus('idle');
    } catch {
      if (text) {
        setStatus('playing');
        speakWithBrowserTts(text, () => setStatus('idle'));
      } else {
        setStatus('idle');
      }
    }
  };

  const styles = {
    default: 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/70',
    subtle: 'bg-stone-100 text-stone-700 hover:bg-stone-200 border border-stone-200',
    inverted: 'bg-white/15 text-white hover:bg-white/25 border border-white/20',
  }[variant];

  const padding = size === 'sm' ? 'px-2.5 py-1 text-xs gap-1.5' : 'px-3 py-1.5 text-sm gap-1.5';

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center rounded-full font-medium transition active:scale-95 cursor-pointer ${styles} ${padding}`}
      title={status === 'playing' ? '停止播放' : label || '播放语音'}
    >
      {status === 'loading' ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : status === 'playing' ? (
        <Square className="h-3 w-3 fill-current" />
      ) : (
        <Volume2 className="h-3.5 w-3.5" />
      )}
      {label && <span>{status === 'playing' ? '停止' : label}</span>}
    </button>
  );
};

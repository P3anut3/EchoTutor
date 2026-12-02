import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Mic, Send, Square, X, Loader2 } from 'lucide-react';
import { hasBrowserSpeechRecognition, pickRecorderMimeType, stopAllAudio } from '../lib/audio';

interface Props {
  sttMode: 'local-whisper' | 'whisper-api' | 'browser';
  disabled: boolean;
  statusText: string;
  onSendText: (text: string, sttEngine?: string) => Promise<void>;
  onSendAudio: (blob: Blob, filename: string, textOverride?: string) => Promise<void>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const VoiceDock: React.FC<Props> = ({
  sttMode,
  disabled,
  statusText,
  onSendText,
  onSendAudio,
}) => {
  const [inputMode, setInputMode] = useState<'voice' | 'text'>('voice');
  const [textValue, setTextValue] = useState('');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [micError, setMicError] = useState('');
  const [browserTranscript, setBrowserTranscript] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const cancelledRef = useRef(false);
  const mimeRef = useRef<{ mimeType: string; ext: string }>({ mimeType: '', ext: '.webm' });
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTextRef = useRef('');

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
    };
  }, []);

  function cleanupRecordingResources() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setLevel(0);
  }

  async function startRecording() {
    setMicError('');
    stopAllAudio();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('当前环境无法调用麦克风（部署在公网服务器需启用 HTTPS，或点击右侧切换文字输入）');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      // Live audio level meter
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length / 255;
          setLevel(Math.min(1, avg * 2.4));
          rafRef.current = window.requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // Visualizer optional
      }

      const picked = pickRecorderMimeType();
      mimeRef.current = picked;
      const recorder = picked.mimeType
        ? new MediaRecorder(stream, { mimeType: picked.mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      cancelledRef.current = false;
      browserTextRef.current = '';
      setBrowserTranscript('');

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const wasCancelled = cancelledRef.current;
        const blob = new Blob(chunksRef.current, { type: picked.mimeType || 'audio/webm' });
        const capturedText = browserTextRef.current.trim();
        cleanupRecordingResources();
        setRecording(false);
        setSeconds(0);

        if (wasCancelled) return;

        if (sttMode === 'browser') {
          if (capturedText) {
            if (blob.size > 1000) {
              await onSendAudio(blob, `voice${picked.ext}`, capturedText);
            } else {
              await onSendText(capturedText, 'browser');
            }
          } else {
            setMicError('浏览器语音未能识别到文字，建议改用本地 Whisper 或切换文字输入');
          }
          return;
        }

        if (blob.size < 800) {
          setMicError('录音时间过短，请多说几个词');
          return;
        }
        await onSendAudio(blob, `voice${picked.ext}`);
      };

      // Optional browser SpeechRecognition when sttMode === 'browser'
      if (sttMode === 'browser' && hasBrowserSpeechRecognition()) {
        const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
        const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
        const recog = new Ctor();
        recog.lang = 'en-US';
        recog.continuous = true;
        recog.interimResults = true;
        recog.onresult = (ev) => {
          let full = '';
          for (let i = 0; i < ev.results.length; i++) {
            full += ev.results[i][0].transcript + ' ';
          }
          browserTextRef.current = full.trim();
          setBrowserTranscript(full.trim());
        };
        recog.start();
        recognitionRef.current = recog;
      }

      recorder.start(250);
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupRecordingResources();
      const msg = err instanceof Error ? err.message : '无法打开麦克风';
      setMicError(`麦克风授权失败：${msg}`);
    }
  }

  function stopAndSend() {
    if (!recording || !mediaRecorderRef.current) return;
    cancelledRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current.stop();
  }

  function cancelRecording() {
    if (!recording || !mediaRecorderRef.current) return;
    cancelledRef.current = true;
    mediaRecorderRef.current.stop();
  }

  async function handleTextSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = textValue.trim();
    if (!trimmed || disabled) return;
    setTextValue('');
    await onSendText(trimmed);
  }

  const formatTimer = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  return (
    <div className="border-t border-stone-200 bg-white/95 backdrop-blur px-4 pt-3 safe-bottom">
      {micError && (
        <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 border border-rose-200">
          <span>{micError}</span>
          <button
            type="button"
            onClick={() => setMicError('')}
            className="text-rose-500 hover:text-rose-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {statusText && (
        <div className="mb-2.5 flex items-center justify-center gap-2 text-xs font-medium text-indigo-700">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>{statusText}</span>
        </div>
      )}

      {inputMode === 'voice' ? (
        <div className="mx-auto flex max-w-2xl flex-col items-center">
          {recording && browserTranscript && (
            <p className="mb-2 max-w-full truncate rounded-lg bg-stone-100 px-3 py-1 text-xs text-stone-600">
              {browserTranscript}
            </p>
          )}

          <div className="flex w-full items-center justify-between gap-4">
            {/* Left slot: cancel when recording, hint when idle */}
            <div className="flex w-20 justify-start">
              {recording ? (
                <button
                  type="button"
                  onClick={cancelRecording}
                  className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  取消
                </button>
              ) : (
                <span className="text-[11px] text-stone-400 leading-tight">
                  卡壳可直接<br />说中文
                </span>
              )}
            </div>

            {/* Center: tactile mic / stop button */}
            <div className="relative flex flex-col items-center">
              {recording && (
                <span
                  className="pointer-events-none absolute -inset-2 rounded-full bg-rose-400/25 transition-transform duration-75"
                  style={{ transform: `scale(${1 + level * 0.45})` }}
                />
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={recording ? stopAndSend : startRecording}
                className={`relative z-10 flex h-16 w-16 items-center justify-center rounded-full shadow-lg transition active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  recording
                    ? 'bg-rose-600 text-white hover:bg-rose-700 shadow-rose-200'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-indigo-200'
                }`}
                aria-label={recording ? '结束录音并发送' : '点击开始说话'}
              >
                {recording ? (
                  <Square className="h-6 w-6 fill-current" />
                ) : (
                  <Mic className="h-7 w-7" />
                )}
              </button>
              <span className="mt-1.5 text-xs font-medium text-stone-500">
                {recording ? (
                  <span className="text-rose-600 tabular-nums">
                    录音中 {formatTimer(seconds)} · 点击发送
                  </span>
                ) : disabled ? (
                  '私教处理中...'
                ) : (
                  '点击说话'
                )}
              </span>
            </div>

            {/* Right slot: toggle to keyboard */}
            <div className="flex w-20 justify-end">
              <button
                type="button"
                disabled={recording}
                onClick={() => setInputMode('text')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100 disabled:opacity-40 cursor-pointer"
                title="切换到文字输入"
              >
                <Keyboard className="h-4.5 w-4.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleTextSubmit} className="mx-auto flex max-w-2xl items-center gap-2">
          <button
            type="button"
            onClick={() => setInputMode('voice')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100 cursor-pointer"
            title="切换回语音对话"
          >
            <Mic className="h-5 w-5" />
          </button>
          <input
            type="text"
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            disabled={disabled}
            placeholder="输入英文（不会说的地方可以直接夹杂中文）..."
            className="h-11 flex-1 rounded-full border border-stone-200 bg-stone-50 px-4 text-sm text-stone-900 placeholder:text-stone-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          <button
            type="submit"
            disabled={disabled || !textValue.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
            title="发送"
          >
            <Send className="h-4.5 w-4.5" />
          </button>
        </form>
      )}
    </div>
  );
};

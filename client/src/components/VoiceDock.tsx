import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Keyboard, Mic, Send, Square, X, Loader2 } from 'lucide-react';
import { hasBrowserSpeechRecognition, pickRecorderMimeType, stopAllAudio } from '../lib/audio';

const MIC_STORAGE_KEY = 'echotutor_mic_device_id';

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
  const [silenceWarning, setSilenceWarning] = useState(false);
  const [micError, setMicError] = useState('');
  const [browserTranscript, setBrowserTranscript] = useState('');

  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    () => localStorage.getItem(MIC_STORAGE_KEY) || ''
  );
  const [activeTrackLabel, setActiveTrackLabel] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const cancelledRef = useRef(false);
  const peakLevelRef = useRef(0);
  const mimeRef = useRef<{ mimeType: string; ext: string }>({ mimeType: '', ext: '.webm' });
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTextRef = useRef('');

  async function refreshAudioDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === 'audioinput');
      setAudioDevices(inputs);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void refreshAudioDevices();
    const handler = () => void refreshAudioDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', handler);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', handler);
      cleanupRecordingResources();
    };
  }, []);

  useEffect(() => {
    if (recording && seconds >= 2 && peakLevelRef.current < 0.015) {
      setSilenceWarning(true);
    }
  }, [recording, seconds]);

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
    setSilenceWarning(false);
  }

  async function startRecording() {
    setMicError('');
    setSilenceWarning(false);
    peakLevelRef.current = 0;
    stopAllAudio();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('当前环境无法调用麦克风（部署在公网服务器需启用 HTTPS，或点击右侧切换文字输入）');
      return;
    }

    try {
      const audioConstraint: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : {}),
      };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
      } catch {
        // Fallback to default device if saved deviceId was unplugged
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      }

      streamRef.current = stream;
      const track = stream.getAudioTracks()[0];
      if (track) {
        setActiveTrackLabel(track.label || '默认麦克风');
      }
      // Refresh device labels now that permission is granted
      void refreshAudioDevices();

      // Live audio level meter using time-domain amplitude (accurately catches digital silence!)
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        const timeData = new Float32Array(analyser.fftSize);
        const tick = () => {
          analyser.getFloatTimeDomainData(timeData);
          let peak = 0;
          for (let i = 0; i < timeData.length; i++) {
            const abs = Math.abs(timeData[i]);
            if (abs > peak) peak = abs;
          }
          if (peak > peakLevelRef.current) {
            peakLevelRef.current = peak;
            if (peak >= 0.015) setSilenceWarning(false);
          }
          setLevel(Math.min(1, peak * 3.5));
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
        const observedPeak = peakLevelRef.current;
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

        if (observedPeak < 0.004) {
          setMicError(
            `刚才的录音未检测到任何声音（当前麦克风：${activeTrackLabel || '默认'}）。请在下方下拉框切换其他麦克风设备，或检查 Windows 声音输入设置/耳机静音键。`
          );
          return;
        }

        if (blob.size < 800) {
          setMicError('录音时间过短，请多说几个词');
          return;
        }
        await onSendAudio(blob, `voice${picked.ext}`);
      };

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

      recorder.start(500);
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

  function handleMicSelect(id: string) {
    setSelectedDeviceId(id);
    if (id) localStorage.setItem(MIC_STORAGE_KEY, id);
    else localStorage.removeItem(MIC_STORAGE_KEY);
    setMicError('');
  }

  const formatTimer = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  const bars = [0.25, 0.55, 0.9, 0.65, 0.35];

  return (
    <div className="border-t border-stone-200 bg-white/95 backdrop-blur px-4 pt-3 safe-bottom">
      {micError && (
        <div className="mx-auto mb-2.5 flex max-w-2xl items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 border border-rose-200">
          <span>{micError}</span>
          <button
            type="button"
            onClick={() => setMicError('')}
            className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {recording && silenceWarning && (
        <div className="mx-auto mb-2.5 flex max-w-2xl items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 border border-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            未检测到声音输入（{activeTrackLabel || '当前麦克风'}），请点「取消」后在下方切换其他麦克风设备或检查静音开关。
          </span>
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
            {/* Left slot */}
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

            {/* Center: tactile mic / stop button + live volume bars */}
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

              <div className="mt-1.5 flex items-center gap-2 text-xs font-medium text-stone-500">
                {recording ? (
                  <>
                    <span className="flex h-3.5 items-end gap-0.5" aria-label="实时音量">
                      {bars.map((mult, idx) => (
                        <span
                          key={idx}
                          className={`w-1 rounded-full transition-all duration-75 ${
                            level > 0.03 ? 'bg-emerald-500' : 'bg-stone-300'
                          }`}
                          style={{ height: `${Math.max(20, Math.min(100, level * mult * 140))}%` }}
                        />
                      ))}
                    </span>
                    <span className="text-rose-600 tabular-nums">
                      录音中 {formatTimer(seconds)} · 点击发送
                    </span>
                  </>
                ) : disabled ? (
                  <span>私教处理中...</span>
                ) : (
                  <span>点击说话</span>
                )}
              </div>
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

          {/* Microphone device picker */}
          {audioDevices.length > 0 && (
            <div className="mt-2 flex w-full items-center justify-center gap-1.5">
              <span className="text-[11px] text-stone-400 shrink-0">麦克风：</span>
              <select
                disabled={recording}
                value={selectedDeviceId}
                onChange={(e) => handleMicSelect(e.target.value)}
                className="max-w-[260px] truncate rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-[11px] text-stone-600 focus:border-indigo-400 focus:outline-none disabled:opacity-50"
              >
                <option value="">系统默认麦克风</option>
                {audioDevices.map((d, idx) => (
                  <option key={d.deviceId || idx} value={d.deviceId}>
                    {d.label || `麦克风设备 ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}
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

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config.js';
import type { SttConfig } from '../db.js';
import { decryptSecret } from '../crypto.js';

const execFileAsync = promisify(execFile);

export interface SttMeta {
  engine: 'local-whisper' | 'whisper-api' | 'browser';
  model?: string;
  language?: string;
  durationSec?: number;
  lowConfidenceWords?: Array<{ word: string; probability?: number }>;
  chunks?: Array<{ text: string; timestamp?: [number, number | null] }>;
}

export interface TranscribeResult {
  text: string;
  meta: SttMeta;
}

export interface LocalWhisperStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  model: string;
  progress: number;
  message: string;
}

let whisperPipelinePromise: Promise<unknown> | null = null;
let loadedModelName = '';
let whisperStatus: LocalWhisperStatus = {
  state: 'idle',
  model: config.defaultWhisperModel,
  progress: 0,
  message: '尚未加载本地 Whisper 模型（首次语音识别时自动下载并加载）',
};

export function getLocalWhisperStatus(): LocalWhisperStatus {
  return { ...whisperStatus };
}

async function getWhisperPipeline(modelName: string): Promise<(audio: Float32Array, opts?: Record<string, unknown>) => Promise<unknown>> {
  const targetModel = modelName.trim() || config.defaultWhisperModel;
  if (whisperPipelinePromise && loadedModelName === targetModel) {
    return whisperPipelinePromise as Promise<(audio: Float32Array, opts?: Record<string, unknown>) => Promise<unknown>>;
  }

  loadedModelName = targetModel;
  whisperStatus = {
    state: 'loading',
    model: targetModel,
    progress: 5,
    message: `正在准备本地 Whisper 模型（${targetModel}），首次运行需要下载模型文件...`,
  };

  whisperPipelinePromise = (async () => {
    try {
      const transformers = await import('@huggingface/transformers');
      transformers.env.cacheDir = config.modelsDir;
      if (config.hfEndpoint) {
        transformers.env.remoteHost = config.hfEndpoint;
      }

      const pipe = await transformers.pipeline('automatic-speech-recognition', targetModel, {
        dtype: {
          encoder_model: 'fp32',
          decoder_model_merged: 'q8',
        },
        device: 'cpu',
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (typeof info?.progress === 'number') {
            whisperStatus = {
              state: 'loading',
              model: targetModel,
              progress: Math.round(info.progress),
              message: `正在下载 ${info.file || targetModel} (${Math.round(info.progress)}%)`,
            };
          } else if (info?.status === 'ready') {
            whisperStatus = {
              state: 'ready',
              model: targetModel,
              progress: 100,
              message: `本地 Whisper 模型已就绪（${targetModel}）`,
            };
          }
        },
      });

      whisperStatus = {
        state: 'ready',
        model: targetModel,
        progress: 100,
        message: `本地 Whisper 模型已就绪（${targetModel}）`,
      };
      return pipe;
    } catch (err) {
      whisperPipelinePromise = null;
      const msg = err instanceof Error ? err.message : String(err);
      whisperStatus = {
        state: 'error',
        model: targetModel,
        progress: 0,
        message: `本地 Whisper 加载失败: ${msg}`,
      };
      throw err;
    }
  })();

  return whisperPipelinePromise as Promise<(audio: Float32Array, opts?: Record<string, unknown>) => Promise<unknown>>;
}

export async function preloadLocalWhisper(modelName?: string): Promise<LocalWhisperStatus> {
  await getWhisperPipeline(modelName || config.defaultWhisperModel);
  return getLocalWhisperStatus();
}

async function decodeAudioToFloat32Mono16k(inputPath: string): Promise<{
  pcm: Float32Array;
  durationSec: number;
  peak: number;
  rms: number;
}> {
  const { stdout } = await execFileAsync(
    config.ffmpegPath,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inputPath,
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      'f32le',
      'pipe:1',
    ],
    {
      encoding: 'buffer',
      maxBuffer: 50 * 1024 * 1024,
    }
  );

  const buf = stdout as unknown as Buffer;
  const sampleCount = Math.floor(buf.byteLength / 4);
  if (sampleCount < 1600) {
    throw new Error('录音时间太短，请多说几个词再结束录音');
  }
  const pcm = new Float32Array(sampleCount);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const v = buf.readFloatLE(i * 4);
    pcm[i] = v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / sampleCount);
  const durationSec = Number((sampleCount / 16000).toFixed(2));

  console.log(
    `[STT] Decoded ${path.basename(inputPath)} | duration=${durationSec}s peak=${peak.toFixed(4)} rms=${rms.toFixed(5)}`
  );

  // Prevent Whisper silence hallucinations (e.g. repeatedly outputting "you" / "Thank you.")
  if (peak < 0.003 || rms < 0.0003) {
    throw new Error(
      '录音几乎全为静音（未检测到麦克风声音）。请在录音按钮下方切换正确的麦克风设备，或检查系统/耳机是否静音。'
    );
  }

  // Gentle auto-gain boost for quiet laptop/headset microphones
  if (peak > 0 && peak < 0.25) {
    const gain = Math.min(6, 0.7 / peak);
    for (let i = 0; i < sampleCount; i++) {
      pcm[i] = Math.max(-1, Math.min(1, pcm[i] * gain));
    }
  }

  return { pcm, durationSec, peak, rms };
}

async function transcribeWithLocalWhisper(filePath: string, modelName: string): Promise<TranscribeResult> {
  const { pcm, durationSec } = await decodeAudioToFloat32Mono16k(filePath);
  const transcriber = await getWhisperPipeline(modelName);

  // IMPORTANT: @huggingface/transformers defaults omitted `language` to 'en', which silently
  // translates Chinese speech into English! Using 'zh' preserves BOTH pure English and ZH+EN code-switching.
  const result = (await transcriber(pcm, {
    language: 'zh',
    task: 'transcribe',
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  })) as {
    text?: string;
    chunks?: Array<{ text: string; timestamp?: [number, number | null] }>;
  };

  const text = (result?.text || '').trim();
  console.log(`[STT] Whisper(${modelName || config.defaultWhisperModel}) -> "${text}"`);
  if (!text) {
    throw new Error('没有听清你说的内容，请靠近麦克风重试');
  }

  return {
    text,
    meta: {
      engine: 'local-whisper',
      model: modelName || config.defaultWhisperModel,
      durationSec,
      chunks: result?.chunks,
    },
  };
}

async function transcribeWithWhisperApi(filePath: string, sttConfig: SttConfig, fallbackOpenAiKey?: string): Promise<TranscribeResult> {
  const baseUrl = (sttConfig.apiBaseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const apiKey = decryptSecret(sttConfig.apiKeyEnc) || fallbackOpenAiKey || '';
  const model = (sttConfig.apiModel || 'whisper-1').trim();

  if (!apiKey) {
    throw new Error('使用 Whisper API 识别需要先填写语音 API Key（或配置 OpenAI API Key）');
  }

  const url = baseUrl.endsWith('/audio/transcriptions') ? baseUrl : `${baseUrl}/audio/transcriptions`;
  const fileBuf = fs.readFileSync(filePath);
  const filename = path.basename(filePath);
  const ext = path.extname(filename).toLowerCase();
  const mime =
    ext === '.mp4' || ext === '.m4a'
      ? 'audio/mp4'
      : ext === '.wav'
        ? 'audio/wav'
        : ext === '.ogg'
          ? 'audio/ogg'
          : 'audio/webm';

  const form = new FormData();
  form.append('file', new Blob([fileBuf], { type: mime }), filename);
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  form.append('prompt', 'This is an English speaking practice session where a Chinese learner may occasionally mix Chinese phrases.');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });

    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`语音识别 API 失败 (HTTP ${res.status}): ${raw.slice(0, 200)}`);
    }

    const parsed = JSON.parse(raw) as {
      text?: string;
      language?: string;
      duration?: number;
      words?: Array<{ word: string; probability?: number }>;
    };

    const text = (parsed.text || '').trim();
    if (!text) {
      throw new Error('没有听清你说的内容，请重试');
    }

    const lowConfidenceWords = (parsed.words || [])
      .filter((w) => typeof w.probability === 'number' && w.probability < 0.72)
      .map((w) => ({ word: w.word, probability: Number(w.probability!.toFixed(2)) }));

    return {
      text,
      meta: {
        engine: 'whisper-api',
        model,
        language: parsed.language,
        durationSec: parsed.duration,
        lowConfidenceWords: lowConfidenceWords.length > 0 ? lowConfidenceWords : undefined,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeAudioFile(params: {
  filePath: string;
  sttMode: 'local-whisper' | 'whisper-api' | 'browser';
  sttConfig: SttConfig;
  fallbackOpenAiKey?: string;
}): Promise<TranscribeResult> {
  if (params.sttMode === 'whisper-api') {
    return transcribeWithWhisperApi(params.filePath, params.sttConfig, params.fallbackOpenAiKey);
  }
  // Default to local-whisper (Option C zero extra cost)
  return transcribeWithLocalWhisper(
    params.filePath,
    params.sttConfig.localModel || config.defaultWhisperModel
  );
}

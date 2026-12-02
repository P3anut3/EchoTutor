import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { config } from '../config.js';
import type { TtsConfig } from '../db.js';
import { decryptSecret } from '../crypto.js';

export interface VoiceOption {
  id: string;
  label: string;
  accent: string;
  gender: string;
}

export const EDGE_ENGLISH_VOICES: VoiceOption[] = [
  { id: 'en-US-AriaNeural', label: 'Aria（美式女声·温暖自然）', accent: 'US', gender: 'Female' },
  { id: 'en-US-GuyNeural', label: 'Guy（美式男声·清晰沉稳）', accent: 'US', gender: 'Male' },
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma（美式女声·现代流畅）', accent: 'US', gender: 'Female' },
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew（美式男声·亲切自然）', accent: 'US', gender: 'Male' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia（英式女声·地道英音）', accent: 'UK', gender: 'Female' },
  { id: 'en-GB-RyanNeural', label: 'Ryan（英式男声·地道英音）', accent: 'UK', gender: 'Male' },
];

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function synthesizeEdgeTtsBuffer(text: string, voice: string, rate: string): Promise<Buffer> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10_000,
    synthesisTimeoutMs: 25_000,
  });

  try {
    await tts.setMetadata(
      voice || 'en-US-AriaNeural',
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
    );

    const safeText = escapeXml(text.trim());
    const { audioStream } = tts.toStream(safeText, {
      rate: rate || '+0%',
    });

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => resolve());
      audioStream.on('error', (err: Error) => reject(err));
    });

    const result = Buffer.concat(chunks);
    if (result.byteLength === 0) {
      throw new Error('Edge TTS returned empty audio');
    }
    return result;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
}

async function synthesizeOpenAiTtsBuffer(text: string, ttsConfig: TtsConfig, fallbackOpenAiKey?: string): Promise<Buffer> {
  const baseUrl = (ttsConfig.apiBaseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const apiKey = decryptSecret(ttsConfig.apiKeyEnc) || fallbackOpenAiKey || '';
  if (!apiKey) {
    throw new Error('OpenAI TTS API Key 未配置');
  }
  const url = baseUrl.endsWith('/audio/speech') ? baseUrl : `${baseUrl}/audio/speech`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: ttsConfig.apiModel || 'tts-1',
      voice: ttsConfig.apiVoice || 'alloy',
      input: text,
      response_format: 'mp3',
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI TTS 失败 (HTTP ${res.status})`);
  }
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

export async function synthesizeSpeechToFile(params: {
  text: string;
  ttsMode: 'edge-tts' | 'openai-tts' | 'browser';
  voice: string;
  rate: string;
  ttsConfig: TtsConfig;
  fallbackOpenAiKey?: string;
}): Promise<string | null> {
  const cleaned = params.text.trim();
  if (!cleaned || params.ttsMode === 'browser') {
    return null;
  }

  try {
    let buffer: Buffer;
    if (params.ttsMode === 'openai-tts') {
      buffer = await synthesizeOpenAiTtsBuffer(cleaned, params.ttsConfig, params.fallbackOpenAiKey);
    } else {
      buffer = await synthesizeEdgeTtsBuffer(cleaned, params.voice, params.rate);
    }

    const filename = `tts_${crypto.randomUUID()}.mp3`;
    const fullPath = path.join(config.audioDir, filename);
    fs.writeFileSync(fullPath, buffer);
    return filename;
  } catch (err) {
    // Graceful degradation: never fail the chat turn if TTS network temporarily hiccups
    console.warn('[TTS] Synthesis failed, falling back to client speech:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function synthesizeEphemeralBuffer(params: {
  text: string;
  ttsMode: 'edge-tts' | 'openai-tts' | 'browser';
  voice: string;
  rate: string;
  ttsConfig: TtsConfig;
  fallbackOpenAiKey?: string;
}): Promise<Buffer> {
  if (params.ttsMode === 'openai-tts') {
    return synthesizeOpenAiTtsBuffer(params.text, params.ttsConfig, params.fallbackOpenAiKey);
  }
  return synthesizeEdgeTtsBuffer(params.text, params.voice, params.rate);
}

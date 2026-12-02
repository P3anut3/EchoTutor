import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

// Load .env from repo root or server dir if present
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

const resolvedDataDir = path.resolve(
  process.cwd(),
  process.env.DATA_DIR || (fs.existsSync(path.resolve(process.cwd(), 'server')) ? './data' : '../data')
);

const audioDir = path.join(resolvedDataDir, 'audio');
const modelsDir = path.join(resolvedDataDir, 'models');

fs.mkdirSync(resolvedDataDir, { recursive: true });
fs.mkdirSync(audioDir, { recursive: true });
fs.mkdirSync(modelsDir, { recursive: true });

function loadOrCreateSecret(): string {
  if (process.env.APP_SECRET && process.env.APP_SECRET.trim().length >= 16) {
    return process.env.APP_SECRET.trim();
  }
  const secretFile = path.join(resolvedDataDir, '.secret');
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 16) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

export const config = {
  port: Number(process.env.PORT || 3000),
  dataDir: resolvedDataDir,
  audioDir,
  modelsDir,
  dbPath: path.join(resolvedDataDir, 'app.db'),
  appSecret: loadOrCreateSecret(),
  allowRegistration: (process.env.ALLOW_REGISTRATION ?? 'true').toLowerCase() !== 'false',
  defaultWhisperModel: process.env.WHISPER_MODEL || 'onnx-community/whisper-base',
  hfEndpoint: process.env.HF_ENDPOINT || '',
  ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
  tokenTtlDays: 30,
};

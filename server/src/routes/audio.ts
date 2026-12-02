import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { config } from '../config.js';
import { db } from '../db.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { resolveUserSettings } from '../services/userConfig.js';
import { synthesizeEphemeralBuffer } from '../services/tts.js';

export const audioRouter = Router();
audioRouter.use(requireAuth);

audioRouter.get('/:filename', (req: AuthedRequest, res) => {
  const safeName = path.basename(req.params.filename || '');
  if (!safeName || safeName !== req.params.filename) {
    res.status(400).json({ error: '非法文件名' });
    return;
  }

  // Enforce ownership: users can only stream their own recordings & tutor audio
  const owned = db
    .prepare('SELECT id FROM messages WHERE audio_file = ? AND user_id = ? LIMIT 1')
    .get(safeName, req.user!.id) as unknown as { id: string } | undefined;

  if (!owned) {
    res.status(404).json({ error: '音频文件不存在' });
    return;
  }

  const fullPath = path.join(config.audioDir, safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: '音频文件已丢失' });
    return;
  }

  const ext = path.extname(safeName).toLowerCase();
  const mime =
    ext === '.mp3'
      ? 'audio/mpeg'
      : ext === '.mp4' || ext === '.m4a'
        ? 'audio/mp4'
        : ext === '.ogg'
          ? 'audio/ogg'
          : ext === '.wav'
            ? 'audio/wav'
            : 'audio/webm';

  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(fullPath);
});

audioRouter.post('/speak', async (req: AuthedRequest, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: '文本不能为空' });
      return;
    }
    if (text.length > 600) {
      res.status(400).json({ error: '朗读文本过长' });
      return;
    }

    const settings = resolveUserSettings(req.user!.id);
    const buffer = await synthesizeEphemeralBuffer({
      text,
      ttsMode: settings.row.tts_mode === 'browser' ? 'edge-tts' : settings.row.tts_mode,
      voice: settings.row.tts_voice,
      rate: settings.row.tts_rate,
      ttsConfig: settings.ttsConfig,
      fallbackOpenAiKey: settings.openAiKey,
    });

    res.setHeader('Content-Type', 'audio/mpeg');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '语音合成失败' });
  }
});

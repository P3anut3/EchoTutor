import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import './db.js';
import { authRouter } from './routes/auth.js';
import { settingsRouter } from './routes/settings.js';
import { sessionsRouter } from './routes/sessions.js';
import { notesRouter } from './routes/notes.js';
import { audioRouter } from './routes/audio.js';

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'echo-tutor',
      time: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/sessions', sessionsRouter);
  app.use('/api/notes', notesRouter);
  app.use('/api/audio', audioRouter);

  // Serve built PWA frontend when deployed as a single server
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidateClientDirs = [
    path.resolve(__dirname, '../../client/dist'),
    path.resolve(process.cwd(), 'client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
  ];
  const clientDist = candidateClientDirs.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

  if (clientDist) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Unhandled Server Error]', err);
    res.status(500).json({ error: err.message || '服务器内部错误' });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const app = createApp();
  app.listen(config.port, '0.0.0.0', () => {
    console.log(`[EchoTutor] Server running on http://localhost:${config.port} (listening on 0.0.0.0:${config.port})`);
    console.log(`[EchoTutor] Data directory: ${config.dataDir}`);
  });
}

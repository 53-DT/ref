import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type { ConnectSourceInput } from './src/modules/contracts/types.ts';
import {
  clearSourceCredential,
  getAppSettings,
  getStorageOverview,
  getStoredSourceRecord,
  listSavedSources,
  removeStoredSource,
  updateAppSettings,
  upsertStoredSource,
} from './server/modules/storage/vault.ts';
import {
  detectFfmpeg,
  ensureDemoMediaTree,
  listLocalDirectory,
} from './server/modules/local/localService.ts';
import { listSmbDirectory, testAndBuildSmbRecord } from './server/modules/smb/smbService.ts';
import { createStreamRouter, preparePlaybackSession } from './server/modules/stream/streamRouter.ts';

const PORT = Number(process.env.PORT ?? 3000);

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Range');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  await ensureDemoMediaTree();

  // --- STORAGE MODULE ROUTES ---
  app.get('/api/storage/state', async (_req, res) => {
    const ffmpegAvailable = await detectFfmpeg();
    res.json({
      sources: listSavedSources(),
      settings: getAppSettings(),
      overview: getStorageOverview(ffmpegAvailable),
    });
  });

  app.put('/api/storage/settings', (req, res) => {
    const updated = updateAppSettings(req.body ?? {});
    res.json({ settings: updated });
  });

  app.delete('/api/storage/sources/:id/credential', (req, res) => {
    const updated = clearSourceCredential(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }
    res.json({ source: updated });
  });

  app.delete('/api/storage/sources/:id', (req, res) => {
    const removed = removeStoredSource(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }
    res.json({ ok: true });
  });

  // --- SOURCE ADAPTER ROUTES (Local + SMB + future modular providers) ---
  app.post('/api/sources/connect', async (req, res) => {
    const input = req.body as ConnectSourceInput;
    try {
      if (input.kind === 'local') {
        const profile = upsertStoredSource({
          id: 'local-sandbox',
          kind: 'local',
          label: input.label?.trim() || 'Local Media',
          hasSavedCredential: false,
          createdAt: Date.now(),
          lastConnectedAt: Date.now(),
        });
        res.json({ source: profile });
        return;
      }

      if (input.kind === 'smb') {
        const record = await testAndBuildSmbRecord(input);
        const profile = upsertStoredSource(record);
        res.json({ source: profile });
        return;
      }

      res.status(400).json({ error: `Source provider "${input.kind}" is not configured.` });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/sources/:id/browse', async (req, res) => {
    const source = getStoredSourceRecord(req.params.id);
    if (!source) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }
    const targetPath = typeof req.query.path === 'string' ? req.query.path : '/';
    try {
      const entries =
        source.kind === 'local'
          ? listLocalDirectory(targetPath)
          : await listSmbDirectory(source.id, targetPath);
      res.json({
        sourceId: source.id,
        path: targetPath,
        entries,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/sources/:id/prepare-play', async (req, res) => {
    const filePath = typeof req.body?.path === 'string' ? req.body.path : '';
    if (!filePath) {
      res.status(400).json({ error: 'Missing media file path' });
      return;
    }
    try {
      const prepared = await preparePlaybackSession(req.params.id, filePath, PORT);
      res.json({ playback: prepared });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- PLAYER STREAM & ROOTED-TV RECOVERY ROUTES ---
  app.use('/api/stream', createStreamRouter(() => PORT));

  // --- VITE / STATIC FRONTEND ---
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[DeckFiles] Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[DeckFiles] Failed to start:', err);
  process.exit(1);
});

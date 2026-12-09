import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createApp } from './server/app.js';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApp();

  // Vite dev middleware OR production static files
  const distPath = path.resolve(process.cwd(), 'dist');
  const hasDist = fs.existsSync(path.join(distPath, 'index.html'));
  if (process.env.NODE_ENV !== 'production' || !hasDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: false,
        hmr: false,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (result?.code) {
          const patched = result.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
          );
          res.setHeader('Content-Type', 'application/javascript');
          res.send(patched);
          return;
        }
      } catch {
        // Fallback to Vite middleware
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bayan Al-Mushaf server running on http://localhost:${PORT}`);
  });
  httpServer.keepAliveTimeout = 120000;
  httpServer.headersTimeout = 120000;
  httpServer.requestTimeout = 120000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

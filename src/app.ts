import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import { errorHandler, routeNotFound } from './middleware/errorHandler';
import { createApiRouter } from './modules';
import { publicDir } from './services/storage.service';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Images are loaded by the mobile app, so allow them to be embedded cross-origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });

  // Job photos and profile images. ID documents are kept elsewhere and never served here.
  app.use('/files', express.static(publicDir(), { maxAge: '7d', index: false, dotfiles: 'deny' }));

  app.use('/api/v1', createApiRouter());

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}

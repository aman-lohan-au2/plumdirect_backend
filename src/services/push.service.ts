import fs from 'node:fs';

import type { App } from 'firebase-admin/app';

import { env } from '../config/env';
import { logger } from '../utils/logger';

/**
 * Firebase Cloud Messaging is the only Firebase piece left: it is how Android
 * and iOS deliver push. Without a service account, pushes are logged instead,
 * and the app still shows everything in the Updates tab.
 */
let app: App | null | undefined;

function fcmApp(): App | null {
  if (app !== undefined) return app;
  app = null;
  const path = env.firebaseServiceAccountPath;
  if (!path) return null;
  try {
    // Loaded lazily so the API starts without firebase-admin configured.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { cert, initializeApp } = require('firebase-admin/app') as typeof import('firebase-admin/app');
    const account = JSON.parse(fs.readFileSync(path, 'utf8'));
    app = initializeApp({ credential: cert(account) }, 'push');
    logger.info('Push: FCM ready');
  } catch (e) {
    logger.error('Push: could not load the Firebase service account', { error: String(e) });
  }
  return app;
}

export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
  highPriority?: boolean;
}

/** Sends to each token. Returns the tokens FCM says are dead, so they can be removed. */
export async function sendPush(tokens: string[], msg: PushMessage): Promise<string[]> {
  if (tokens.length === 0) return [];
  const fcm = fcmApp();
  if (!fcm) {
    logger.info(`🔔 Push (${tokens.length} device(s)): ${msg.title} | ${msg.body}`);
    return [];
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getMessaging } = require('firebase-admin/messaging') as typeof import('firebase-admin/messaging');
  const dead: string[] = [];
  for (let i = 0; i < tokens.length; i += 500) {
    const chunk = tokens.slice(i, i + 500);
    const res = await getMessaging(fcm).sendEachForMulticast({
      tokens: chunk,
      notification: { title: msg.title, body: msg.body },
      data: msg.data,
      android: {
        priority: msg.highPriority ? 'high' : 'normal',
        notification: { channelId: 'jobs', sound: 'default' },
      },
      apns: {
        headers: { 'apns-priority': msg.highPriority ? '10' : '5' },
        payload: { aps: { sound: 'default' } },
      },
    });
    res.responses.forEach((r, idx) => {
      const code = r.error?.code ?? '';
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token' ||
        code === 'messaging/invalid-argument'
      ) {
        dead.push(chunk[idx]);
      }
    });
  }
  return dead;
}

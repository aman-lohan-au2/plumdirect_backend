import { Router } from 'express';

import adminRoutes from './admin';
import authRoutes from './auth';
import customerRoutes from './customer';
import geoRoutes from './geo';
import jobsRoutes from './jobs';
import notificationsRoutes from './notifications';
import plumberRoutes from './plumber';
import { plumbersRouter, reviewsRouter } from './reviews';
import supportRoutes from './support';

import uploadsRoutes from './uploads';

/** Every API module, mounted under /api/v1. */
export function createApiRouter(): Router {
  const router = Router();
  router.use('/auth', authRoutes);
  router.use('/customer', customerRoutes);
  router.use('/geo', geoRoutes);
  router.use('/plumber', plumberRoutes);
  router.use('/jobs', jobsRoutes);
  router.use('/plumbers', plumbersRouter);
  router.use('/reviews', reviewsRouter);
  router.use('/notifications', notificationsRoutes);
  // The old name, for apps that haven't updated yet.
  router.use('/updates', notificationsRoutes);
  router.use('/uploads', uploadsRoutes);
  router.use('/support', supportRoutes);
  router.use('/admin', adminRoutes);
  return router;
}

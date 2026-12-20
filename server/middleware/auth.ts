import type { Request, Response, NextFunction } from 'express';
import { getApps, getApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { ENV } from '../config.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  name?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

// Guarded single initialization with projectId ONLY (verifyIdToken requires no IAM role)
function getFirebaseAdminAuth() {
  if (!ENV.FIREBASE_PROJECT_ID) {
    return null;
  }
  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: ENV.FIREBASE_PROJECT_ID });
  return getAuth(app);
}

/**
 * Verifies the Firebase Auth ID token sent as `Authorization: Bearer <token>`.
 * Does not check revocation (`verifyIdToken(token)` only) so it requires zero IAM roles
 * and works on both Starter Tier and upgraded Firebase projects.
 */
export async function requireFirebaseAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Provide a valid Bearer ID token.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty authentication token.' });
    return;
  }

  try {
    const adminAuth = getFirebaseAdminAuth();
    if (!adminAuth) {
      res.status(503).json({ error: 'Firebase authentication verification is not configured.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email || '',
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

/**
 * Optional auth middleware for public read endpoints that enrich responses when signed in.
 */
export async function optionalFirebaseAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) {
      try {
        const adminAuth = getFirebaseAdminAuth();
        if (adminAuth) {
          const decoded = await adminAuth.verifyIdToken(token);
          req.user = {
            uid: decoded.uid,
            email: decoded.email || '',
            name: typeof decoded.name === 'string' ? decoded.name : undefined,
          };
        }
      } catch {
        // Ignore invalid optional token and continue unauthenticated
      }
    }
  }
  next();
}

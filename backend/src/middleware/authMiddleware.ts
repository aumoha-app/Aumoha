import { Request, Response, NextFunction } from 'express';
import { getAuth } from 'firebase-admin/auth';

// Extend Express Request interface to include user
declare global {
  namespace Express {
    interface Request {
      user?: {
        uid: string;
        email: string;
        email_verified?: boolean;
      };
    }
  }
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      status: 'error',
      message: 'Unauthorized: No token provided'
    });
  }

  const token = authHeader.split('Bearer ')[1];

  const isMockToken = token.startsWith('mock-token-');

  if (isMockToken && process.env.NODE_ENV !== 'production' && process.env.ALLOW_MOCK_AUTH === 'true') {
    // Parse mock uid and email from the mock token if formatted as 'mock-token-uid:email'
    let uid = 'mock-uid-default';
    let email = 'test@example.com';
    
    if (isMockToken) {
      const parts = token.replace('mock-token-', '').split(':');
      if (parts[0]) uid = `mock-uid-${parts[0]}`;
      if (parts[1]) email = parts[1];
    }

    req.user = {
      uid,
      email,
      email_verified: true
    };
    
    return next();
  }

  try {
    const decodedToken = await getAuth().verifyIdToken(token);

    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email || '',
      email_verified: decodedToken.email_verified
    };
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({
      status: 'error',
      message: 'Unauthorized: Invalid token'
    });
  }
}

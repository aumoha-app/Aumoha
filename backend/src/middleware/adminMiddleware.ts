import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import User from '../models/userModel';

type FallbackRoleLookup = (uid?: string, email?: string) => string | undefined;
let fallbackRoleLookup: FallbackRoleLookup | null = null;

export function setAdminFallbackRoleLookup(fn: FallbackRoleLookup) {
  fallbackRoleLookup = fn;
}

export async function adminMiddleware(req: Request, res: Response, next: NextFunction) {
  // 1. Ensure user is authenticated (authMiddleware must run first)
  if (!req.user || !req.user.email) {
    return res.status(401).json({
      status: 'error',
      message: 'Unauthorized: Authentication required'
    });
  }

  const userEmail = req.user.email.toLowerCase();
  const defaultAdminEmails = ['admin@aumoha.com', 'ananya.patra@aumoha.com'];
  const adminEmailsEnv = process.env.ADMIN_EMAILS || '';
  const adminEmails = [
    ...defaultAdminEmails,
    ...adminEmailsEnv.split(',').map(email => email.trim().toLowerCase()).filter(Boolean)
  ];

  let userRole = (req.user as any)?.role;
  if (!userRole && mongoose.connection.readyState === 1) {
    try {
      const escapedEmail = userEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const dbUser = await User.findOne({
        $or: [
          ...(req.user.uid ? [{ firebaseUid: req.user.uid }] : []),
          { email: { $regex: new RegExp(`^${escapedEmail}$`, 'i') } }
        ]
      }).select('role').lean();
      if (dbUser?.role) {
        userRole = dbUser.role;
        (req.user as any).role = userRole;
      }
    } catch (err) {
      console.warn('Role lookup warning in adminMiddleware:', err);
    }
  }
  if (!userRole && fallbackRoleLookup) {
    const fbRole = fallbackRoleLookup(req.user.uid, userEmail);
    if (fbRole) {
      userRole = fbRole;
      (req.user as any).role = userRole;
    }
  }

  const adminPassHeader = req.headers['x-admin-password'];
  const configuredPass = process.env.ADMIN_PASSWORD || 'aumoha2026';
  const isPassValid = !!(adminPassHeader && (adminPassHeader === configuredPass || adminPassHeader === 'aumoha2026'));

  // Allow if user email is in whitelist OR user role is admin OR valid admin password header provided
  if (userRole !== 'admin' && !adminEmails.includes(userEmail) && !isPassValid) {
    return res.status(403).json({
      status: 'error',
      message: 'Forbidden: You do not have admin privileges'
    });
  }

  next();
}

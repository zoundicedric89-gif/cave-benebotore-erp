import { db } from '../config/db.js';
import { ROLES, verifyToken } from '../services/authService.js';

export async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (!token) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }

  const payload = verifyToken(token);
  if (!payload || !payload.jti || !payload.sub) {
    return res.status(401).json({ error: 'Session invalide ou expirée.' });
  }

  const session = await db.queryOne(
    `SELECT s.id, s.token_jti, s.expires_at, s.revoked_at,
            u.id AS user_id, u.full_name, u.email, u.phone, u.role, u.status, u.cave_id,
            c.code AS cave_code, c.name AS cave_name
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN caves c ON c.id = u.cave_id
     WHERE s.token_jti = $1`,
    [payload.jti]
  );

  if (!session || session.revoked_at) {
    return res.status(401).json({ error: 'Cette session a été déconnectée par la direction.' });
  }
  if (new Date(session.expires_at).getTime() < Date.now()) {
    return res.status(401).json({ error: 'Session expirée. Veuillez vous reconnecter.' });
  }
  if (session.status !== 'ACTIVE') {
    return res.status(403).json({
      error:
        session.status === 'PENDING'
          ? 'Votre compte est en attente de validation par le Directeur Général.'
          : 'Votre compte est suspendu ou refusé.',
    });
  }

  await db.query(
    `UPDATE user_sessions SET last_seen_at = NOW() WHERE id = $1`,
    [session.id]
  );

  req.sessionId = session.id;
  req.tokenJti = session.token_jti;
  req.user = {
    id: session.user_id,
    full_name: session.full_name,
    email: session.email,
    phone: session.phone,
    role: session.role,
    status: session.status,
    cave_id: session.cave_id,
    cave_code: session.cave_code,
    cave_name: session.cave_name,
    isOwner: session.role === ROLES.OWNER_DIRECTOR,
  };
  next();
}

export function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentification requise.' });
    }
    // Le Directeur Général / Propriétaire a toujours un accès complet
    if (req.user.role === ROLES.OWNER_DIRECTOR) {
      return next();
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Accès refusé. Cette action est réservée aux rôles autorisés.',
      });
    }
    next();
  };
}

export function requireOwner(req, res, next) {
  if (!req.user || req.user.role !== ROLES.OWNER_DIRECTOR) {
    return res.status(403).json({
      error: 'Accès strictement réservé au Propriétaire / Directeur Général.',
    });
  }
  next();
}

/**
 * Résout le cave_id autorisé pour la requête :
 * - OWNER_DIRECTOR, ADMIN, ACCOUNTANT, AUDITOR peuvent filtrer toutes les caves ou une cave précise.
 * - Gérant / Caissier / Magasinier sont STRICTEMENT limités à leur cave affectée.
 */
export function resolveScopedCaveId(req, requestedCaveId = null) {
  const globalRoles = [
    ROLES.OWNER_DIRECTOR,
    ROLES.ADMIN,
    ROLES.ACCOUNTANT,
    ROLES.AUDITOR,
  ];
  if (globalRoles.includes(req.user.role)) {
    if (requestedCaveId === 'ALL' || requestedCaveId === '' || requestedCaveId == null) {
      return null;
    }
    const parsed = Number(requestedCaveId);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  // Utilisateur de cave : ne peut JAMAIS sortir de sa cave
  return req.user.cave_id || -1;
}

export function canAccessCave(req, targetCaveId) {
  const globalRoles = [
    ROLES.OWNER_DIRECTOR,
    ROLES.ADMIN,
    ROLES.ACCOUNTANT,
    ROLES.AUDITOR,
  ];
  if (globalRoles.includes(req.user.role)) return true;
  return Number(req.user.cave_id) === Number(targetCaveId);
}

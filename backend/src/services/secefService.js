import crypto from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Calcule une empreinte cryptographique interne SHA-256 pour détecter
 * toute altération ultérieure d'une facture locale.
 */
export function computeInvoiceFingerprint({
  invoiceNumber,
  docType,
  caveId,
  customerName,
  totalTtc,
  createdAtIso,
}) {
  const canonical = [
    'CAVE_BENEBOTORE_PALING_WENDE_SARL',
    invoiceNumber,
    docType,
    String(caveId),
    customerName,
    String(Math.round(Number(totalTtc || 0))),
    createdAtIso,
  ].join('|');

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Adaptateur SECeF / SFE (Direction Générale des Impôts - Burkina Faso).
 *
 * IMPORTANT : Tant que le logiciel n'est pas relié à un Module de Contrôle
 * de Facturation (MCF) physique ou homologué comme SFE auprès de la DGI
 * (attestation + ISF + plateforme SYGMEF), ce service retourne strictement
 * NOT_CERTIFIED et n'invente JAMAIS de faux code SECeF/NIM/QR code.
 */
export function prepareFiscalCertification(invoicePayload) {
  const hash = computeInvoiceFingerprint(invoicePayload);

  if (env.secef.mode === 'local_unverified') {
    return {
      sha256Hash: hash,
      status: 'VALIDATED_LOCAL',
      secefStatus: 'NOT_CERTIFIED',
      secefCode: '',
      secefNim: '',
      secefQrData: '',
      notice:
        'Document validé localement — NON CERTIFIÉ SECeF/DGI (intégration et homologation requises).',
    };
  }

  // Point d'extension pour future intégration MCF physique ou API SFE/SYGMEF homologuée.
  return {
    sha256Hash: hash,
    status: 'PENDING_CERTIFICATION',
    secefStatus: 'PENDING_HOMOLOGATION',
    secefCode: '',
    secefNim: '',
    secefQrData: '',
    notice:
      'En attente du connecteur SECeF/SFE homologué par la DGI du Burkina Faso.',
  };
}

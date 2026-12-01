/**
 * Opérateur des paiements SasPay déjà encaissés (1er décembre 2026) : la répartition des
 * encaissements par opérateur (tableau de bord) lit le réseau inscrit dans le détail du paiement
 * (« Réseau Airtel Money »), enregistré depuis ce jour à la vérification de chaque paiement.
 * Pour les paiements antérieurs, le réseau est relu une seule fois chez SasPay
 * (`GET /payments/{id}/verify/`, puis `GET /networks/{id}/`), en lecture seule, une requête à la
 * fois et espacées ; il est ajouté au détail. Rien d'autre n'est modifié.
 */
import { reseauDuDetail, SasPay } from '../domaine/src/index.ts';
import type { Payload } from 'payload';

import { prestataire } from './paiement';

const ACTION = 'paiements SasPay : opérateur ajouté au détail (répartition des encaissements)';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function rattraperReseauxSasPay(payload: Payload): Promise<void> {
  if (process.env.PAIEMENT_PRESTATAIRE !== 'saspay') return;
  if ((await payload.count({ collection: 'journal-actions', where: { action: { equals: ACTION } } })).totalDocs > 0) return;
  const p = prestataire('saspay');
  if (!(p instanceof SasPay)) return;

  const { docs } = await payload.find({ collection: 'commandes', where: { statut: { equals: 'payee' } }, depth: 0, limit: 10_000, pagination: false });
  const aCompleter = docs.filter((c) => {
    const moyen = c.paiement?.moyen;
    return moyen !== 'especes' && moyen !== 'code_marchand' && moyen !== 'prevente' && /^SasPay \S+/.test(c.paiement?.detail ?? '') && !reseauDuDetail(c.paiement?.detail);
  });
  const completes: string[] = [];
  const echecs: string[] = [];
  for (const c of aCompleter) {
    const detail = c.paiement!.detail!;
    const id = /^SasPay (\S+)/.exec(detail)![1]!;
    try {
      const reseau = await p.reseauDuPaiement(id);
      if (reseau) {
        await payload.update({ collection: 'commandes', id: c.id, data: { paiement: { ...c.paiement, detail: detail.replace(/^SasPay \S+/, (m) => `${m} · Réseau ${reseau}`) } } });
        completes.push(c.numero);
      } else echecs.push(`${c.numero} (réseau non indiqué)`);
    } catch (err) {
      echecs.push(`${c.numero} (${(err as Error).message})`);
    }
    await pause(500);
  }
  await payload.create({ collection: 'journal-actions', data: { action: ACTION, collection: 'commandes', details: { completes, echecs } } });
  payload.logger.info(`SasPay : opérateur ajouté à ${completes.length} paiement(s)${echecs.length ? ` ; non trouvé pour ${echecs.join(', ')}` : ''}.`);
}

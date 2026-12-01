/**
 * Rapports financiers du back-office (1er décembre 2026, demande du Commanditaire) : encaissements
 * par moyen de paiement, par opérateur, par période et par jour, avec le détail par client, et
 * l'export CSV correspondant. Lecture seule, calculée à chaque affichage à partir des commandes
 * payées (date de paiement, heure de Libreville). Calculs purs dans domaine/src/encaissements.ts.
 */
import {
  encaissementsParJour,
  filtrerEncaissements,
  LIBELLES_MOYENS,
  lirePeriode,
  montantsSasPay,
  moyenDe,
  operateurDe,
  repartirEncaissements,
  type CleMoyen,
  type FiltreMoyen,
  type FiltreOperateur,
  type JourEncaissements,
  type PeriodePredefinie,
  type Repartition,
} from '../domaine/src/index.ts';
import type { Payload } from 'payload';

import { csv } from './tableau';

export interface LigneRapport {
  numero: string;
  payeeA: string;
  client: string;
  telephone: string;
  email: string;
  moyen: CleMoyen;
  moyenLibelle: string;
  operateur: string | null;
  detail: string;
  encaissePar: string;
  articles: string;
  montantXAF: number;
  debiteXAF: number | null;
  netXAF: number | null;
  fraisXAF: number | null;
}

export interface Rapport {
  periode: { du: string; au: string; predefinie: PeriodePredefinie | null };
  moyen: FiltreMoyen;
  operateur: FiltreOperateur;
  lignes: LigneRapport[];
  repartition: Repartition;
  parJour: JourEncaissements[];
  indicateurs: {
    /** Encaissements de la boutique (préventes exclues). */
    totalXAF: number;
    commandes: number;
    panierMoyenXAF: number | null;
    preventesXAF: number;
    netSasPayXAF: number | null;
    fraisSasPayXAF: number | null;
  };
}

const MOYENS: FiltreMoyen[] = ['tous', 'saspay', 'code_marchand', 'especes', 'prevente'];
const OPERATEURS: FiltreOperateur[] = ['tous', 'airtel', 'moov', 'autres', 'non_precise'];

export type ParametresRapport = Record<string, string | string[] | undefined>;
const valeur = (p: ParametresRapport, cle: string) => {
  const v = p[cle];
  return (Array.isArray(v) ? v[0] : v) || null;
};

export async function rapportEncaissements(payload: Payload, parametres: ParametresRapport, maintenant = new Date()): Promise<Rapport> {
  const periode = lirePeriode(valeur(parametres, 'du'), valeur(parametres, 'au'), valeur(parametres, 'periode'), maintenant);
  const moyen = (MOYENS.find((m) => m === valeur(parametres, 'moyen')) ?? 'tous') as FiltreMoyen;
  const operateur = (OPERATEURS.find((o) => o === valeur(parametres, 'operateur')) ?? 'tous') as FiltreOperateur;

  const { docs } = await payload.find({ collection: 'commandes', where: { statut: { equals: 'payee' } }, depth: 0, limit: 100_000, pagination: false });
  const commandes = docs.map((c) => ({
    commande: c,
    totalXAF: c.totalXAF,
    moyen: c.paiement?.moyen,
    prestataire: c.paiement?.prestataire,
    detail: c.paiement?.detail,
    operateurCodeMarchand: c.codeMarchand?.operateur,
    payeeA: c.paiement?.payeeA ?? c.updatedAt,
  }));
  const retenues = filtrerEncaissements(commandes, { periode, moyen, operateur }).sort((a, b) => b.payeeA.localeCompare(a.payeeA));

  const lignes: LigneRapport[] = retenues.map((r) => {
    const c = r.commande;
    const m = moyenDe(r);
    const sasPay = m === 'saspay' ? montantsSasPay(r.detail) : { debiteXAF: null, netXAF: null, fraisXAF: null };
    return {
      numero: c.numero,
      payeeA: r.payeeA,
      client: [c.prenom, c.nom].filter(Boolean).join(' '),
      telephone: c.telephone ?? '',
      email: c.email ?? '',
      moyen: m,
      moyenLibelle: c.paiement?.moyen === 'carte' ? 'Carte bancaire (SasPay)' : LIBELLES_MOYENS[m],
      operateur: operateurDe(r),
      detail: c.paiement?.detail ?? '',
      encaissePar: c.paiement?.encaissePar ?? '',
      articles: (c.lignes ?? []).filter((l) => !l.kitDe).map((l) => `${l.quantite} × ${l.libelle}`).join(', '),
      montantXAF: r.totalXAF,
      ...sasPay,
    };
  });

  const repartition = repartirEncaissements(retenues);
  const somme = (cle: 'netXAF' | 'fraisXAF') => {
    const connus = lignes.filter((l) => l[cle] !== null);
    return connus.length ? connus.reduce((s, l) => s + (l[cle] ?? 0), 0) : null;
  };
  const boutique = repartition.totalBoutique;
  return {
    periode,
    moyen,
    operateur,
    lignes,
    repartition,
    parJour: encaissementsParJour(retenues),
    indicateurs: {
      totalXAF: boutique.montantXAF,
      commandes: boutique.commandes,
      panierMoyenXAF: boutique.commandes ? Math.round(boutique.montantXAF / boutique.commandes) : null,
      preventesXAF: repartition.groupes.find((g) => g.cle === 'prevente')?.montantXAF ?? 0,
      netSasPayXAF: somme('netXAF'),
      fraisSasPayXAF: somme('fraisXAF'),
    },
  };
}

const dateHeure = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Libreville' });

/** Export CSV (séparateur « ; », BOM UTF-8 : s'ouvre directement dans Excel en français). */
export function csvRapport(r: Rapport): string {
  return csv(
    ['Payée le (Libreville)', 'Commande', 'Client', 'Téléphone', 'E-mail', 'Moyen de paiement', 'Opérateur', 'Encaissé ou validé par', 'Articles', 'Montant (F CFA)', 'Débité au client (F CFA)', 'Net reçu SasPay (F CFA)', 'Frais SasPay (F CFA)', 'Détail du paiement'],
    r.lignes.map((l) => [
      dateHeure.format(new Date(l.payeeA)),
      l.numero,
      l.client,
      l.telephone,
      l.email,
      l.moyenLibelle,
      l.operateur ?? '',
      l.encaissePar,
      l.articles,
      l.montantXAF,
      l.debiteXAF ?? '',
      l.netXAF ?? '',
      l.fraisXAF ?? '',
      l.detail,
    ]),
  );
}

/** Nom du fichier exporté : « encaissements-2026-11-01-au-2026-11-30.csv ». */
export const nomExport = (r: Rapport) => `encaissements-${r.periode.du}-au-${r.periode.au}${r.moyen !== 'tous' ? `-${r.moyen}` : ''}${r.operateur !== 'tous' ? `-${r.operateur}` : ''}.csv`;


/**
 * Répartition des encaissements par moyen de paiement et par opérateur (tableau de bord du
 * back-office, 1er décembre 2026, demande du Commanditaire) :
 * - Mobile Money en ligne (SasPay), par réseau : opérateur lu chez SasPay à la vérification du
 *   paiement (« Réseau Airtel Money » dans le détail du paiement) ; carte bancaire à part ;
 * - Mobile Money par code marchand, par opérateur choisi par le client (Airtel Money, Moov Money) ;
 * - espèces encaissées à la COM Boutique ;
 * - préventes, payées avant l'ouverture de la boutique : affichées à part, ce ne sont pas des
 *   encaissements de la boutique.
 * Montants : total des commandes payées (prix des articles et frais de livraison, hors frais
 * SasPay payés par le client).
 */
export type CleMoyen = 'saspay' | 'code_marchand' | 'especes' | 'prevente';

export interface CommandeEncaissee {
  totalXAF: number;
  moyen?: string | null;
  prestataire?: string | null;
  detail?: string | null;
  /** Opérateur choisi pour un paiement par code marchand (`airtel`, `moov`). */
  operateurCodeMarchand?: string | null;
}

export interface LigneRepartition {
  libelle: string;
  montantXAF: number;
  commandes: number;
}

export interface GroupeRepartition extends LigneRepartition {
  cle: CleMoyen;
  operateurs: LigneRepartition[];
}

export interface Repartition {
  groupes: GroupeRepartition[];
  /** Encaissements de la boutique (préventes exclues). */
  totalBoutique: LigneRepartition;
  /** Par opérateur, tous moyens Mobile Money confondus (en ligne et code marchand). */
  parOperateur: LigneRepartition[];
}

export const AIRTEL = 'Airtel Money';
export const MOOV = 'Moov Money';
export const NON_PRECISE = 'Opérateur non précisé';
const CARTE = 'Carte bancaire';

const LIBELLES: Record<CleMoyen, string> = {
  saspay: 'Mobile Money en ligne (SasPay)',
  code_marchand: 'Mobile Money par code marchand',
  especes: 'Espèces (COM Boutique)',
  prevente: 'Préventes (payées avant l’ouverture)',
};

/** Nom d'opérateur harmonisé : « Airtel Money », « Moov Money », sinon le nom du réseau. */
export function operateurDeReseau(nom: string | null | undefined): string {
  const n = (nom ?? '').trim();
  if (!n) return NON_PRECISE;
  if (/airtel/i.test(n)) return AIRTEL;
  if (/moov|mobicash/i.test(n)) return MOOV;
  return n;
}

/** Réseau inscrit dans le détail d'un paiement SasPay (« … · Réseau Airtel Money · … »). */
export function reseauDuDetail(detail: string | null | undefined): string | null {
  const m = /Réseau ([^·]+?)\s*(?:·|$)/.exec(detail ?? '');
  return m ? m[1]!.trim() : null;
}

export function moyenDe(c: CommandeEncaissee): CleMoyen {
  if (c.moyen === 'especes') return 'especes';
  if (c.moyen === 'code_marchand') return 'code_marchand';
  if (c.moyen === 'prevente') return 'prevente';
  return 'saspay';
}

export function operateurDe(c: CommandeEncaissee): string | null {
  switch (moyenDe(c)) {
    case 'code_marchand':
      return c.operateurCodeMarchand === 'airtel' ? AIRTEL : c.operateurCodeMarchand === 'moov' ? MOOV : NON_PRECISE;
    case 'saspay':
      return c.moyen === 'carte' ? CARTE : operateurDeReseau(reseauDuDetail(c.detail));
    default:
      return null;
  }
}

const ajouter = (l: LigneRepartition, montant: number) => {
  l.montantXAF += montant;
  l.commandes += 1;
};

/** Ordre d'affichage des opérateurs : Airtel, Moov, autres réseaux, carte, non précisé. */
const rang = (libelle: string) => (libelle === AIRTEL ? 0 : libelle === MOOV ? 1 : libelle === CARTE ? 3 : libelle === NON_PRECISE ? 4 : 2);
const trier = (l: LigneRepartition[]) => l.sort((a, b) => rang(a.libelle) - rang(b.libelle) || b.montantXAF - a.montantXAF);

/** Répartition des commandes payées (le filtre sur le statut est fait par l'appelant). */
export function repartirEncaissements(commandes: CommandeEncaissee[]): Repartition {
  const groupes = new Map<CleMoyen, GroupeRepartition>(
    (Object.keys(LIBELLES) as CleMoyen[]).map((cle) => [cle, { cle, libelle: LIBELLES[cle], montantXAF: 0, commandes: 0, operateurs: [] }]),
  );
  const parOperateur = new Map<string, LigneRepartition>();
  const totalBoutique: LigneRepartition = { libelle: 'Encaissements de la boutique', montantXAF: 0, commandes: 0 };

  for (const c of commandes) {
    const cle = moyenDe(c);
    const g = groupes.get(cle)!;
    ajouter(g, c.totalXAF);
    if (cle !== 'prevente') ajouter(totalBoutique, c.totalXAF);
    const op = operateurDe(c);
    if (!op) continue;
    let ligne = g.operateurs.find((o) => o.libelle === op);
    if (!ligne) g.operateurs.push((ligne = { libelle: op, montantXAF: 0, commandes: 0 }));
    ajouter(ligne, c.totalXAF);
    if (op !== CARTE) {
      if (!parOperateur.has(op)) parOperateur.set(op, { libelle: op, montantXAF: 0, commandes: 0 });
      ajouter(parOperateur.get(op)!, c.totalXAF);
    }
  }
  for (const g of groupes.values()) trier(g.operateurs);
  return { groupes: [...groupes.values()], totalBoutique, parOperateur: trier([...parOperateur.values()]) };
}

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

// ——— Rapports financiers (1er décembre 2026) : période, filtres, série par jour ———

export type FiltreMoyen = 'tous' | CleMoyen;
export type FiltreOperateur = 'tous' | 'airtel' | 'moov' | 'autres' | 'non_precise';
export type PeriodePredefinie = 'aujourdhui' | 'hier' | '7j' | '30j' | 'mois' | 'mois_precedent' | 'tout';

/** Période en jours de Libreville (AAAA-MM-JJ), bornes incluses. */
export interface Periode {
  du: string;
  au: string;
}

/** Ouverture de la billetterie : début de « Depuis l'ouverture ». */
export const OUVERTURE_VENTES = '2026-10-25';

const DECALAGE_LIBREVILLE = 3600_000;
/** Jour de Libreville (AAAA-MM-JJ) d'un instant. */
export const jourDe = (instant: Date | string) => new Date(new Date(instant).getTime() + DECALAGE_LIBREVILLE).toISOString().slice(0, 10);
const decaler = (jour: string, jours: number) => new Date(Date.parse(`${jour}T00:00:00Z`) + jours * 86_400_000).toISOString().slice(0, 10);
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

export function periodePredefinie(p: PeriodePredefinie, maintenant = new Date()): Periode {
  const auj = jourDe(maintenant);
  const mois = auj.slice(0, 8);
  switch (p) {
    case 'aujourdhui':
      return { du: auj, au: auj };
    case 'hier':
      return { du: decaler(auj, -1), au: decaler(auj, -1) };
    case '7j':
      return { du: decaler(auj, -6), au: auj };
    case '30j':
      return { du: decaler(auj, -29), au: auj };
    case 'mois':
      return { du: `${mois}01`, au: auj };
    case 'mois_precedent': {
      const fin = decaler(`${mois}01`, -1);
      return { du: `${fin.slice(0, 8)}01`, au: fin };
    }
    default:
      return { du: OUVERTURE_VENTES, au: auj };
  }
}

/** Période saisie (du, au) ou prédéfinie ; dates invalides ou inversées corrigées. */
export function lirePeriode(du: string | null | undefined, au: string | null | undefined, predefinie: string | null | undefined, maintenant = new Date()): Periode & { predefinie: PeriodePredefinie | null } {
  const presets: PeriodePredefinie[] = ['aujourdhui', 'hier', '7j', '30j', 'mois', 'mois_precedent', 'tout'];
  if (predefinie && presets.includes(predefinie as PeriodePredefinie) && !du && !au) return { ...periodePredefinie(predefinie as PeriodePredefinie, maintenant), predefinie: predefinie as PeriodePredefinie };
  const defaut = periodePredefinie('tout', maintenant);
  const d = du && JOUR.test(du) ? du : defaut.du;
  const a = au && JOUR.test(au) ? au : defaut.au;
  return d <= a ? { du: d, au: a, predefinie: du || au ? null : 'tout' } : { du: a, au: d, predefinie: null };
}

export function cleOperateur(c: CommandeEncaissee): Exclude<FiltreOperateur, 'tous'> | null {
  const op = operateurDe(c);
  if (op === null) return null;
  if (op === AIRTEL) return 'airtel';
  if (op === MOOV) return 'moov';
  if (op === NON_PRECISE) return 'non_precise';
  return 'autres';
}

/** Commandes payées dans la période, du moyen et de l'opérateur demandés. */
export function filtrerEncaissements<T extends CommandeEncaissee & { payeeA: string }>(
  commandes: T[],
  f: { periode: Periode; moyen?: FiltreMoyen; operateur?: FiltreOperateur },
): T[] {
  return commandes.filter((c) => {
    const j = jourDe(c.payeeA);
    if (j < f.periode.du || j > f.periode.au) return false;
    if (f.moyen && f.moyen !== 'tous' && moyenDe(c) !== f.moyen) return false;
    if (f.operateur && f.operateur !== 'tous' && cleOperateur(c) !== f.operateur) return false;
    return true;
  });
}

export interface JourEncaissements {
  jour: string;
  commandes: number;
  montantXAF: number;
  parMoyen: Record<CleMoyen, number>;
}

/** Encaissements jour par jour (jours de Libreville), du plus récent au plus ancien. */
export function encaissementsParJour(commandes: (CommandeEncaissee & { payeeA: string })[]): JourEncaissements[] {
  const jours = new Map<string, JourEncaissements>();
  for (const c of commandes) {
    const j = jourDe(c.payeeA);
    if (!jours.has(j)) jours.set(j, { jour: j, commandes: 0, montantXAF: 0, parMoyen: { saspay: 0, code_marchand: 0, especes: 0, prevente: 0 } });
    const l = jours.get(j)!;
    l.commandes += 1;
    l.montantXAF += c.totalXAF;
    l.parMoyen[moyenDe(c)] += c.totalXAF;
  }
  return [...jours.values()].sort((a, b) => b.jour.localeCompare(a.jour));
}

/** Montants SasPay inscrits au détail du paiement (« débité … F CFA · net reçu … · frais SasPay … »). */
export function montantsSasPay(detail: string | null | undefined): { debiteXAF: number | null; netXAF: number | null; fraisXAF: number | null } {
  const lire = (cle: string) => {
    const m = new RegExp(`${cle} ([\\d\\s\\u202f\\u00a0]+) F CFA`).exec(detail ?? '');
    return m ? Number(m[1]!.replace(/\D/g, '')) : null;
  };
  return { debiteXAF: lire('débité'), netXAF: lire('net reçu'), fraisXAF: lire('frais SasPay') };
}

export const LIBELLES_MOYENS = LIBELLES;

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

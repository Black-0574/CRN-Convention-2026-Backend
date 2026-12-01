// Répartition des encaissements par moyen et par opérateur (1er décembre 2026, encaissements.ts).
import { describe, expect, it } from 'vitest';

import { encaissementsParJour, filtrerEncaissements, lirePeriode, montantsSasPay, operateurDeReseau, periodePredefinie, repartirEncaissements, reseauDuDetail } from '../src/encaissements';

describe('réseau et opérateur', () => {
  it('lit le réseau dans le détail SasPay', () => {
    expect(reseauDuDetail('SasPay 9c3f · Réseau Airtel Money · débité 152 250 F CFA · net reçu 150 000 F CFA')).toBe('Airtel Money');
    expect(reseauDuDetail('SasPay 9c3f · débité 152 250 F CFA')).toBeNull();
    expect(reseauDuDetail(null)).toBeNull();
  });

  it('harmonise les noms d’opérateur', () => {
    expect(operateurDeReseau('Airtel Money Gabon')).toBe('Airtel Money');
    expect(operateurDeReseau('Moov Africa')).toBe('Moov Money');
    expect(operateurDeReseau('Mobicash')).toBe('Moov Money');
    expect(operateurDeReseau('Orange Money')).toBe('Orange Money');
    expect(operateurDeReseau('')).toBe('Opérateur non précisé');
  });
});

describe('repartirEncaissements', () => {
  const r = repartirEncaissements([
    { totalXAF: 150_000, moyen: 'mobile_money', detail: 'SasPay a · Réseau Airtel Money · débité 152 250 F CFA' },
    { totalXAF: 50_000, moyen: 'mobile_money', detail: 'SasPay b · Réseau Moov Money · débité 50 750 F CFA' },
    { totalXAF: 20_000, moyen: 'mobile_money', detail: 'SasPay c · débité 20 300 F CFA' },
    { totalXAF: 10_000, moyen: null, prestataire: 'saspay', detail: 'SasPay d · Réseau MTN Mobile Money' },
    { totalXAF: 100_000, moyen: 'code_marchand', operateurCodeMarchand: 'airtel' },
    { totalXAF: 5_000, moyen: 'code_marchand', operateurCodeMarchand: 'moov' },
    { totalXAF: 25_000, moyen: 'especes' },
    { totalXAF: 120_000, moyen: 'prevente' },
  ]);
  const groupe = (cle: string) => r.groupes.find((g) => g.cle === cle)!;

  it('totalise chaque moyen de paiement', () => {
    expect(groupe('saspay')).toMatchObject({ montantXAF: 230_000, commandes: 4 });
    expect(groupe('code_marchand')).toMatchObject({ montantXAF: 105_000, commandes: 2 });
    expect(groupe('especes')).toMatchObject({ montantXAF: 25_000, commandes: 1, operateurs: [] });
    expect(groupe('prevente')).toMatchObject({ montantXAF: 120_000, commandes: 1 });
  });

  it('répartit par opérateur, Airtel puis Moov, autres réseaux, non précisé', () => {
    expect(groupe('saspay').operateurs.map((o) => [o.libelle, o.montantXAF])).toEqual([
      ['Airtel Money', 150_000],
      ['Moov Money', 50_000],
      ['MTN Mobile Money', 10_000],
      ['Opérateur non précisé', 20_000],
    ]);
    expect(groupe('code_marchand').operateurs.map((o) => [o.libelle, o.montantXAF])).toEqual([
      ['Airtel Money', 100_000],
      ['Moov Money', 5_000],
    ]);
  });

  it('exclut les préventes du total de la boutique et cumule les opérateurs Mobile Money', () => {
    expect(r.totalBoutique).toMatchObject({ montantXAF: 360_000, commandes: 7 });
    expect(r.parOperateur.find((o) => o.libelle === 'Airtel Money')).toMatchObject({ montantXAF: 250_000, commandes: 2 });
    expect(r.parOperateur.find((o) => o.libelle === 'Moov Money')).toMatchObject({ montantXAF: 55_000, commandes: 2 });
  });
});

describe('rapports : périodes, filtres, jours, montants SasPay', () => {
  const maintenant = new Date('2026-12-01T10:00:00Z');

  it('calcule les périodes prédéfinies en jours de Libreville', () => {
    expect(periodePredefinie('aujourdhui', maintenant)).toEqual({ du: '2026-12-01', au: '2026-12-01' });
    expect(periodePredefinie('hier', maintenant)).toEqual({ du: '2026-11-30', au: '2026-11-30' });
    expect(periodePredefinie('7j', maintenant)).toEqual({ du: '2026-11-25', au: '2026-12-01' });
    expect(periodePredefinie('mois', maintenant)).toEqual({ du: '2026-12-01', au: '2026-12-01' });
    expect(periodePredefinie('mois_precedent', maintenant)).toEqual({ du: '2026-11-01', au: '2026-11-30' });
    expect(periodePredefinie('tout', maintenant)).toEqual({ du: '2026-10-25', au: '2026-12-01' });
    // 23 h 30 UTC le 30 novembre = 0 h 30 le 1er décembre à Libreville.
    expect(periodePredefinie('aujourdhui', new Date('2026-11-30T23:30:00Z'))).toEqual({ du: '2026-12-01', au: '2026-12-01' });
  });

  it('lit une période saisie, la corrige si elle est inversée ou invalide', () => {
    expect(lirePeriode('2026-11-01', '2026-11-15', null, maintenant)).toMatchObject({ du: '2026-11-01', au: '2026-11-15', predefinie: null });
    expect(lirePeriode('2026-11-15', '2026-11-01', null, maintenant)).toMatchObject({ du: '2026-11-01', au: '2026-11-15' });
    expect(lirePeriode('n’importe quoi', null, null, maintenant)).toMatchObject({ du: '2026-10-25', au: '2026-12-01' });
    expect(lirePeriode(null, null, '7j', maintenant)).toMatchObject({ du: '2026-11-25', au: '2026-12-01', predefinie: '7j' });
  });

  const commandes = [
    { totalXAF: 150_000, moyen: 'mobile_money', detail: 'SasPay a · Réseau Airtel Money · débité 152 250 F CFA · net reçu 150 000 F CFA · frais SasPay 2 250 F CFA', payeeA: '2026-11-30T23:30:00Z' },
    { totalXAF: 50_000, moyen: 'code_marchand', operateurCodeMarchand: 'moov', payeeA: '2026-11-30T10:00:00Z' },
    { totalXAF: 25_000, moyen: 'especes', payeeA: '2026-11-29T10:00:00Z' },
    { totalXAF: 100_000, moyen: 'code_marchand', operateurCodeMarchand: 'airtel', payeeA: '2026-11-29T12:00:00Z' },
  ];

  it('filtre par période (jour de Libreville), moyen et opérateur', () => {
    const p = { du: '2026-11-30', au: '2026-11-30' };
    expect(filtrerEncaissements(commandes, { periode: p }).map((c) => c.totalXAF)).toEqual([50_000]);
    expect(filtrerEncaissements(commandes, { periode: { du: '2026-11-29', au: '2026-12-01' }, moyen: 'code_marchand' }).map((c) => c.totalXAF)).toEqual([50_000, 100_000]);
    expect(filtrerEncaissements(commandes, { periode: { du: '2026-11-29', au: '2026-12-01' }, operateur: 'airtel' }).map((c) => c.totalXAF)).toEqual([150_000, 100_000]);
    expect(filtrerEncaissements(commandes, { periode: { du: '2026-11-29', au: '2026-12-01' }, operateur: 'moov', moyen: 'saspay' })).toEqual([]);
  });

  it('regroupe par jour, du plus récent au plus ancien', () => {
    const j = encaissementsParJour(commandes);
    expect(j.map((x) => [x.jour, x.commandes, x.montantXAF])).toEqual([
      ['2026-12-01', 1, 150_000],
      ['2026-11-30', 1, 50_000],
      ['2026-11-29', 2, 125_000],
    ]);
    expect(j[2]!.parMoyen).toEqual({ saspay: 0, code_marchand: 100_000, especes: 25_000, prevente: 0 });
  });

  it('lit les montants SasPay du détail', () => {
    expect(montantsSasPay(commandes[0]!.detail)).toEqual({ debiteXAF: 152_250, netXAF: 150_000, fraisXAF: 2_250 });
    expect(montantsSasPay(null)).toEqual({ debiteXAF: null, netXAF: null, fraisXAF: null });
  });
});

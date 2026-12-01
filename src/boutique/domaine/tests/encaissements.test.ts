// Répartition des encaissements par moyen et par opérateur (1er décembre 2026, encaissements.ts).
import { describe, expect, it } from 'vitest';

import { operateurDeReseau, repartirEncaissements, reseauDuDetail } from '../src/encaissements';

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

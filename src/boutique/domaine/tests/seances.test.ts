// Séance du moment au contrôle d'accès (30 novembre 2026, seances.ts).
import { describe, expect, it } from 'vitest';

import { etatSeance, seancesDuMoment } from '../src/seances';

// Horaires réels de l'Académie le 8 décembre (UTC ; Libreville = UTC+1).
const batisseurs = { code: 'b', debut: '2026-12-08T08:00:00.000Z', fin: '2026-12-08T09:00:00.000Z' };
const mystere = { code: 'm', debut: '2026-12-08T09:15:00.000Z', fin: '2026-12-08T10:15:00.000Z' };
const architectes = { code: 'a', debut: '2026-12-08T10:30:00.000Z', fin: '2026-12-08T11:30:00.000Z' };
const pleniere = { code: 'p', debut: '2026-12-08T16:00:00.000Z', fin: '2026-12-08T20:00:00.000Z' };
const concert = { code: 'c', debut: '2026-12-13T16:00:00.000Z', fin: null };
const sansHoraire = { code: 'x', debut: null, fin: null };
const liste = [concert, architectes, pleniere, batisseurs, sansHoraire, mystere];
const a = (iso: string) => new Date(iso);
const codes = (l: { code: string }[]) => l.map((s) => s.code);

describe('etatSeance', () => {
  it('distingue les fenêtres d’accueil, de séance et de retard', () => {
    expect(etatSeance(batisseurs, a('2026-12-08T06:59:00Z'))).toBe('plus_tard');
    expect(etatSeance(batisseurs, a('2026-12-08T07:00:00Z'))).toBe('bientot');
    expect(etatSeance(batisseurs, a('2026-12-08T08:30:00Z'))).toBe('en_cours');
    expect(etatSeance(batisseurs, a('2026-12-08T09:00:00Z'))).toBe('en_cours');
    expect(etatSeance(batisseurs, a('2026-12-08T09:30:00Z'))).toBe('vient_de_finir');
    expect(etatSeance(batisseurs, a('2026-12-08T09:31:00Z'))).toBe('passee');
    expect(etatSeance(sansHoraire, a('2026-12-08T09:00:00Z'))).toBe('sans_horaire');
  });

  it('donne 3 heures à une séance sans heure de fin', () => {
    expect(etatSeance(concert, a('2026-12-13T18:59:00Z'))).toBe('en_cours');
    expect(etatSeance(concert, a('2026-12-13T19:01:00Z'))).toBe('vient_de_finir');
  });
});

describe('seancesDuMoment', () => {
  it('propose la séance en cours', () => {
    expect(codes(seancesDuMoment(liste, a('2026-12-08T08:40:00Z')))).toEqual(['b']);
  });

  it('entre deux classes, propose la suivante plutôt que celle qui vient de finir', () => {
    expect(codes(seancesDuMoment(liste, a('2026-12-08T09:05:00Z')))).toEqual(['m']);
    expect(codes(seancesDuMoment(liste, a('2026-12-08T10:20:00Z')))).toEqual(['a']);
  });

  it('pendant une séance, la séance en cours l’emporte sur la suivante', () => {
    expect(codes(seancesDuMoment(liste, a('2026-12-08T08:50:00Z')))).toEqual(['b']);
  });

  it('garde les retardataires après la dernière séance', () => {
    expect(codes(seancesDuMoment(liste, a('2026-12-08T11:45:00Z')))).toEqual(['a']);
  });

  it('ne propose rien hors de toute fenêtre', () => {
    expect(seancesDuMoment(liste, a('2026-12-08T13:00:00Z'))).toEqual([]);
    expect(seancesDuMoment(liste, a('2026-12-01T10:00:00Z'))).toEqual([]);
  });

  it('rend toutes les séances en cours au même moment, la plus récente d’abord', () => {
    const autreSite = { code: 'o', debut: '2026-12-08T08:30:00.000Z', fin: '2026-12-08T09:30:00.000Z' };
    expect(codes(seancesDuMoment([...liste, autreSite], a('2026-12-08T08:45:00Z')))).toEqual(['o', 'b']);
  });
});

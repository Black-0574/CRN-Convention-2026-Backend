/**
 * Billet PDF d'un titulaire (format A6) : bandeau bleu nuit, nom du titulaire, produit, séances
 * ouvertes, QR code du jeton signé (aucune donnée personnelle dans le QR). Pass à plusieurs
 * séances (30 novembre 2026) : quand toutes ne tiennent pas en page 1, une page 2 donne le
 * programme complet, jour par jour, avec l'heure et le lieu de chaque séance. Polices standard PDF
 * (Helvetica / Times) : lisibles partout, sans fichier de police à embarquer.
 *
 * Liens de téléchargement signés (HMAC) avec date d'expiration ; vérifiés à temps constant.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, type PDFFont, rgb, StandardFonts } from 'pdf-lib';
import QRCode from 'qrcode';

import { CHEMIN_BANDEAU } from './urls';

const BLEU_NUIT = rgb(0x1a / 255, 0x2c / 255, 0x5b / 255);
const BLEU_PROFOND = rgb(0x16 / 255, 0x24 / 255, 0x4a / 255);
const OR = rgb(0xb8 / 255, 0x96 / 255, 0x3e / 255);
const NOIR = rgb(0x10 / 255, 0x10 / 255, 0x10 / 255);
const GRIS = rgb(0x6b / 255, 0x6b / 255, 0x6b / 255);

/**
 * Dossier des billets PDF. Chemin absolu obligatoire en production : Hostinger reconstruit
 * l'application dans un nouveau dossier à chaque déploiement, qui perdait les billets (26 novembre
 * 2026). Sans BILLETS_DIR, ils vont à côté du dossier des médias (MEDIA_DIR), déjà persistant.
 */
export const DOSSIER_BILLETS =
  process.env.BILLETS_DIR ||
  (process.env.MEDIA_DIR && path.isAbsolute(process.env.MEDIA_DIR) ? path.join(path.dirname(process.env.MEDIA_DIR), 'billets') : path.resolve(process.cwd(), '.billets'));

/** Bandeau d'en-tête du billet (BQ-10), lu dans public/ du back-office. */
let bandeauEnCache: Promise<Uint8Array | null> | undefined;
const lireBandeau = () =>
  (bandeauEnCache ??= readFile(path.join(process.cwd(), 'public', CHEMIN_BANDEAU)).catch(() => null));

/** Les polices standard PDF n'ont que le jeu WinAnsi : espaces fines/insécables → espace simple. */
const pdfTexte = (t: string) => t.replace(/[  ]/g, ' ').replace(/[^\x20-\x7E -ÿ–—‘’“”…Œœ€]/g, '');

export interface DonneesBillet {
  numeroBillet: string;
  jeton: string;
  titulaire: string;
  produit: string;
  /** `debut` (instant ISO) : classement par jour du programme complet (page 2). */
  seances: { nom: string; quand: string; lieu: string; debut?: string | null }[];
  tailleTeeShirt?: string;
  /** Pass réservé à une tranche d'âge : tranche et date de naissance déclarée (controle-age.ts). */
  controleAge?: string;
}

export async function genererBilletPdf(b: DonneesBillet): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Billet ${b.numeroBillet} — Convention CRN 2026`);
  doc.setAuthor('Ministères Christ Révélé aux Nations (CRN)');
  const page = doc.addPage([297.6, 419.5]); // A6 portrait, en points
  const { width, height } = page.getSize();
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansGras = await doc.embedFont(StandardFonts.HelveticaBold);
  const marge = 18;

  // En-tête (BQ-10) : bandeau officiel 3:1 sur toute la largeur, dates dessous ; bandeau texte si
  // le fichier manque. Il est plus haut que le bandeau texte : QR et liste des séances raccourcis.
  const bandeau = await lireBandeau();
  let y: number;
  if (bandeau) {
    const image = await doc.embedJpg(bandeau);
    const haut = width / 3;
    page.drawImage(image, { x: 0, y: height - haut, width, height: haut });
    page.drawRectangle({ x: 0, y: height - haut - 3, width, height: 3, color: OR });
    page.drawText(pdfTexte('6 – 13 décembre 2026 · Libreville'), { x: marge, y: height - haut - 15, size: 8, font: sans, color: GRIS });
    y = height - haut - 33;
  } else {
    page.drawRectangle({ x: 0, y: height - 58, width, height: 58, color: BLEU_PROFOND });
    page.drawRectangle({ x: 0, y: height - 61, width, height: 3, color: OR });
    page.drawText(pdfTexte('CONVENTION CRN 2026'), { x: marge, y: height - 30, size: 15, font: serif, color: rgb(1, 1, 1) });
    page.drawText(pdfTexte('6 – 13 décembre 2026 · Libreville'), { x: marge, y: height - 47, size: 8.5, font: sans, color: rgb(0.85, 0.77, 0.54) });
    y = height - 84;
  }
  // Une séance de moins quand la ligne du contrôle d'âge est imprimée : le kit reste au-dessus du pied.
  const seancesMax = (bandeau ? 4 : 7) - (b.controleAge ? 1 : 0);


  page.drawText(pdfTexte(b.produit), { x: marge, y, size: 12, font: sansGras, color: BLEU_NUIT, maxWidth: width - 2 * marge });
  y -= 18;
  page.drawText(pdfTexte(b.titulaire), { x: marge, y, size: 13, font: serif, color: NOIR });
  y -= 12;
  page.drawText(pdfTexte(`Billet n° ${b.numeroBillet}`), { x: marge, y, size: 8, font: sans, color: GRIS });
  if (b.controleAge) {
    y -= 11;
    page.drawText(pdfTexte(b.controleAge), { x: marge, y, size: 7.5, font: sansGras, color: BLEU_NUIT, maxWidth: width - 2 * marge });
  }

  const qr = await QRCode.toBuffer(b.jeton, { errorCorrectionLevel: 'M', margin: 1, width: 360, color: { dark: '#101010', light: '#FFFFFF' } });
  const image = await doc.embedPng(qr);
  const cote = bandeau ? 120 : 150;
  y -= cote + 10;
  page.drawImage(image, { x: (width - cote) / 2, y, width: cote, height: cote });
  // Code lisible sous le QR : saisie manuelle par l'agent si le QR est abîmé ou illisible.
  const largeurCode = sans.widthOfTextAtSize(b.jeton, 5.5);
  y -= 9;
  page.drawText(b.jeton, { x: (width - largeurCode) / 2, y, size: 5.5, font: sans, color: GRIS });

  y -= 14;
  page.drawText(pdfTexte('Séances incluses'), { x: marge, y, size: 8.5, font: sansGras, color: BLEU_NUIT });
  for (const s of b.seances.slice(0, seancesMax)) {
    y -= 11;
    page.drawText(pdfTexte(`• ${s.nom} — ${s.quand}${s.lieu ? `, ${s.lieu}` : ''}`), { x: marge, y, size: 7, font: sans, color: NOIR, maxWidth: width - 2 * marge });
  }
  if (b.seances.length > seancesMax) {
    y -= 11;
    page.drawText(pdfTexte(`… et ${b.seances.length - seancesMax} autres séances : programme complet en page 2`), { x: marge, y, size: 7, font: sansGras, color: GRIS });
  }
  if (b.tailleTeeShirt) {
    y -= 13;
    page.drawText(pdfTexte(`Kit à retirer — tee-shirt taille ${b.tailleTeeShirt}`), { x: marge, y, size: 7.5, font: sansGras, color: BLEU_NUIT });
  }

  page.drawRectangle({ x: 0, y: 0, width, height: 30, color: rgb(0xf7 / 255, 0xf5 / 255, 0xf0 / 255) });
  page.drawText(pdfTexte('Billet nominatif et non transférable. QR code scanné à chaque entrée ;'), { x: marge, y: 17, size: 6.5, font: sans, color: GRIS });
  page.drawText(pdfTexte('pièce d’identité au nom du titulaire exigée. Aucun accès verbal.'), { x: marge, y: 8, size: 6.5, font: sans, color: GRIS });

  if (b.seances.length > seancesMax) programmeComplet(doc, b, { serif, sans, sansGras });

  return doc.save();
}

const jourFr = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Libreville' });
const heureFr = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Libreville' });
/** « 09:15 » → « 9 h 15 » (typographie française). */
const heureTexte = (d: Date) => heureFr.format(d).replace(/^0?(\d+):(\d+)$/, '$1 h $2');

type Polices = { serif: PDFFont; sans: PDFFont; sansGras: PDFFont };

/**
 * Page 2 (et suivantes si besoin) : toutes les séances du billet, classées par jour et par heure.
 * Le jour figure en titre : la mention « (8 déc.) » des noms de séance est retirée.
 */
function programmeComplet(doc: PDFDocument, b: DonneesBillet, { serif, sans, sansGras }: Polices) {
  const marge = 18;
  const triees = [...b.seances].sort((x, y) => (x.debut ? Date.parse(x.debut) : Infinity) - (y.debut ? Date.parse(y.debut) : Infinity));
  const jours: { titre: string; seances: typeof triees }[] = [];
  for (const s of triees) {
    const brut = s.debut ? jourFr.format(new Date(s.debut)) : 'Date à annoncer';
    const titre = brut.charAt(0).toUpperCase() + brut.slice(1);
    const dernier = jours[jours.length - 1];
    if (dernier?.titre === titre) dernier.seances.push(s);
    else jours.push({ titre, seances: [s] });
  }

  let page = doc.addPage([297.6, 419.5]);
  let { width, height } = page.getSize();
  let y = 0;
  const entete = (suite: boolean) => {
    page.drawRectangle({ x: 0, y: height - 40, width, height: 40, color: BLEU_PROFOND });
    page.drawRectangle({ x: 0, y: height - 43, width, height: 3, color: OR });
    page.drawText(pdfTexte(suite ? 'Vos séances (suite)' : 'Vos séances'), { x: marge, y: height - 26, size: 13, font: serif, color: rgb(1, 1, 1) });
    page.drawText(pdfTexte(`${b.titulaire} · ${b.produit} · Billet n° ${b.numeroBillet}`), { x: marge, y: height - 56, size: 7.5, font: sans, color: GRIS, maxWidth: width - 2 * marge });
    y = height - 64;
  };
  const piedEtSuite = () => {
    page.drawRectangle({ x: 0, y: 0, width, height: 30, color: rgb(0xf7 / 255, 0xf5 / 255, 0xf0 / 255) });
    page.drawText(pdfTexte('Présentez le QR code de la page 1 à l’entrée de chaque séance.'), { x: marge, y: 17, size: 6.5, font: sans, color: GRIS });
    page.drawText(pdfTexte('Chaque séance n’est accessible qu’une fois avec ce billet.'), { x: marge, y: 8, size: 6.5, font: sans, color: GRIS });
  };
  const place = (h: number) => {
    if (y - h >= 38) return;
    piedEtSuite();
    page = doc.addPage([297.6, 419.5]);
    ({ width, height } = page.getSize());
    entete(true);
  };

  entete(false);
  const colonne = marge + 34;
  const largeur = width - colonne - marge;
  for (const jour of jours) {
    place(30);
    y -= 16;
    page.drawText(pdfTexte(jour.titre), { x: marge, y, size: 9, font: sansGras, color: BLEU_NUIT });
    page.drawRectangle({ x: marge, y: y - 4, width: width - 2 * marge, height: 0.6, color: OR });
    y -= 4;
    for (const s of jour.seances) {
      const nom = pdfTexte(s.nom.replace(/\s*\(\d{1,2}\s*déc\.?\)\s*$/, ''));
      const lieu = pdfTexte(s.lieu ? ` · ${s.lieu}` : '');
      const tient = sans.widthOfTextAtSize(nom + lieu, 7.5) <= largeur;
      place(tient ? 12 : 22);
      y -= 12;
      if (s.debut) page.drawText(pdfTexte(heureTexte(new Date(s.debut))), { x: marge, y, size: 7.5, font: sansGras, color: NOIR });
      page.drawText(nom, { x: colonne, y, size: 7.5, font: sans, color: NOIR });
      if (lieu && tient) page.drawText(lieu, { x: colonne + sans.widthOfTextAtSize(nom, 7.5), y, size: 7.5, font: sans, color: GRIS });
      else if (lieu) {
        y -= 10;
        page.drawText(pdfTexte(s.lieu), { x: colonne, y, size: 7, font: sans, color: GRIS });
      }
    }
  }
  piedEtSuite();
}

export async function enregistrerBillet(numeroBillet: string, pdf: Uint8Array): Promise<string> {
  await mkdir(DOSSIER_BILLETS, { recursive: true });
  const fichier = `${numeroBillet.replace(/[^\w-]/g, '_')}.pdf`;
  await writeFile(path.join(DOSSIER_BILLETS, fichier), pdf);
  return fichier;
}

export const lireBillet = (fichier: string) => readFile(path.join(DOSSIER_BILLETS, path.basename(fichier)));

// ——— Liens signés ———

const secretLiens = () => {
  const s = process.env.LIENS_SECRET ?? '';
  if (s.length < 32) throw new Error('LIENS_SECRET manquant ou trop court (32 caractères minimum).');
  return s;
};

const signature = (numero: string, exp: number) => createHmac('sha256', secretLiens()).update(`billet:${numero}:${exp}`).digest('base64url');

/** Lien de téléchargement d'un billet, valable jusqu'à la fin de la Convention. */
export function lienBillet(base: string, numero: string, expiration = new Date('2026-12-14T23:00:00Z')): string {
  const exp = Math.floor(expiration.getTime() / 1000);
  return `${base.replace(/\/$/, '')}/api/boutique/billets/${encodeURIComponent(numero)}?exp=${exp}&sig=${signature(numero, exp)}`;
}

export function lienValide(numero: string, exp: string | null, sig: string | null, maintenant = new Date()): boolean {
  const e = Number(exp);
  if (!Number.isInteger(e) || !sig || e * 1000 < maintenant.getTime()) return false;
  const attendue = Buffer.from(signature(numero, e));
  const recue = Buffer.from(sig);
  return attendue.length === recue.length && timingSafeEqual(attendue, recue);
}

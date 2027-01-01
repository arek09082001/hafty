"use client";

/**
 * Vom Foto auf dem Gerät in die App.
 * ---------------------------------------------------------------------------
 *
 * Ausgesucht wird das Foto schon auf der Startseite, gebraucht wird es in
 * Schritt 1. Dazwischen liegt ein Seitenwechsel, und der kann – ohne Empfang
 * oder nach einer neuen Fassung – ein echtes Neuladen sein. Deshalb wartet das
 * Foto nicht nur im Speicher der Seite, sondern auch in der Datenbank des
 * Browsers: wer ein Bild ausgesucht hat, soll es nicht zweimal tun müssen.
 */

import { browserdatenbank, LADEN_ARBEIT } from "@/lib/speicher/browserspeicher";
import type { Textschluessel } from "@/lib/sprache/texte";

export type Foto = { name: string; blob: Blob };

/** Darüber gibt ein Handy beim Öffnen auf. */
const MAX_BYTES = 60 * 1024 * 1024;

/**
 * Längste Kante in Bildpunkten. Ein Muster hat höchstens 500 Stiche in der
 * Breite – auch ein kleiner Ausschnitt hat damit mehr als genug. Handyfotos
 * mit 50 Megapixeln und mehr machten die App nur zäh und die Sicherung groß.
 */
const MAX_KANTE = 4000;

const SCHLUESSEL = "neuesFoto";

/** Was an der Datei nicht stimmt – oder `null`, wenn sie brauchbar ist. */
export function fotoFehler(datei: File): Textschluessel | null {
  // Manche Galerien liefern gar keine Art mit. Ob es wirklich ein Bild ist,
  // zeigt sich dann beim Öffnen.
  if (datei.type && !datei.type.startsWith("image/")) return "bild.fehlerKeinBild";
  if (datei.size > MAX_BYTES) return "bild.fehlerZuGross";
  return null;
}

/**
 * Sehr große Fotos verkleinern. Wirft, wenn sich das Bild nicht lesen lässt.
 */
export async function fotoVerkleinern(foto: Foto): Promise<Foto> {
  const bitmap = await createImageBitmap(foto.blob);
  try {
    const faktor = MAX_KANTE / Math.max(bitmap.width, bitmap.height);
    if (faktor >= 1) return foto;

    const leinwand = document.createElement("canvas");
    leinwand.width = Math.max(1, Math.round(bitmap.width * faktor));
    leinwand.height = Math.max(1, Math.round(bitmap.height * faktor));
    const stift = leinwand.getContext("2d");
    if (!stift) return foto;
    stift.imageSmoothingQuality = "high";
    stift.drawImage(bitmap, 0, 0, leinwand.width, leinwand.height);

    // Nur JPEG wird wieder JPEG: alles andere kann durchsichtige Stellen
    // haben, und die würden darin schwarz.
    const art = foto.blob.type === "image/jpeg" ? "image/jpeg" : "image/png";
    const blob = await new Promise<Blob | null>((fertig) => leinwand.toBlob(fertig, art, 0.92));
    return blob ? { name: foto.name, blob } : foto;
  } finally {
    bitmap.close();
  }
}

let wartend: Foto | null = null;

/** Das Foto für Schritt 1 bereitlegen. */
export async function fotoBereitlegen(foto: Foto): Promise<void> {
  wartend = foto;
  try {
    const db = await browserdatenbank();
    await db.put(LADEN_ARBEIT, foto, SCHLUESSEL);
  } catch {
    // Kein Platz oder privates Fenster: dann trägt es der Speicher der Seite.
  }
}

/** Das bereitgelegte Foto abholen. Es ist danach nicht mehr da. */
export async function fotoAbholen(): Promise<Foto | null> {
  const ausSpeicher = wartend;
  wartend = null;
  try {
    const db = await browserdatenbank();
    const abgelegt = (await db.get(LADEN_ARBEIT, SCHLUESSEL)) as Foto | undefined;
    await db.delete(LADEN_ARBEIT, SCHLUESSEL);
    return ausSpeicher ?? abgelegt ?? null;
  } catch {
    return ausSpeicher;
  }
}

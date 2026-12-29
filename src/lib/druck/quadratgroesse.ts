/**
 * Wie viele Quadrate im Ausdruck nebeneinander auf ein Blatt kommen.
 * ---------------------------------------------------------------------------
 *
 * Anzahl und Größe sind dieselbe Einstellung: das Blatt ist immer gleich
 * breit, also werden die Quadrate umso kleiner, je mehr nebeneinander stehen.
 * Gespeichert wird die Anzahl, denn danach wird gezählt; die Knöpfe für die
 * Größe stellen nur eine passende Anzahl ein.
 *
 * Die Wahl gilt für das Gerät und nicht für das einzelne Muster: sie hängt
 * an den Augen der Nutzerin, nicht am Bild.
 */

import type { Textschluessel } from "@/lib/sprache/texte";

/** Voreingestellt: 46 Quadrate, jedes rund 3,9 mm groß. */
export const QUADRATE_NORMAL = 46;
/** Bei weniger Quadraten würden sie größer als `MAX_KAESTCHEN` in pdf.ts. */
export const MIN_QUADRATE = 24;
/** Kleiner als die voreingestellten 3,9 mm sollen die Quadrate nicht werden. */
export const MAX_QUADRATE = QUADRATE_NORMAL;

export const QUADRATGROESSEN: Array<{ quadrate: number; titel: Textschluessel }> = [
  { quadrate: QUADRATE_NORMAL, titel: "druck.quadratNormal" },
  { quadrate: 36, titel: "druck.quadratGross" },
  { quadrate: 29, titel: "druck.quadratSehrGross" },
];

const MERKER = "druck-quadrate-breite";

/** Unter diesem Namen stand früher nur die Größe. Die Wahl bleibt gültig. */
const ALTER_MERKER = "druck-quadratgroesse";
const ALTE_WERTE: Record<string, number> = { gross: 36, sehrGross: 29 };

export function quadrateLaden(): number {
  try {
    const gemerkt = Number(localStorage.getItem(MERKER));
    if (Number.isInteger(gemerkt) && gemerkt >= MIN_QUADRATE && gemerkt <= MAX_QUADRATE) {
      return gemerkt;
    }
    return ALTE_WERTE[localStorage.getItem(ALTER_MERKER) ?? ""] ?? QUADRATE_NORMAL;
  } catch {
    // Auf dem Server gibt es keinen Speicher, im privaten Fenster ist er
    // manchmal gesperrt.
    return QUADRATE_NORMAL;
  }
}

export function quadrateMerken(quadrate: number): void {
  try {
    localStorage.setItem(MERKER, String(quadrate));
  } catch {
    // Dann gilt die Wahl nur, bis die Seite verlassen wird.
  }
}

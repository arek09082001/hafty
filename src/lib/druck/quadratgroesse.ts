/**
 * Wie groß die Quadrate im Ausdruck werden.
 * ---------------------------------------------------------------------------
 *
 * „normal" ist die Größe, die der Ausdruck schon immer hatte, und bleibt
 * voreingestellt. Die Wahl gilt für das Gerät und nicht für das einzelne
 * Muster: sie hängt an den Augen der Nutzerin, nicht am Bild.
 */

import type { Textschluessel } from "@/lib/sprache/texte";

export type Quadratgroesse = "normal" | "gross" | "sehrGross";

/** `punkte` ist die Kantenlänge im PDF (1 pt = 0,353 mm). */
export const QUADRATGROESSEN: Array<{
  wert: Quadratgroesse;
  punkte: number;
  titel: Textschluessel;
}> = [
  { wert: "normal", punkte: 11, titel: "druck.quadratNormal" },
  { wert: "gross", punkte: 14, titel: "druck.quadratGross" },
  { wert: "sehrGross", punkte: 17, titel: "druck.quadratSehrGross" },
];

const MERKER = "druck-quadratgroesse";

export function quadratgroesseLaden(): Quadratgroesse {
  try {
    const gemerkt = localStorage.getItem(MERKER);
    return QUADRATGROESSEN.find((g) => g.wert === gemerkt)?.wert ?? "normal";
  } catch {
    // Auf dem Server gibt es keinen Speicher, im privaten Fenster ist er
    // manchmal gesperrt.
    return "normal";
  }
}

export function quadratgroesseMerken(groesse: Quadratgroesse): void {
  try {
    localStorage.setItem(MERKER, groesse);
  } catch {
    // Dann gilt die Wahl nur, bis die Seite verlassen wird.
  }
}

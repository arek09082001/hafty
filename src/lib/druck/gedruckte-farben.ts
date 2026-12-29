/**
 * Welche Farben eines Musters schon auf einer ausgedruckten Garnliste stehen.
 * ---------------------------------------------------------------------------
 *
 * Wer nach einer Änderung nur eine Seite druckt, hat die Garnliste vom letzten
 * Mal noch liegen. Kommt mit einem neuen Motiv eine Farbe dazu, steht deren
 * Symbol dort aber nicht – und die Seite wäre nicht zu lesen. Deshalb merkt
 * sich das Gerät, was schon gedruckt ist, und legt die Liste sonst dazu.
 */

import type { PalettenEintrag } from "@/lib/muster/typen";

const merker = (musterId: string) => `druck-farben.${musterId}`;

/** Symbol **und** Garn: ändert sich eines, gilt der alte Zettel nicht mehr. */
function kennung(e: PalettenEintrag): string {
  return `${e.symbol} ${e.garn?.id ?? e.hex}`;
}

/** `null`, wenn von diesem Muster hier noch keine Liste gedruckt wurde. */
function gedruckte(musterId: string | null): Set<string> | null {
  if (!musterId) return null;
  try {
    const text = localStorage.getItem(merker(musterId));
    return text ? new Set(JSON.parse(text) as string[]) : null;
  } catch {
    return null;
  }
}

/** Die Farben, zu denen noch kein Eintrag auf Papier vorliegt. */
export function nochNichtGedruckt(
  musterId: string | null,
  palette: PalettenEintrag[],
): PalettenEintrag[] {
  const schon = gedruckte(musterId);
  return schon ? palette.filter((e) => !schon.has(kennung(e))) : palette;
}

/**
 * Merken, dass diese Farben gedruckt sind. Der ganze Ausdruck ersetzt die
 * alte Liste, die eines Fragments kommt nur dazu.
 */
export function gedrucktMerken(
  musterId: string | null,
  palette: PalettenEintrag[],
  ganzesMuster: boolean,
): void {
  if (!musterId) return;
  const farben = new Set(ganzesMuster ? [] : (gedruckte(musterId) ?? []));
  for (const eintrag of palette) farben.add(kennung(eintrag));
  try {
    localStorage.setItem(merker(musterId), JSON.stringify([...farben]));
  } catch {
    // Dann liegt die Liste beim nächsten Mal eben noch einmal dabei.
  }
}

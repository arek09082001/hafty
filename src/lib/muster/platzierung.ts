/**
 * Eingesetzte Motive bleiben als solche erkennbar.
 * ---------------------------------------------------------------------------
 *
 * Ein eingesetztes Stück war bisher nach dem „Wstaw tutaj" nur noch eine
 * Handvoll gefärbter Felder wie jede andere. Wer es einen Stich zu weit links
 * abgelegt hatte, musste rückgängig machen und von vorn anfangen – und wer es
 * eine Stunde später verrücken wollte, hatte gar keine Möglichkeit mehr.
 *
 * Deshalb merkt sich das Muster, **wo ein Stück eingesetzt wurde**: welche
 * Felder dazugehören, was dort vorher stand und was das Stück hingelegt hat.
 * Mit diesen drei Angaben lässt sich ein Motiv jederzeit wieder aufnehmen –
 * darunter kommt zum Vorschein, was vorher da war – und woanders ablegen.
 *
 * Zwei Regeln halten das Ganze ehrlich:
 *
 *  - **Nur die eigenen Felder.** Wer über ein Motiv malt oder ein zweites
 *    darüberlegt, hat dort das Sagen. Beim Aufnehmen wird deshalb nur
 *    zurückgegeben, was heute noch genau das ist, was das Stück hingelegt hat.
 *    So nimmt ein aufgenommenes Motiv die spätere Arbeit nicht mit.
 *  - **Der obenliegende gewinnt.** Ein Tipp trifft das zuletzt eingesetzte
 *    Stück, das an dieser Stelle noch seine eigenen Felder hat – so, wie man
 *    es von übereinanderliegenden Zetteln erwartet.
 */

import { LEER, type PalettenEintrag } from "./typen";
import { bearbeitungUmschreiben, type Ausschnitt } from "./raster";

export type Platzierung = {
  id: string;
  /** Die Felder des Musters, die das Stück belegt hat. */
  indizes: Int32Array;
  /** Was auf der Bearbeitungsebene vorher dort stand (-1 = unberührt). */
  alt: Int16Array;
  /** Was das Stück dort hingelegt hat. */
  neu: Int16Array;
  /** Das umschließende Rechteck – für die Umrandung auf dem Bildschirm. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /**
   * Wo die linke obere Ecke des **Stückes** lag – nicht die seiner Stiche.
   *
   * Das ist zweierlei, sobald ein Stück leere Ränder hat (schräg gestellt
   * immer) oder über den Rand des Musters hinausragt. Ohne diese Angabe
   * rutschte es beim Wiederaufnehmen vom Fleck. Ältere Stände kennen sie
   * nicht, dann gilt das umschließende Rechteck.
   */
  lageX?: number;
  lageY?: number;
  /** Kam das Stück aus der Motivliste (und nicht aus einer Kopie)? */
  ausMotiv: boolean;
  /** Der Name des Motivs, falls es einen hatte. */
  name: string | null;
  /**
   * Die Vorlage, aus der das Stück entstanden ist – unskaliert und ungedreht,
   * dazu Stufe und Winkel, mit denen es abgelegt wurde.
   *
   * Damit lässt sich ein unberührtes Motiv verlustfrei wieder aufnehmen: ein
   * zweimal vergrößertes und wieder verkleinertes Stück wäre sonst ein Klotz.
   * Wurde über das Motiv gemalt, gilt stattdessen das, was auf dem Muster
   * steht – siehe `platzierungAlsAusschnitt`.
   */
  quelle: Ausschnitt | null;
  stufe: number;
  winkel: number;
  angelegtAm: number;
};

/** Aus den Feldern eines Einsetzens eine Platzierung machen. */
export function platzierungAnlegen(
  indizes: number[],
  alt: number[],
  neu: number[],
  breite: number,
  angaben: {
    lageX: number;
    lageY: number;
    ausMotiv: boolean;
    name: string | null;
    quelle: Ausschnitt | null;
    stufe: number;
    winkel: number;
  },
): Platzierung {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (const feld of indizes) {
    const x = feld % breite;
    const y = (feld / breite) | 0;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }

  return {
    id: crypto.randomUUID(),
    indizes: Int32Array.from(indizes),
    alt: Int16Array.from(alt),
    neu: Int16Array.from(neu),
    x0: x0 === Infinity ? 0 : x0,
    y0: y0 === Infinity ? 0 : y0,
    x1,
    y1,
    lageX: angaben.lageX,
    lageY: angaben.lageY,
    ausMotiv: angaben.ausMotiv,
    name: angaben.name,
    quelle: angaben.quelle,
    stufe: angaben.stufe,
    winkel: angaben.winkel,
    angelegtAm: Date.now(),
  };
}

/**
 * Gehört dieses Feld heute noch zu dieser Platzierung?
 *
 * Maßgeblich ist die Bearbeitungsebene: steht dort noch genau der Wert, den
 * das Stück hingelegt hat, ist das Feld seines. Wurde darübergemalt oder ein
 * anderes Stück daraufgelegt, nicht mehr.
 */
function feldGehoert(p: Platzierung, bearbeitung: Int16Array, feld: number): boolean {
  for (let i = 0; i < p.indizes.length; i++) {
    if (p.indizes[i] !== feld) continue;
    return bearbeitung[feld] === p.neu[i];
  }
  return false;
}

/**
 * Wem gehört welches Feld einer Platzierung?
 *
 * Ein Feld ist `EIGEN`, wenn dort noch steht, was das Stück hingelegt hat,
 * und kein später eingesetztes dasselbe Feld beansprucht. Der Blick auf die
 * oberen Stücke ist nötig, weil zwei Kopien derselben Blume gleiche Farben
 * haben: am Wert allein ist nicht zu sehen, welche von beiden dort liegt.
 * `VERDECKT` heißt, ein anderes Motiv liegt darüber, `UEBERMALT`, die
 * Nutzerin hat dort selbst etwas geändert.
 */
const UEBERMALT = 0;
const EIGEN = 1;
const VERDECKT = 2;

function feldlage(p: Platzierung, liste: Platzierung[], bearbeitung: Int16Array): Uint8Array {
  const darueber = new Set<number>();
  for (const q of liste.slice(liste.findIndex((q) => q.id === p.id) + 1)) {
    for (let i = 0; i < q.indizes.length; i++) {
      if (bearbeitung[q.indizes[i]] === q.neu[i]) darueber.add(q.indizes[i]);
    }
  }
  return Uint8Array.from(p.indizes, (feld, i) =>
    darueber.has(feld) ? VERDECKT : bearbeitung[feld] === p.neu[i] ? EIGEN : UEBERMALT,
  );
}

/**
 * Hat die Nutzerin am Stück selbst nichts geändert? Ein anderes Motiv darf
 * darüberliegen: das Stück darunter ist deswegen nicht kaputt.
 */
export function unberuehrt(
  p: Platzierung,
  liste: Platzierung[],
  bearbeitung: Int16Array,
): boolean {
  return !feldlage(p, liste, bearbeitung).includes(UEBERMALT);
}

/** Liegt ein anderes Motiv sichtbar über diesem? */
export function istVerdeckt(
  p: Platzierung,
  liste: Platzierung[],
  bearbeitung: Int16Array,
): boolean {
  return feldlage(p, liste, bearbeitung).some(
    (lage, i) => lage === VERDECKT && bearbeitung[p.indizes[i]] !== p.neu[i],
  );
}

/**
 * Eine Platzierung aus dem Stapel nehmen.
 *
 * Jedes Stück merkt sich, was **unter** ihm lag. Verschwindet das untere von
 * zweien, muss das obere stattdessen kennen, was unter jenem lag – sonst
 * käme beim Wegnehmen des oberen ein Rest des längst verschobenen zum
 * Vorschein.
 */
export function ausStapelNehmen(liste: Platzierung[], p: Platzierung): Platzierung[] {
  const stelle = liste.findIndex((q) => q.id === p.id);
  if (stelle < 0) return liste;
  const offen = new Map<number, number>();
  p.indizes.forEach((feld, i) => offen.set(feld, i));

  return liste.flatMap((q, n) => {
    if (n === stelle) return [];
    if (n < stelle) return [q];
    let alt: Int16Array | null = null;
    for (let i = 0; i < q.indizes.length; i++) {
      const j = offen.get(q.indizes[i]);
      if (j === undefined) continue;
      // Nur das nächste Stück darüber liegt unmittelbar auf diesem.
      offen.delete(q.indizes[i]);
      if (q.alt[i] !== p.neu[j]) continue;
      alt ??= Int16Array.from(q.alt);
      alt[i] = p.alt[j];
    }
    return [alt ? { ...q, alt } : q];
  });
}

/**
 * Ein Motiv in den Vordergrund holen.
 *
 * Zurück kommt es nur dort, wo ein anderes **Motiv** es verdeckt. Was die
 * Nutzerin von Hand darübergemalt hat, bleibt stehen.
 */
export function nachVorn(
  p: Platzierung,
  liste: Platzierung[],
  bearbeitung: Int16Array,
): { indizes: number[]; werte: number[]; liste: Platzierung[] } {
  const lage = feldlage(p, liste, bearbeitung);
  const alt = Int16Array.from(p.alt);
  const indizes: number[] = [];
  const werte: number[] = [];
  lage.forEach((l, i) => {
    if (l !== VERDECKT) return;
    alt[i] = bearbeitung[p.indizes[i]];
    indizes.push(p.indizes[i]);
    werte.push(p.neu[i]);
  });
  return { indizes, werte, liste: [...ausStapelNehmen(liste, p), { ...p, alt }] };
}

/**
 * Welche Platzierung liegt an dieser Stelle?
 *
 * Von hinten nach vorn gesucht: die zuletzt eingesetzte liegt obenauf.
 */
export function platzierungBeiFeld(
  liste: Platzierung[],
  feld: number,
  bearbeitung: Int16Array,
): Platzierung | null {
  for (let i = liste.length - 1; i >= 0; i--) {
    if (feldGehoert(liste[i], bearbeitung, feld)) return liste[i];
  }
  return null;
}

/**
 * Ein eingesetztes Stück wieder herauslösen – als Ausschnitt, der sich wie
 * ein frisch gewähltes Motiv weiterschieben lässt.
 *
 * Gelesen wird aus dem **heutigen** Muster: hat die Nutzerin einen Stich des
 * Motivs umgefärbt, nimmt sie ihn in dieser Farbe mit. Nur Felder, die noch
 * dem Stück gehören, kommen hinein; der Rest bleibt durchsichtig.
 */
export function platzierungAlsAusschnitt(
  p: Platzierung,
  liste: Platzierung[],
  raster: Uint16Array,
  bearbeitung: Int16Array,
  breite: number,
  palette: PalettenEintrag[],
): Ausschnitt | null {
  const w = p.x1 - p.x0 + 1;
  const h = p.y1 - p.y0 + 1;
  if (w <= 0 || h <= 0) return null;

  const daten = new Uint16Array(w * h).fill(LEER);
  const maske = new Uint8Array(w * h);
  let felder = 0;
  const lage = feldlage(p, liste, bearbeitung);

  for (let i = 0; i < p.indizes.length; i++) {
    const feld = p.indizes[i];
    if (lage[i] !== EIGEN) continue;
    const x = (feld % breite) - p.x0;
    const y = ((feld / breite) | 0) - p.y0;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const stelle = y * w + x;
    daten[stelle] = raster[feld];
    maske[stelle] = 1;
    felder++;
  }

  if (felder === 0) return null;
  return { w, h, daten, maske, palette };
}

/**
 * Das Stück wieder abheben: seine eigenen Felder bekommen zurück, was vorher
 * dort stand. Zurück kommen die Felder für einen Rückgängig-Schritt.
 */
export function platzierungAufheben(
  p: Platzierung,
  liste: Platzierung[],
  bearbeitung: Int16Array,
): { indizes: number[]; werte: number[] } {
  const lage = feldlage(p, liste, bearbeitung);
  const indizes: number[] = [];
  const werte: number[] = [];
  for (let i = 0; i < p.indizes.length; i++) {
    const feld = p.indizes[i];
    if (lage[i] !== EIGEN) continue;
    indizes.push(feld);
    werte.push(p.alt[i]);
  }
  return { indizes, werte };
}

/**
 * Eine Maske über das ganze Muster: 1 für die Felder, die dieser Platzierung
 * noch gehören. Damit zeichnet die Arbeitsfläche die Umrandung.
 */
export function platzierungMaske(
  p: Platzierung,
  liste: Platzierung[],
  bearbeitung: Int16Array,
  felder: number,
): Uint8Array {
  const lage = feldlage(p, liste, bearbeitung);
  const maske = new Uint8Array(felder);
  for (let i = 0; i < p.indizes.length; i++) {
    if (lage[i] === EIGEN) maske[p.indizes[i]] = 1;
  }
  return maske;
}

/**
 * Die eingesetzten Motive auf eine neue Palette umschreiben.
 *
 * Nach dem Detailregler oder einem neuen Durchlauf haben die Farben andere
 * Nummern. Die Handbearbeitungen werden dabei umgeschrieben – und mit genau
 * derselben Umschreibung bleiben auch die Motive darin erkennbar. Vorher
 * wurden sie an dieser Stelle vergessen: das Motiv war noch zu sehen, ließ
 * sich aber nicht mehr anfassen.
 */
export function platzierungenUmschreiben(
  liste: Platzierung[],
  altePalette: PalettenEintrag[],
  neuePalette: PalettenEintrag[],
): Platzierung[] {
  const um = (werte: Int16Array) => bearbeitungUmschreiben(werte, altePalette, neuePalette);
  return liste.map((p) => ({
    ...p,
    alt: um(p.alt),
    neu: um(p.neu),
    quelle: p.quelle
      ? {
          ...p.quelle,
          daten: Uint16Array.from(um(Int16Array.from(p.quelle.daten)), (wert) =>
            wert < 0 ? LEER : wert,
          ),
          palette: neuePalette,
        }
      : null,
  }));
}

/**
 * Die eingesetzten Motive als Datei – für die Sicherung im Internet.
 *
 * JSON kennt keine getippten Felder; sie werden zu gewöhnlichen Listen und
 * beim Lesen wieder zurück.
 */
export function platzierungenAlsText(liste: Platzierung[]): string {
  return JSON.stringify(liste, (_, wert) =>
    ArrayBuffer.isView(wert) ? Array.from(wert as unknown as ArrayLike<number>) : wert,
  );
}

export function platzierungenAusText(text: string): Platzierung[] {
  const liste = JSON.parse(text) as Platzierung[];
  return liste.map((p) => ({
    ...p,
    indizes: Int32Array.from(p.indizes),
    alt: Int16Array.from(p.alt),
    neu: Int16Array.from(p.neu),
    quelle: p.quelle
      ? {
          ...p.quelle,
          daten: Uint16Array.from(p.quelle.daten),
          maske: Uint8Array.from(p.quelle.maske),
        }
      : null,
  }));
}

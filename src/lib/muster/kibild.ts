"use client";

/**
 * Das ganze Muster von einer KI überarbeiten lassen.
 * ---------------------------------------------------------------------------
 *
 * Hinaus geht das Muster als Bild, zurück kommt ein Bild. Nur: eine KI, die
 * ein Bild ändert, malt es **ganz neu**. Es ist danach ein wenig verschoben,
 * ein wenig größer, ein wenig gelber, und kein Kästchen sitzt mehr genau. Nähme
 * man es einfach als neues Muster, wäre jeder Stich ein anderer – auch dort,
 * wo niemand etwas ändern wollte.
 *
 * Deshalb wird verglichen und nicht ersetzt:
 *
 *  1. **Ausrichten.** Gesucht wird die Lage, in der das neue Bild am besten
 *     auf dem alten liegt (`ausrichten`).
 *  2. **Farbstich abziehen.** Was überall gleich anders ist, hat die KI nicht
 *     gemeint.
 *  3. **Änderungen finden.** Nur zusammenhängende Stellen, die wirklich anders
 *     sind, werden übernommen; alle übrigen Stiche bleiben, wie sie waren.
 */

import { garnAbstand } from "@/lib/farbe/ciede2000";
import { hexNachLab, hexNachRgb, rgbNachLab, type Lab } from "@/lib/farbe/lab";
import { farbeAnhaengen, type NeueFarbe } from "./palette";
import { LEER, STOFFFARBE, type Garn, type PalettenEintrag } from "./typen";

/** Das Muster, wie es hinausging. */
export type Vorlage = {
  breite: number;
  hoehe: number;
  raster: Uint16Array;
  palette: PalettenEintrag[];
};

/**
 * Seitenverhältnisse, die Bild-KIs ausgeben. Ein Bild in einer anderen Form
 * schneiden oder ziehen sie sich zurecht; mit weißem Rand passt es gleich.
 */
const FORMEN = [1, 2 / 3, 3 / 2] as const;

/** Längste Kante des Bildes, das hinausgeht. */
const KANTE = 1536;

/** Der weiße Rahmen um das Muster, in Stichen. */
export function rahmen(breite: number, hoehe: number) {
  let bester = { w: Infinity, h: Infinity };
  for (const form of FORMEN) {
    const w = Math.max(breite, Math.ceil(hoehe * form));
    const h = Math.max(hoehe, Math.ceil(breite / form));
    if (w * h < bester.w * bester.h) bester = { w, h };
  }
  return {
    ...bester,
    x: Math.floor((bester.w - breite) / 2),
    y: Math.floor((bester.h - hoehe) / 2),
  };
}

function farbenNachNummer(palette: PalettenEintrag[]): Map<number, [number, number, number]> {
  const farben = new Map(palette.map((e) => [e.index, hexNachRgb(e.hex)]));
  farben.set(LEER, hexNachRgb(STOFFFARBE));
  return farben;
}

/** Das Muster als PNG, ohne Gitter und mit weißem Rand. */
export async function musterAlsBild(v: Vorlage): Promise<Blob | null> {
  const r = rahmen(v.breite, v.hoehe);
  const klein = document.createElement("canvas");
  klein.width = v.breite;
  klein.height = v.hoehe;
  const kleinstift = klein.getContext("2d");
  const punkte = Math.max(2, Math.floor(KANTE / Math.max(r.w, r.h)));
  const gross = document.createElement("canvas");
  gross.width = r.w * punkte;
  gross.height = r.h * punkte;
  const stift = gross.getContext("2d");
  if (!kleinstift || !stift) return null;

  const farben = farbenNachNummer(v.palette);
  const stoff = hexNachRgb(STOFFFARBE);
  const daten = kleinstift.createImageData(v.breite, v.hoehe);
  v.raster.forEach((f, i) => daten.data.set([...(farben.get(f) ?? stoff), 255], i * 4));
  kleinstift.putImageData(daten, 0, 0);

  stift.fillStyle = "#ffffff";
  stift.fillRect(0, 0, gross.width, gross.height);
  stift.imageSmoothingEnabled = false;
  stift.drawImage(klein, r.x * punkte, r.y * punkte, v.breite * punkte, v.hoehe * punkte);
  return new Promise((fertig) => gross.toBlob(fertig, "image/png"));
}

// ---------------------------------------------------------------------------
// Das zurückgekommene Bild
// ---------------------------------------------------------------------------

/**
 * Summentabelle: damit kostet der Mittelwert über ein beliebiges Rechteck
 * vier Zugriffe je Kanal. Das Ausrichten fragt Millionen davon ab.
 */
class Mittelwerte {
  private readonly s: Uint32Array;
  constructor(
    daten: Uint8ClampedArray,
    readonly w: number,
    readonly h: number,
  ) {
    const zeile = (w + 1) * 3;
    this.s = new Uint32Array(zeile * (h + 1));
    for (let y = 0; y < h; y++) {
      const summe = [0, 0, 0];
      for (let x = 0; x < w; x++) {
        for (let k = 0; k < 3; k++) {
          summe[k] += daten[(y * w + x) * 4 + k];
          const ziel = (y + 1) * zeile + (x + 1) * 3 + k;
          this.s[ziel] = this.s[ziel - zeile] + summe[k];
        }
      }
    }
  }
  /** Mittelwert nach `aus`; `false`, wenn das Rechteck neben dem Bild liegt. */
  lesen(x0: number, y0: number, x1: number, y1: number, aus: Float64Array): boolean {
    const ax = Math.max(0, Math.round(x0));
    const ay = Math.max(0, Math.round(y0));
    const bx = Math.min(this.w, Math.max(ax + 1, Math.round(x1)));
    const by = Math.min(this.h, Math.max(ay + 1, Math.round(y1)));
    if (bx <= ax || by <= ay) return false;
    const zeile = (this.w + 1) * 3;
    const flaeche = (bx - ax) * (by - ay);
    for (let k = 0; k < 3; k++) {
      aus[k] =
        (this.s[by * zeile + bx * 3 + k] -
          this.s[ay * zeile + bx * 3 + k] -
          this.s[by * zeile + ax * 3 + k] +
          this.s[ay * zeile + ax * 3 + k]) /
        flaeche;
    }
    return true;
  }
}

/** Wo das Muster im neuen Bild liegt: Ecke und Bildpunkte je Stich. */
type Lage = { x: number; y: number; kx: number; ky: number };

/** Ab hier zählt ein Unterschied nicht weiter: eine neue Blume ist kein Versatz. */
const DECKEL = 90;
/** Schlechter als so passt kein Bild, das aus diesem Muster entstanden ist. */
const FREMD = 52;

function ausrichten(v: Vorlage, bild: Mittelwerte): Lage | null {
  const { breite, hoehe } = v;
  const r = rahmen(breite, hoehe);
  const farben = farbenNachNummer(v.palette);

  // Verglichen werden Blöcke, nicht einzelne Stiche: höchstens 48 je Kante.
  const block = Math.max(1, Math.ceil(Math.max(breite, hoehe) / 48));
  const proben: Array<[number, number, number, number, number]> = [];
  for (let y = 0; y + block <= hoehe; y += block) {
    for (let x = 0; x + block <= breite; x += block) {
      let cr = 0;
      let cg = 0;
      let cb = 0;
      for (let v1 = 0; v1 < block; v1++) {
        for (let u = 0; u < block; u++) {
          const f = farben.get(v.raster[(y + v1) * breite + x + u]) ?? farben.get(LEER)!;
          cr += f[0];
          cg += f[1];
          cb += f[2];
        }
      }
      const n = block * block;
      proben.push([x, y, cr / n, cg / n, cb / n]);
    }
  }

  const mittel = new Float64Array(3);
  const guete = (l: Lage): number => {
    let summe = 0;
    for (const [x, y, cr, cg, cb] of proben) {
      const da = bild.lesen(
        l.x + x * l.kx,
        l.y + y * l.ky,
        l.x + (x + block) * l.kx,
        l.y + (y + block) * l.ky,
        mittel,
      );
      summe += da
        ? Math.min(
            DECKEL,
            Math.abs(mittel[0] - cr) + Math.abs(mittel[1] - cg) + Math.abs(mittel[2] - cb),
          )
        : DECKEL;
    }
    return summe / proben.length;
  };

  // Womit angefangen wird: das Bild mit Rahmen, gestreckt, beschnitten oder
  // mit Rand – und der Fall, dass die KI den weißen Rahmen weggelassen hat.
  const anfaenge: Lage[] = [];
  const ganz = (w: number, h: number, x: number, y: number) => {
    const fx = bild.w / w;
    const fy = bild.h / h;
    const faktoren = Math.abs(fx / fy - 1) < 0.02 ? [[fx, fy]] : [[fx, fy], [fx, fx], [fy, fy]];
    for (const [kx, ky] of faktoren) {
      anfaenge.push({
        x: (bild.w - w * kx) / 2 + x * kx,
        y: (bild.h - h * ky) / 2 + y * ky,
        kx,
        ky,
      });
    }
  };
  ganz(r.w, r.h, r.x, r.y);
  if (r.x > 0 || r.y > 0) ganz(breite, hoehe, 0, 0);

  let beste = anfaenge[0];
  let wert = Infinity;
  const versuchen = (l: Lage) => {
    const g = guete(l);
    // Ein Hauch Vorsprung für das Gefundene: auf einer einfarbigen Fläche
    // ist jede Lage gleich gut, und dann soll es bei der ersten bleiben.
    if (g < wert - 0.02) {
      wert = g;
      beste = l;
      return true;
    }
    return false;
  };
  /** Um die Mitte größer oder kleiner, danach verschoben (in Stichen). */
  const geaendert = (l: Lage, sx: number, sy: number, dx: number, dy: number): Lage => ({
    kx: l.kx * sx,
    ky: l.ky * sy,
    x: l.x + (l.kx * breite * (1 - sx)) / 2 + dx * l.kx,
    y: l.y + (l.ky * hoehe * (1 - sy)) / 2 + dy * l.ky,
  });

  for (const a of anfaenge) versuchen(a);
  const grob = Math.max(breite, hoehe) * 0.015;
  for (const a of anfaenge) {
    for (const s of [1, 0.97, 1.03, 0.94, 1.06]) {
      for (let j = -3; j <= 3; j++) {
        for (let i = -3; i <= 3; i++) versuchen(geaendert(a, s, s, i * grob, j * grob));
      }
    }
  }
  // Von dort aus in immer kleineren Schritten bergab.
  for (let schritt = grob; schritt > 0.08; schritt /= 2) {
    const s = (2 * schritt) / Math.max(breite, hoehe);
    for (let runde = 0; runde < 12; runde++) {
      const von = beste;
      let besser = false;
      for (const [sx, sy, dx, dy] of [
        [1, 1, schritt, 0], [1, 1, -schritt, 0], [1, 1, 0, schritt], [1, 1, 0, -schritt],
        [1 + s, 1, 0, 0], [1 - s, 1, 0, 0], [1, 1 + s, 0, 0], [1, 1 - s, 0, 0],
        [1 + s, 1 + s, 0, 0], [1 - s, 1 - s, 0, 0],
      ]) {
        besser = versuchen(geaendert(von, sx, sy, dx, dy)) || besser;
      }
      if (!besser) break;
    }
  }
  return wert > FREMD ? null : beste;
}

/** Das neue Bild, auf das Muster gelegt und mit ihm verglichen. */
export type Vergleichsbild = {
  /** Die neue Farbe je Feld, ohne Farbstich (L, a, b hintereinander). */
  farben: Float32Array;
  /** Wie anders das Feld ist – schon tolerant gegen kleine Verschiebungen. */
  unterschied: Float32Array;
  /** Dasselbe über die Nachbarschaft gemittelt. */
  umfeld: Float32Array;
};

function median(werte: Float32Array): number {
  return werte.slice().sort()[werte.length >> 1] ?? 0;
}

/** Jedes Feld durch das Mittel seiner 3 × 3 Nachbarn ersetzen. */
function weich(quelle: Float32Array, breite: number, hoehe: number): Float32Array {
  const aus = new Float32Array(quelle.length);
  for (let y = 0; y < hoehe; y++) {
    for (let x = 0; x < breite; x++) {
      for (let k = 0; k < 3; k++) {
        let summe = 0;
        let n = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(hoehe - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(breite - 1, x + 1); xx++) {
            summe += quelle[(yy * breite + xx) * 3 + k];
            n++;
          }
        }
        aus[(y * breite + x) * 3 + k] = summe / n;
      }
    }
  }
  return aus;
}

function abstand(a: Float32Array, i: number, b: Float32Array, j: number): number {
  return Math.hypot(
    a[i * 3] - b[j * 3],
    a[i * 3 + 1] - b[j * 3 + 1],
    a[i * 3 + 2] - b[j * 3 + 2],
  );
}

/** `null`, wenn das Bild nicht zu diesem Muster gehört. */
export function bildVergleichen(
  v: Vorlage,
  punkte: Uint8ClampedArray,
  w: number,
  h: number,
): Vergleichsbild | null {
  const bild = new Mittelwerte(punkte, w, h);
  const lage = ausrichten(v, bild);
  if (!lage) return null;

  const { breite, hoehe, raster } = v;
  const felder = breite * hoehe;
  const altLab = new Map<number, Lab>(v.palette.map((e) => [e.index, hexNachLab(e.hex)]));
  const stoff = hexNachLab(STOFFFARBE);
  const alt = new Float32Array(felder * 3);
  const neu = new Float32Array(felder * 3);
  const mittel = new Float64Array(3);
  for (let i = 0; i < felder; i++) {
    const a = altLab.get(raster[i]) ?? stoff;
    alt.set([a.L, a.a, a.b], i * 3);
    const x = i % breite;
    const y = (i / breite) | 0;
    // Nur die Mitte des Kästchens: am Rand mischt sich der Nachbar hinein.
    const da = bild.lesen(
      lage.x + (x + 0.2) * lage.kx,
      lage.y + (y + 0.2) * lage.ky,
      lage.x + (x + 0.8) * lage.kx,
      lage.y + (y + 0.8) * lage.ky,
      mittel,
    );
    // Was die KI abgeschnitten hat, bleibt, wie es war.
    const n = da ? rgbNachLab(mittel[0], mittel[1], mittel[2]) : a;
    neu.set([n.L, n.a, n.b], i * 3);
  }

  // Der Farbstich: was die Hälfte aller Felder gemeinsam verschiebt.
  for (let k = 0; k < 3; k++) {
    const stich = median(Float32Array.from({ length: felder }, (_, i) => neu[i * 3 + k] - alt[i * 3 + k]));
    const begrenzt = Math.max(-12, Math.min(12, stich));
    for (let i = 0; i < felder; i++) neu[i * 3 + k] -= begrenzt;
  }

  const altWeich = weich(alt, breite, hoehe);
  const neuWeich = weich(neu, breite, hoehe);
  const unterschied = new Float32Array(felder);
  const umfeld = new Float32Array(felder);
  for (let i = 0; i < felder; i++) {
    const x = i % breite;
    const y = (i / breite) | 0;
    // Ein Kästchen daneben gilt noch als gleich – in beide Richtungen
    // gefragt, sonst bliebe eine weggenommene dünne Linie unbemerkt.
    let hin = abstand(neu, i, altWeich, i);
    let her = abstand(alt, i, neuWeich, i);
    for (let yy = Math.max(0, y - 1); yy <= Math.min(hoehe - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(breite - 1, x + 1); xx++) {
        const j = yy * breite + xx;
        hin = Math.min(hin, abstand(neu, i, alt, j));
        her = Math.min(her, abstand(alt, i, neu, j));
      }
    }
    unterschied[i] = Math.max(hin, her);
    umfeld[i] = abstand(altWeich, i, neuWeich, i);
  }
  return { farben: neu, unterschied, umfeld };
}

/**
 * Eine Bilddatei öffnen und mit dem Muster vergleichen. Wirft, wenn sie sich
 * nicht lesen lässt; `null`, wenn sie nicht zum Muster gehört.
 */
export async function bildEinlesen(v: Vorlage, blob: Blob): Promise<Vergleichsbild | null> {
  const bitmap = await createImageBitmap(blob);
  try {
    // Vier Bildpunkte je Stich genügen; mehr kostet nur Speicher.
    const ziel = Math.min(1600, Math.max(600, Math.max(v.breite, v.hoehe) * 5));
    const faktor = Math.min(1, ziel / Math.max(bitmap.width, bitmap.height));
    const leinwand = document.createElement("canvas");
    leinwand.width = Math.max(1, Math.round(bitmap.width * faktor));
    leinwand.height = Math.max(1, Math.round(bitmap.height * faktor));
    const stift = leinwand.getContext("2d", { willReadFrequently: true });
    if (!stift) return null;
    stift.fillStyle = "#ffffff";
    stift.fillRect(0, 0, leinwand.width, leinwand.height);
    stift.imageSmoothingQuality = "high";
    stift.drawImage(bitmap, 0, 0, leinwand.width, leinwand.height);
    const { data } = stift.getImageData(0, 0, leinwand.width, leinwand.height);
    return bildVergleichen(v, data, leinwand.width, leinwand.height);
  } finally {
    bitmap.close();
  }
}

// ---------------------------------------------------------------------------
// Was übernommen wird
// ---------------------------------------------------------------------------

/**
 * Wie anders ein Feld sein muss, damit es als geändert gilt. Von streng nach
 * großzügig; auf der letzten Stufe wird das ganze Bild genommen.
 */
export const KI_STUFEN = [32, 23, 16, 10, 0] as const;
export const KI_STUFE_NORMAL = 2;

/** Kleinere Flecken sind Rauschen und keine Absicht. */
const MIN_FLECK = 8;
/** So viele verschiedene Farben bekommt eine Änderung höchstens. */
const MAX_NEUE = 12;

/** Welche Felder haben sich geändert? */
function geaenderteFelder(
  v: Vorlage,
  bild: Vergleichsbild,
  stufe: number,
  bereich: Uint8Array | null,
): Uint8Array {
  const { breite, hoehe } = v;
  const grenze = KI_STUFEN[stufe];
  const felder = breite * hoehe;
  if (grenze === 0) return bereich ? Uint8Array.from(bereich) : new Uint8Array(felder).fill(1);

  const roh = new Uint8Array(felder);
  for (let i = 0; i < felder; i++) {
    if (bild.unterschied[i] > grenze && bild.umfeld[i] > grenze * 0.6) roh[i] = 1;
  }

  // Einzelne Ausreißer weg, kleine Lücken zu.
  let maske = roh;
  for (let runde = 0; runde < 2; runde++) {
    const naechste = new Uint8Array(felder);
    for (let i = 0; i < felder; i++) {
      const x = i % breite;
      const y = (i / breite) | 0;
      let n = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(hoehe - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(breite - 1, x + 1); xx++) {
          if (yy !== y || xx !== x) n += maske[yy * breite + xx];
        }
      }
      naechste[i] = maske[i] ? (n >= 2 ? 1 : 0) : n >= 5 ? 1 : 0;
    }
    maske = naechste;
  }

  // Nur ganze Flecken: groß genug, irgendwo deutlich anders und – wenn ein
  // Bereich ausgesucht war – dort zu Hause. Ein Blatt, das über den Rand des
  // Bereichs hinausragt, kommt so im Ganzen mit.
  const ergebnis = new Uint8Array(felder);
  const gesehen = new Uint8Array(felder);
  for (let start = 0; start < felder; start++) {
    if (!maske[start] || gesehen[start]) continue;
    const fleck = [start];
    gesehen[start] = 1;
    let deutlich = false;
    let imBereich = bereich === null;
    for (let n = 0; n < fleck.length; n++) {
      const i = fleck[n];
      if (bild.umfeld[i] > grenze * 1.2) deutlich = true;
      if (bereich?.[i]) imBereich = true;
      const x = i % breite;
      const y = (i / breite) | 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(hoehe - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(breite - 1, x + 1); xx++) {
          const j = yy * breite + xx;
          if (!maske[j] || gesehen[j]) continue;
          gesehen[j] = 1;
          fleck.push(j);
        }
      }
    }
    if (deutlich && imBereich && fleck.length >= MIN_FLECK) for (const i of fleck) ergebnis[i] = 1;
  }
  return ergebnis;
}

export type Aenderung = {
  /** Die Felder, die sich ändern, und ihre neuen Farbnummern. */
  indizes: number[];
  werte: number[];
  /** Die Palette mit den dazugekommenen Garnen. */
  palette: PalettenEintrag[];
  /** Das ganze Muster danach – für die Vorschau. */
  raster: Uint16Array;
};

type Kandidat = Lab & { index: number | null; farbe: NeueFarbe | null };

/** Ein Garn, das schon im Muster ist, darf um so viel schlechter passen. */
const VORSPRUNG = 4;

/** Aus dem Vergleich die neuen Stiche machen. */
export function aenderungBerechnen(
  v: Vorlage,
  bild: Vergleichsbild,
  garne: Garn[],
  stufe: number,
  bereich: Uint8Array | null,
): Aenderung {
  const { breite, hoehe, raster } = v;
  const maske = geaenderteFelder(v, bild, stufe, bereich);

  const kandidaten: Kandidat[] = v.palette
    .filter((e) => e.stiche > 0)
    .map((e) => ({ ...hexNachLab(e.hex), index: e.index, farbe: e }));
  const hoechstens = Math.max(MAX_NEUE, KI_STUFEN[stufe] === 0 ? kandidaten.length : 0);
  // „Leer" kann nur herauskommen, wo es auf dem Muster blanken Stoff gibt.
  if (raster.includes(LEER)) {
    kandidaten.push({ ...hexNachLab(STOFFFARBE), index: LEER, farbe: null });
  }
  const bekannt = kandidaten.length;
  for (const g of garne) {
    kandidaten.push({
      L: g.L,
      a: g.a,
      b: g.b,
      index: null,
      farbe: { hex: g.hex, L: g.L, a: g.a, b: g.b, garn: g },
    });
  }

  const suchen = (lab: Lab, auswahl: number[] | null): number => {
    let bester = -1;
    let wert = Infinity;
    const pruefen = (k: number) => {
      const d = garnAbstand(lab, kandidaten[k]) + (k < bekannt ? 0 : VORSPRUNG);
      if (d < wert) {
        wert = d;
        bester = k;
      }
    };
    if (auswahl) auswahl.forEach(pruefen);
    else for (let k = 0; k < kandidaten.length; k++) pruefen(k);
    return bester;
  };
  /** Ähnliche Töne nur einmal suchen: gerastert auf zwei Einheiten. */
  const zuordnen = (auswahl: number[] | null) => {
    const merk = new Map<string, number>();
    return (i: number): number => {
      const L = Math.round(bild.farben[i * 3] / 2) * 2;
      const a = Math.round(bild.farben[i * 3 + 1] / 2) * 2;
      const b = Math.round(bild.farben[i * 3 + 2] / 2) * 2;
      const schluessel = `${L},${a},${b}`;
      let k = merk.get(schluessel);
      if (k === undefined) {
        k = suchen({ L, a, b }, auswahl);
        merk.set(schluessel, k);
      }
      return k;
    };
  };

  const stellen: number[] = [];
  maske.forEach((m, i) => m && stellen.push(i));
  const wahl = new Int32Array(raster.length).fill(-1);

  // Erst frei zuordnen, dann auf die häufigsten beschränken: ein gemalter
  // Schatten soll nicht vierzig Garne kosten.
  const frei = zuordnen(null);
  const anzahl = new Map<number, number>();
  for (const i of stellen) {
    wahl[i] = frei(i);
    anzahl.set(wahl[i], (anzahl.get(wahl[i]) ?? 0) + 1);
  }
  const sortiert = [...anzahl].sort((p, q) => q[1] - p[1]);
  const genug = sortiert
    .filter(([k, n]) => k < bekannt || n >= Math.max(3, stellen.length * 0.01))
    .slice(0, hoechstens)
    .map(([k]) => k);
  const behalten = genug.length > 0 ? genug : sortiert.slice(0, 1).map(([k]) => k);
  const erlaubt = new Set(behalten);
  const knapp = zuordnen(behalten);
  for (const i of stellen) if (!erlaubt.has(wahl[i])) wahl[i] = knapp(i);

  // Einzelstiche in der Änderung nehmen die Farbe an, die ringsum überwiegt.
  for (const i of [...stellen]) {
    const x = i % breite;
    const y = (i / breite) | 0;
    const ringsum = new Map<number, number>();
    for (let yy = Math.max(0, y - 1); yy <= Math.min(hoehe - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(breite - 1, x + 1); xx++) {
        const j = yy * breite + xx;
        if (j !== i && wahl[j] >= 0) ringsum.set(wahl[j], (ringsum.get(wahl[j]) ?? 0) + 1);
      }
    }
    if (ringsum.size === 0 || ringsum.has(wahl[i])) continue;
    wahl[i] = [...ringsum].sort((p, q) => q[1] - p[1])[0][0];
  }

  let palette = v.palette;
  const nummern = new Map<number, number | null>();
  const danach = Uint16Array.from(raster);
  const indizes: number[] = [];
  const werte: number[] = [];
  for (const i of stellen) {
    const k = wahl[i];
    if (k < 0) continue;
    let nummer = nummern.get(k);
    if (nummer === undefined) {
      const { index, farbe } = kandidaten[k];
      nummer = index;
      if (nummer === null && farbe) {
        const dazu = farbeAnhaengen(palette, farbe);
        if (dazu) {
          palette = dazu.palette;
          nummer = dazu.index;
        }
      }
      nummern.set(k, nummer);
    }
    if (nummer === null || raster[i] === nummer) continue;
    danach[i] = nummer;
    indizes.push(i);
    werte.push(nummer);
  }
  return { indizes, werte, palette, raster: danach };
}

/** Die Lage eines Bereichs im hinausgehenden Bild, in Prozent. */
export function bereichInProzent(
  breite: number,
  hoehe: number,
  b: { x0: number; y0: number; x1: number; y1: number },
) {
  const r = rahmen(breite, hoehe);
  const p = (wert: number, ganz: number) => String(Math.round((wert / ganz) * 100));
  return {
    links: p(r.x + b.x0, r.w),
    rechts: p(r.x + b.x1 + 1, r.w),
    oben: p(r.y + b.y0, r.h),
    unten: p(r.y + b.y1 + 1, r.h),
  };
}

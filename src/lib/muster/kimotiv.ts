"use client";

/**
 * Motive, die eine KI gezeichnet hat.
 * ---------------------------------------------------------------------------
 *
 * Die App fragt selbst keine KI. Sie legt eine fertige Aufgabe in die
 * Zwischenablage, die Nutzerin gibt sie in der KI-App ihrer Wahl ein, kopiert
 * die Antwort und fügt sie hier wieder ein. Kein Schlüssel, keine Kosten, kein
 * Server.
 *
 * Verlangt wird eine **Zeichnung aus Formen** (SVG) und kein Kästchenplan: bei
 * vierzig Zeichen je Zeile verzählt sich eine KI, bei „Kreis, Mitte 20/16,
 * Halbmesser 4" nicht. Die Stiche rechnet die App daraus.
 *
 * Was zurückkommt, ist fremder Text. Er wird nur als **Bild** geladen (`<img>`
 * aus einem Blob); darin führt der Browser keine Skripte aus und holt nichts
 * aus dem Netz. In die Seite selbst kommt er nie.
 */

import { garnAbstand } from "@/lib/farbe/ciede2000";
import { hexNachLab, hexNachRgb, rgbNachHex, rgbNachLab } from "@/lib/farbe/lab";
import { SYMBOLE } from "./symbole";
import { LEER, type Garn, type PalettenEintrag } from "./typen";
import type { NeueFarbe } from "./palette";
import type { Ausschnitt } from "./raster";

/** Wo das Motiv hinsoll: Größe in Stichen und die Mitte auf dem Muster. */
export type Zielbereich = { w: number; h: number; mitteX: number; mitteY: number };

/** Darüber wird ein Motiv nicht gezeichnet; größer machen geht danach noch. */
const MAX_SEITE = 150;
/** Darunter ist nichts mehr zu erkennen. */
const MIN_SEITE = 12;

function begrenzen(wert: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(wert)));
}

/** Aus einer Auswahl den Zielbereich machen – ohne Auswahl die Mitte. */
export function zielbereich(
  breite: number,
  hoehe: number,
  auswahl: { x0: number; y0: number; x1: number; y1: number; anzahl: number } | null,
): Zielbereich {
  if (auswahl && auswahl.anzahl > 0) {
    return {
      w: begrenzen(auswahl.x1 - auswahl.x0 + 1, MIN_SEITE, MAX_SEITE),
      h: begrenzen(auswahl.y1 - auswahl.y0 + 1, MIN_SEITE, MAX_SEITE),
      mitteX: (auswahl.x0 + auswahl.x1 + 1) / 2,
      mitteY: (auswahl.y0 + auswahl.y1 + 1) / 2,
    };
  }
  const seite = begrenzen(Math.min(breite, hoehe) * 0.4, 20, 60);
  return { w: seite, h: seite, mitteX: breite / 2, mitteY: hoehe / 2 };
}

// ---------------------------------------------------------------------------
// Die Farben
// ---------------------------------------------------------------------------

/** Töne, die fast jedes Motiv braucht – gesucht wird das nächste echte Garn. */
const GRUNDTOENE = [
  "#CA3440", "#862631", "#E88FA6", "#E58A3C", "#EEC64D", "#8DB55B", "#4B6938",
  "#2F4A2A", "#7FB2D9", "#2F5597", "#7B4F9A", "#7A4B2A", "#FFFFF6", "#1A1A1A",
];

/** So viele Farben des Musters kommen höchstens mit auf die Liste. */
const MAX_AUS_MUSTER = 10;

/**
 * Die Farben, die der KI angeboten werden: zuerst die häufigsten des Musters –
 * dann passt das Motiv dazu, und es muss kein Garn gekauft werden –, danach
 * die Grundtöne.
 */
export function farbangebot(palette: PalettenEintrag[], garne: Garn[]): NeueFarbe[] {
  const liste = new Map<string, NeueFarbe>();
  [...palette]
    .filter((e) => e.stiche > 0)
    .sort((a, b) => b.stiche - a.stiche)
    .slice(0, MAX_AUS_MUSTER)
    .forEach((e) => liste.set(e.hex.toUpperCase(), e));
  for (const hex of GRUNDTOENE) {
    const garn = naechste(hexNachLab(hex), garne.map(garnAlsFarbe));
    if (garn && !liste.has(garn.hex.toUpperCase())) liste.set(garn.hex.toUpperCase(), garn);
  }
  return [...liste.values()];
}

function garnAlsFarbe(garn: Garn): NeueFarbe {
  return { hex: garn.hex, L: garn.L, a: garn.a, b: garn.b, garn };
}

function naechste(
  lab: { L: number; a: number; b: number },
  farben: NeueFarbe[],
): NeueFarbe | null {
  let beste: NeueFarbe | null = null;
  let abstand = Infinity;
  for (const farbe of farben) {
    const d = garnAbstand(lab, farbe);
    if (d < abstand) {
      abstand = d;
      beste = farbe;
    }
  }
  return beste;
}

// ---------------------------------------------------------------------------
// Die Antwort lesen
// ---------------------------------------------------------------------------

export type GelesenesSvg = { svg: SVGSVGElement; breite: number; hoehe: number };

/**
 * Die Zeichnung aus der Antwort holen. Drumherum darf stehen, was will –
 * Begrüßung, Codezaun, Erklärung. `null`, wenn keine vollständige da ist.
 */
export function svgAusText(text: string): GelesenesSvg | null {
  const fund = text.match(/<svg[\s>][\s\S]*?<\/svg>/i);
  if (!fund) return null;

  // Als HTML gelesen, weil das Nachsicht hat: eine fehlende
  // Namensraumangabe oder ein vergessener Schrägstrich stören dort nicht.
  // Das Dokument ist abgekoppelt, ausgeführt wird darin nichts.
  const svg = new DOMParser().parseFromString(fund[0], "text/html").querySelector("svg");
  if (!svg) return null;

  const kasten = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const gueltig = kasten.length === 4 && kasten.every(Number.isFinite);
  const [x, y, breite, hoehe] = gueltig
    ? kasten
    : [0, 0, parseFloat(svg.getAttribute("width") ?? ""), parseFloat(svg.getAttribute("height") ?? "")];
  if (!(breite > 0) || !(hoehe > 0)) return null;
  svg.setAttribute("viewBox", `${x} ${y} ${breite} ${hoehe}`);

  // Ein Hintergrund war verboten, kommt aber gern trotzdem. Ein Rechteck
  // über die ganze Zeichnung wäre ein Klotz auf dem Muster.
  const erste = svg.querySelector("rect, circle, ellipse, polygon, path");
  if (erste?.tagName.toLowerCase() === "rect" && !erste.hasAttribute("transform")) {
    const mass = (name: string, ganz: number) => {
      const wert = erste.getAttribute(name) ?? "";
      return wert.endsWith("%") ? (parseFloat(wert) / 100) * ganz : parseFloat(wert);
    };
    if (mass("width", breite) >= breite * 0.98 && mass("height", hoehe) >= hoehe * 0.98) {
      erste.remove();
    }
  }
  return { svg, breite, hoehe };
}

/** Wie viele Stiche das Motiv bekommt: seine Form, eingepasst ins Ziel. */
export function motivmasse(
  breite: number,
  hoehe: number,
  ziel: { w: number; h: number },
): { w: number; h: number } {
  const faktor = Math.min(ziel.w / breite, ziel.h / hoehe);
  return {
    w: Math.max(1, Math.round(breite * faktor)),
    h: Math.max(1, Math.round(hoehe * faktor)),
  };
}

/** Bildpunkte je Stich und Richtung, aus denen die Farbe abgestimmt wird. */
const PUNKTE = 8;

/**
 * Aus Bildpunkten Stiche machen. Je Kästchen stimmen seine Bildpunkte ab:
 * die häufigste Farbe gewinnt, und „hier ist nichts" stimmt mit. Gemittelt
 * wird nicht – zwischen Rot und Grün läge sonst eine braune Naht.
 */
export function sticheAusPunkten(
  punkte: Uint8ClampedArray,
  w: number,
  h: number,
  proStich: number,
  farben: NeueFarbe[],
): Ausschnitt | null {
  // Die angebotenen Farben stehen genau so in der Zeichnung und brauchen
  // keine Suche.
  const bekannt = new Map<string, number>();
  farben.forEach((f, i) => {
    const schluessel = rgbNachHex(...hexNachRgb(f.hex)).toLowerCase();
    if (!bekannt.has(schluessel)) bekannt.set(schluessel, i);
  });
  const nachRgb = new Map<number, number>();
  const farbeFuer = (r: number, g: number, b: number): number => {
    const genau = (r << 16) | (g << 8) | b;
    const schon = nachRgb.get(genau);
    if (schon !== undefined) return schon;
    let nummer = bekannt.get(rgbNachHex(r, g, b).toLowerCase());
    if (nummer === undefined) {
      // Grob gerastert: ein Farbverlauf hätte sonst Tausende Töne, und jeder
      // müsste gegen den ganzen Katalog.
      const grob = (v: number) => (v & 0xf8) | (v >> 5);
      const grobSchluessel = -1 - ((grob(r) << 16) | (grob(g) << 8) | grob(b));
      nummer = nachRgb.get(grobSchluessel);
      if (nummer === undefined) {
        const treffer = naechste(rgbNachLab(grob(r), grob(g), grob(b)), farben);
        nummer = treffer ? farben.indexOf(treffer) : LEER;
        nachRgb.set(grobSchluessel, nummer);
      }
    }
    nachRgb.set(genau, nummer);
    return nummer;
  };

  const felder = new Uint16Array(w * h).fill(LEER);
  const stimmen = new Map<number, number>();
  const zeile = w * proStich;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      stimmen.clear();
      for (let v = 0; v < proStich; v++) {
        for (let u = 0; u < proStich; u++) {
          const p = ((y * proStich + v) * zeile + x * proStich + u) * 4;
          const f =
            punkte[p + 3] < 128 ? LEER : farbeFuer(punkte[p], punkte[p + 1], punkte[p + 2]);
          stimmen.set(f, (stimmen.get(f) ?? 0) + 1);
        }
      }
      let sieger = LEER;
      let meiste = 0;
      for (const [f, n] of stimmen) {
        if (n > meiste) {
          meiste = n;
          sieger = f;
        }
      }
      if (sieger === LEER) continue;
      felder[y * w + x] = sieger;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;

  // Leere Ränder weg, damit das Stück so groß ist, wie es aussieht.
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const daten = new Uint16Array(bw * bh).fill(LEER);
  const maske = new Uint8Array(bw * bh);
  const nummern = new Map<number, number>();
  const palette: PalettenEintrag[] = [];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const f = felder[(y0 + y) * w + x0 + x];
      if (f === LEER) continue;
      let index = nummern.get(f);
      if (index === undefined) {
        index = palette.length;
        nummern.set(f, index);
        const { hex, L, a, b, garn } = farben[f];
        const symbol = SYMBOLE[index % SYMBOLE.length];
        palette.push({ index, hex, L, a, b, garn, symbol, stiche: 0 });
      }
      palette[index].stiche++;
      daten[y * bw + x] = index;
      maske[y * bw + x] = 1;
    }
  }
  return { w: bw, h: bh, daten, maske, palette };
}

/**
 * Der ganze Weg: eingefügter Text -> Stück zum Einsetzen.
 *
 * `null`, wenn in dem Text keine brauchbare Zeichnung steckt.
 */
export async function motivAusAntwort(
  text: string,
  ziel: { w: number; h: number },
  palette: PalettenEintrag[],
  garne: Garn[],
): Promise<Ausschnitt | null> {
  const gelesen = svgAusText(text);
  if (!gelesen) return null;
  const { svg, breite, hoehe } = gelesen;
  const { w, h } = motivmasse(breite, hoehe, ziel);

  svg.setAttribute("width", String(w * PUNKTE));
  svg.setAttribute("height", String(h * PUNKTE));
  svg.setAttribute("preserveAspectRatio", "none");
  // Ohne weiche Kanten: Mischtöne am Rand sind keine Garne.
  svg.setAttribute("shape-rendering", "crispEdges");

  const adresse = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }),
  );
  try {
    const bild = new Image();
    bild.src = adresse;
    await bild.decode();
    const leinwand = document.createElement("canvas");
    leinwand.width = w * PUNKTE;
    leinwand.height = h * PUNKTE;
    const stift = leinwand.getContext("2d", { willReadFrequently: true });
    if (!stift) return null;
    stift.drawImage(bild, 0, 0, leinwand.width, leinwand.height);
    const punkte = stift.getImageData(0, 0, leinwand.width, leinwand.height).data;
    return sticheAusPunkten(punkte, w, h, PUNKTE, [...palette, ...garne.map(garnAlsFarbe)]);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(adresse);
  }
}

"use client";

import { useRef, type PointerEvent as ZeigerReact } from "react";
import type { Blatt, Rechteck } from "@/lib/druck/pdf";

/** Kürzere Züge gelten als Tipp – ein Finger liegt nie ganz still. */
const TIPP_SPIEL = 8;

/** So nah an einer Kante oder Ecke wird sie angefasst, in Bildpunkten. */
const GRIFFWEITE = 26;

/**
 * Was ein Zug bewegt: je Richtung die Kante davor (-1), die dahinter (1) oder
 * keine (0). Beides 0 verschiebt den ganzen Rahmen, `null` zieht einen neuen.
 */
type Griff = { x: -1 | 0 | 1; y: -1 | 0 | 1 } | null;

type Zug = {
  id: number;
  x: number;
  y: number;
  griff: Griff;
  /** Der Rahmen beim Aufsetzen: von ihm aus wird gerechnet. */
  vorher: Rechteck;
  gezogen: boolean;
};

const GRIFFE: Array<{ x: -1 | 0 | 1; y: -1 | 0 | 1 }> = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: -1, y: 1 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
];

/**
 * Auf der Druckvorschau aussuchen, was gedruckt wird.
 * ---------------------------------------------------------------------------
 *
 * Liegt durchsichtig über der Vorschau:
 *
 *  - **Tippen** nimmt eines der Blätter des ganzen Ausdrucks. Wer nach einer
 *    Änderung nur ein Blatt austauschen will, bekommt genau dasselbe Blatt
 *    noch einmal, und es passt Kante an Kante zu den alten.
 *  - **An einem Griff ziehen** macht den Rahmen größer oder kleiner, **innen
 *    ziehen** verschiebt ihn.
 *  - **Außen ziehen** nimmt ein neues Rechteck.
 *
 * Schon während des Ziehens wird gemeldet, damit die Zahlen mitlaufen.
 */
export function Druckbereich({
  breite,
  hoehe,
  zoom,
  blaetter,
  teile,
  bereich,
  gesperrt,
  onWaehlen,
}: {
  breite: number;
  hoehe: number;
  /** Bildpunkte je Stich, wie in der Vorschau darunter. */
  zoom: number;
  /** Die Blätter des ganzen Ausdrucks. */
  blaetter: Blatt[];
  /** Die Blätter, auf die der gewählte Bereich verteilt wird. */
  teile: Rechteck[];
  bereich: Rechteck;
  gesperrt: boolean;
  onWaehlen: (neu: Rechteck) => void;
}) {
  const zug = useRef<Zug | null>(null);

  const stelle = (e: ZeigerReact<HTMLDivElement>) => {
    const rand = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rand.left, y: e.clientY - rand.top };
  };

  const griffAn = (x: number, y: number): Griff => {
    const l = bereich.x0 * zoom;
    const r = bereich.x1 * zoom;
    const o = bereich.y0 * zoom;
    const u = bereich.y1 * zoom;
    if (x < l - GRIFFWEITE || x > r + GRIFFWEITE || y < o - GRIFFWEITE || y > u + GRIFFWEITE) {
      return null;
    }
    // Nach innen reicht ein Griff höchstens ein Viertel weit: auch ein
    // kleiner Rahmen muss sich noch in der Mitte packen und schieben lassen.
    const innenX = Math.min(GRIFFWEITE, (r - l) / 4);
    const innenY = Math.min(GRIFFWEITE, (u - o) / 4);
    return {
      x: x < l + innenX ? -1 : x > r - innenX ? 1 : 0,
      y: y < o + innenY ? -1 : y > u - innenY ? 1 : 0,
    };
  };

  const rahmenAus = (z: Zug, x: number, y: number): Rechteck => {
    const v = z.vorher;
    if (!z.griff) {
      const feldX = (px: number) => klemmen(Math.floor(px / zoom), 0, breite - 1);
      const feldY = (py: number) => klemmen(Math.floor(py / zoom), 0, hoehe - 1);
      return {
        x0: Math.min(feldX(z.x), feldX(x)),
        y0: Math.min(feldY(z.y), feldY(y)),
        x1: Math.max(feldX(z.x), feldX(x)) + 1,
        y1: Math.max(feldY(z.y), feldY(y)) + 1,
      };
    }
    let dx = Math.round((x - z.x) / zoom);
    let dy = Math.round((y - z.y) / zoom);
    if (z.griff.x === 0 && z.griff.y === 0) {
      dx = klemmen(dx, -v.x0, breite - v.x1);
      dy = klemmen(dy, -v.y0, hoehe - v.y1);
      return { x0: v.x0 + dx, y0: v.y0 + dy, x1: v.x1 + dx, y1: v.y1 + dy };
    }
    return {
      x0: z.griff.x === -1 ? klemmen(v.x0 + dx, 0, v.x1 - 1) : v.x0,
      y0: z.griff.y === -1 ? klemmen(v.y0 + dy, 0, v.y1 - 1) : v.y0,
      x1: z.griff.x === 1 ? klemmen(v.x1 + dx, v.x0 + 1, breite) : v.x1,
      y1: z.griff.y === 1 ? klemmen(v.y1 + dy, v.y0 + 1, hoehe) : v.y1,
    };
  };

  return (
    <div
      // Ohne Markieren und ohne das Ziehen des Browsers: sonst nimmt er beim
      // zweiten Zug das eben Markierte mit und bricht den unseren ab.
      className="absolute inset-0 touch-none select-none"
      style={{ cursor: gesperrt ? "default" : "crosshair" }}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (gesperrt || e.button !== 0 || zug.current) return;
        const { x, y } = stelle(e);
        zug.current = {
          id: e.pointerId,
          x,
          y,
          griff: griffAn(x, y),
          vorher: bereich,
          gezogen: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const { x, y } = stelle(e);
        const z = zug.current;
        if (!z) {
          if (!gesperrt) e.currentTarget.style.cursor = zeiger(griffAn(x, y));
          return;
        }
        if (z.id !== e.pointerId) return;
        if (!z.gezogen && Math.hypot(x - z.x, y - z.y) < TIPP_SPIEL) return;
        z.gezogen = true;
        onWaehlen(rahmenAus(z, x, y));
      }}
      onPointerUp={(e) => {
        const z = zug.current;
        if (z?.id !== e.pointerId) return;
        zug.current = null;
        if (z.gezogen) return;
        const feldX = z.x / zoom;
        const feldY = z.y / zoom;
        const blatt = blaetter.find(
          (b) => feldX >= b.x0 && feldX < b.x1 && feldY >= b.y0 && feldY < b.y1,
        );
        if (blatt) onWaehlen({ x0: blatt.x0, y0: blatt.y0, x1: blatt.x1, y1: blatt.y1 });
      }}
      onPointerCancel={(e) => {
        const z = zug.current;
        if (z?.id !== e.pointerId) return;
        zug.current = null;
        if (z.gezogen) onWaehlen(z.vorher);
      }}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Die Blattgrenzen des ganzen Ausdrucks */}
        {blaetter.length > 1
          ? blaetter.map((b) => (
              <div
                key={`${b.x0}/${b.y0}`}
                className="absolute border border-dashed border-white outline-1 outline-tinte/60 outline-dashed"
                style={kasten(b, zoom)}
              />
            ))
          : null}
        {/* Was gedruckt wird. Alles andere liegt im Schatten. */}
        <div
          data-druckbereich
          className="absolute border-[3px] border-hauptaktion shadow-[0_0_0_9999px_rgba(255,255,255,0.6)]"
          style={kasten(bereich, zoom)}
        />
        {/* Passt der Bereich nicht auf ein Blatt: wo er geteilt wird. */}
        {teile.length > 1
          ? teile.map((b) => (
              <div
                key={`${b.x0}/${b.y0}`}
                className="absolute border-2 border-hauptaktion"
                style={kasten(b, zoom)}
              />
            ))
          : null}
      </div>
      {gesperrt
        ? null
        : GRIFFE.map((g) => (
            <span
              key={`${g.x}/${g.y}`}
              className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-hauptaktion bg-white"
              style={{
                left: (g.x === -1 ? bereich.x0 : g.x === 1 ? bereich.x1 : (bereich.x0 + bereich.x1) / 2) * zoom,
                top: (g.y === -1 ? bereich.y0 : g.y === 1 ? bereich.y1 : (bereich.y0 + bereich.y1) / 2) * zoom,
              }}
            />
          ))}
    </div>
  );
}

function klemmen(wert: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, wert));
}

function zeiger(g: Griff): string {
  if (!g) return "crosshair";
  if (g.x === 0 && g.y === 0) return "move";
  if (g.x === 0) return "ns-resize";
  if (g.y === 0) return "ew-resize";
  return g.x === g.y ? "nwse-resize" : "nesw-resize";
}

function kasten(r: Rechteck, zoom: number) {
  return {
    left: r.x0 * zoom,
    top: r.y0 * zoom,
    width: (r.x1 - r.x0) * zoom,
    height: (r.y1 - r.y0) * zoom,
  };
}

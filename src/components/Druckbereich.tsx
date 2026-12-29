"use client";

import { useRef, useState, type PointerEvent as ZeigerReact } from "react";
import type { Blatt, Rechteck } from "@/lib/druck/pdf";

/** Kürzere Züge gelten als Tipp – ein Finger liegt nie ganz still. */
const TIPP_SPIEL = 8;

/**
 * Auf der Druckvorschau aussuchen, was auf die eine Seite soll.
 * ---------------------------------------------------------------------------
 *
 * Liegt durchsichtig über der Vorschau und kennt zwei Griffe:
 *
 *  - **Tippen** nimmt eines der Blätter des ganzen Ausdrucks. Wer nach einer
 *    Änderung nur ein Blatt austauschen will, bekommt genau dasselbe Blatt
 *    noch einmal, und es passt Kante an Kante zu den alten.
 *  - **Ziehen** nimmt ein freies Rechteck.
 */
export function Druckbereich({
  breite,
  hoehe,
  zoom,
  blaetter,
  bereich,
  gesperrt,
  onWaehlen,
}: {
  breite: number;
  hoehe: number;
  /** Bildpunkte je Stich, wie in der Vorschau darunter. */
  zoom: number;
  blaetter: Blatt[];
  bereich: Rechteck;
  gesperrt: boolean;
  onWaehlen: (neu: Rechteck) => void;
}) {
  const start = useRef<{ id: number; x: number; y: number; feldX: number; feldY: number } | null>(
    null,
  );
  const [zug, setZug] = useState<Rechteck | null>(null);

  const feldAus = (e: ZeigerReact<HTMLDivElement>) => {
    const kasten = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(breite - 1, Math.floor((e.clientX - kasten.left) / zoom))),
      y: Math.max(0, Math.min(hoehe - 1, Math.floor((e.clientY - kasten.top) / zoom))),
    };
  };

  /** Das Rechteck des laufenden Zuges – `null`, solange es ein Tipp ist. */
  const rechteckAus = (e: ZeigerReact<HTMLDivElement>): Rechteck | null => {
    const s = start.current;
    if (!s || Math.hypot(e.clientX - s.x, e.clientY - s.y) < TIPP_SPIEL) return null;
    const { x, y } = feldAus(e);
    return {
      x0: Math.min(s.feldX, x),
      y0: Math.min(s.feldY, y),
      x1: Math.max(s.feldX, x) + 1,
      y1: Math.max(s.feldY, y) + 1,
    };
  };

  const zeigen = zug ?? bereich;

  return (
    <div
      className="absolute inset-0 touch-none overflow-hidden"
      style={{ cursor: gesperrt ? "default" : "crosshair" }}
      onPointerDown={(e) => {
        if (gesperrt || e.button !== 0 || start.current) return;
        const { x, y } = feldAus(e);
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, feldX: x, feldY: y };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current?.id === e.pointerId) setZug(rechteckAus(e));
      }}
      onPointerUp={(e) => {
        const s = start.current;
        if (s?.id !== e.pointerId) return;
        const neu =
          rechteckAus(e) ??
          blaetter.find(
            (b) => s.feldX >= b.x0 && s.feldX < b.x1 && s.feldY >= b.y0 && s.feldY < b.y1,
          );
        start.current = null;
        setZug(null);
        if (neu) onWaehlen({ x0: neu.x0, y0: neu.y0, x1: neu.x1, y1: neu.y1 });
      }}
      onPointerCancel={() => {
        start.current = null;
        setZug(null);
      }}
    >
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
        style={kasten(zeigen, zoom)}
      />
    </div>
  );
}

function kasten(r: Rechteck, zoom: number) {
  return {
    left: r.x0 * zoom,
    top: r.y0 * zoom,
    width: (r.x1 - r.x0) * zoom,
    height: (r.y1 - r.y0) * zoom,
  };
}

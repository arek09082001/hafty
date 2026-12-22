"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { TEXTE, type Textschluessel } from "./texte";

/**
 * Die Sprache der Oberfläche: Polnisch.
 * ---------------------------------------------------------------------------
 *
 * Hier stand einmal eine Wahl zwischen Deutsch und Polnisch, samt zwei
 * Knöpfen in der Kopfzeile, einem Eintrag im Browserspeicher und einem
 * Blick auf die Spracheinstellung des Geräts. Gebraucht wurde davon nichts:
 * die App ist für eine Person gebaut, und die liest Polnisch. Eine Wahl, bei
 * der es nichts zu wählen gibt, ist für die Nutzerin eine Stolperstelle mehr
 * – ein Fehltipper, und die App spricht plötzlich eine fremde Sprache.
 *
 * Was bleibt, ist `t()`: alle sichtbaren Texte stehen weiterhin an **einer**
 * Stelle (texte.ts) statt verstreut im Programmtext. Das ist der eigentliche
 * Nutzen, und der hängt nicht an der Zahl der Sprachen.
 */

/** Für Zahlen, Datum und Uhrzeit. */
export const LANDESKENNUNG = "pl-PL";

type SprachKontext = {
  /** Einen Text holen, Platzhalter in geschweiften Klammern werden ersetzt. */
  t: (schluessel: Textschluessel, werte?: Record<string, string>) => string;
  /** Eine Zahl so schreiben, wie es üblich ist. */
  zahl: (n: number) => string;
  landeskennung: string;
};

const Kontext = createContext<SprachKontext | null>(null);

export function useSprache(): SprachKontext {
  const k = useContext(Kontext);
  if (!k) throw new Error("useSprache braucht den SprachProvider.");
  return k;
}

function einsetzen(vorlage: string, werte?: Record<string, string>): string {
  if (!werte) return vorlage;
  return vorlage.replace(
    /\{(\w+)(?:\|([^{}|]+)\|([^{}|]+)\|([^{}|]+))?\}/g,
    (ganz, name: string, eins?: string, wenige?: string, viele?: string) => {
      const wert = werte[name];
      if (wert === undefined) return ganz;
      if (eins === undefined || wenige === undefined || viele === undefined) return wert;
      return mehrzahl(wert, eins, wenige, viele);
    },
  );
}

/**
 * Die polnische Mehrzahl: 1 kolor, 2 kolory, 5 kolorów, 22 kolory, 112 kolorów.
 *
 * Im Text steht das als `{anzahl|kolor|kolory|kolorów}` – eingesetzt wird nur
 * das passende Wort, die Zahl selbst steht davor als `{anzahl}`.
 */
function mehrzahl(wert: string, eins: string, wenige: string, viele: string): string {
  // Tausender sind mit Leerzeichen getrennt; für die Endung zählen die Ziffern.
  const n = Number(wert.replace(/\D/g, ""));
  if (n === 1) return eins;
  const letzte = n % 10;
  const letzteZwei = n % 100;
  if (letzte >= 2 && letzte <= 4 && !(letzteZwei >= 12 && letzteZwei <= 14)) return wenige;
  return viele;
}

export function SprachProvider({ children }: { children: ReactNode }) {
  // Nichts daran ändert sich zur Laufzeit, also wird es einmal gebaut und
  // bleibt: so rechnet kein Verbraucher wegen der Sprache noch einmal nach.
  const wert = useMemo<SprachKontext>(
    () => ({
      t: (schluessel, werte) => einsetzen(TEXTE[schluessel] ?? schluessel, werte),
      zahl: (n) => n.toLocaleString(LANDESKENNUNG),
      landeskennung: LANDESKENNUNG,
    }),
    [],
  );

  return <Kontext.Provider value={wert}>{children}</Kontext.Provider>;
}

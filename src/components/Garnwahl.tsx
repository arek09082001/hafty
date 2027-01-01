"use client";

import { useMemo, useState } from "react";
import { Knopf } from "./Knopf";
import { istDunkel, hexNachRgb } from "@/lib/farbe/lab";
import { garnname } from "@/lib/farbe/farbwort";
import type { GarnMitVorrat } from "@/lib/speicher/garne";
import { useSprache } from "@/lib/sprache/SprachProvider";

/**
 * Garne finden – auf zwei Wegen, weil beide gebraucht werden:
 *
 *  - **Suche nach Nummer oder Namen**, wenn die Nutzerin die Garnrolle in der
 *    Hand hält und nur die Nummer abtippt.
 *  - **Farbtafel zum Antippen**, wenn sie einen Ton sucht und die Nummer
 *    nicht kennt.
 *
 * Beide Wege liegen offen nebeneinander, es gibt keinen Umschalter.
 */
export function Garnwahl({
  garne,
  markiert,
  markierungText,
  onWaehlen,
  hoehe = "max-h-[52vh]",
}: {
  garne: GarnMitVorrat[];
  /** Welche Garne besonders hervorgehoben werden (z. B. der eigene Vorrat). */
  markiert?: (garn: GarnMitVorrat) => boolean;
  markierungText?: string;
  onWaehlen: (garn: GarnMitVorrat) => void;
  hoehe?: string;
}) {
  const { t } = useSprache();
  const [suche, setSuche] = useState("");

  const gefunden = useMemo(() => {
    const text = suche.trim().toLowerCase();
    if (text === "") return garne;
    // Gesucht wird nach dem, was auf der Karte steht. Ariadna vergibt keine
    // Farbnamen; dort steht die Beschreibung aus dem Hexwert. Wuerden wir nur
    // das leere Herstellerfeld durchsuchen, faende "czerwony" nichts - und
    // genau danach fragt das Suchfeld.
    return garne.filter(
      (g) =>
        g.code.toLowerCase().includes(text) ||
        g.marke.toLowerCase().includes(text) ||
        garnname(g.name, g.hex, t).toLowerCase().includes(text),
    );
  }, [garne, suche, t]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="garnsuche" className="text-[1.1rem] font-semibold">
          {t("garne.suche")}
        </label>
        <div className="flex flex-wrap gap-3">
          <input
            id="garnsuche"
            value={suche}
            onChange={(e) => setSuche(e.target.value)}
            inputMode="search"
            placeholder={t("garne.suchePlatzhalter")}
            className="min-h-[60px] min-w-[12rem] flex-1 rounded-xl border-2 border-tinte bg-white px-4 text-[1.15rem]"
          />
          {suche !== "" ? (
            <Knopf art="neben" onClick={() => setSuche("")}>
              {t("garne.sucheLeeren")}
            </Knopf>
          ) : null}
        </div>
      </div>

      {gefunden.length === 0 ? (
        <p className="border-l-[6px] border-linie bg-hinweis px-4 py-3 text-[1.05rem]">
          {t("garne.nichtsGefunden", { suche })}
        </p>
      ) : (
        <ul className={`grid gap-3 overflow-y-auto ${hoehe} grid-cols-[repeat(auto-fill,minmax(150px,1fr))] pr-1`}>
          {gefunden.map((garn) => {
            const rgb = hexNachRgb(garn.hex);
            const ist = markiert?.(garn) ?? false;
            return (
              <li key={garn.id}>
                <button
                  type="button"
                  onClick={() => onWaehlen(garn)}
                  aria-pressed={markiert ? ist : undefined}
                  className={`flex min-h-[110px] w-full flex-col items-stretch gap-1 overflow-hidden rounded-xl border-2 text-left ${
                    ist
                      ? "border-hauptaktion hover:border-hauptaktion-hell"
                      : "border-linie hover:border-tinte"
                  }`}
                >
                  <span
                    className="flex h-[56px] items-center justify-center text-[1rem] font-bold"
                    style={{
                      backgroundColor: garn.hex,
                      color: istDunkel(rgb[0], rgb[1], rgb[2]) ? "#ffffff" : "#000000",
                    }}
                  >
                    {ist ? (markierungText ?? t("garne.ausgewaehlt")) : ""}
                  </span>
                  <span className="flex flex-col bg-white px-3 py-2 leading-tight">
                    <span className="text-[1.05rem] font-bold">
                      {garn.marke} {garn.code}
                    </span>
                    <span className="text-[0.9rem] text-gedaempft">
                      {garnname(garn.name, garn.hex, t)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { Dialog } from "./Dialog";
import { Hinweis } from "./Hinweis";
import { Knopf } from "./Knopf";
import { garnname } from "@/lib/farbe/farbwort";
import { farbangebot, motivAusAntwort, type Zielbereich } from "@/lib/muster/kimotiv";
import type { Ausschnitt } from "@/lib/muster/raster";
import type { Garn, PalettenEintrag } from "@/lib/muster/typen";
import { useSprache } from "@/lib/sprache/SprachProvider";

/**
 * Ein neues Motiv von einer KI zeichnen lassen – über die Zwischenablage.
 *
 * Drei Schritte, von oben nach unten: sagen, was es werden soll; die Aufgabe
 * kopieren und in der KI-App einfügen; die Antwort hier einfügen. Alle drei
 * stehen gleichzeitig da. Zwischen dem zweiten und dem dritten verlässt die
 * Nutzerin die App, und wer zurückkommt, soll nicht suchen müssen, wo es
 * weitergeht – auch dann nicht, wenn das Handy die Seite inzwischen neu
 * geladen hat.
 */
export function KiMotiv({
  offen,
  ziel,
  palette,
  garne,
  onFertig,
  onSchliessen,
}: {
  offen: boolean;
  ziel: Zielbereich;
  palette: PalettenEintrag[];
  garne: Garn[];
  onFertig: (stueck: Ausschnitt, name: string | null) => void;
  onSchliessen: () => void;
}) {
  const { t } = useSprache();
  const [wunsch, setWunsch] = useState("");
  const [kopiert, setKopiert] = useState<"ja" | "nein" | null>(null);
  /** Das Feld zum Einfügen von Hand – erst, wenn der Knopf nicht durfte. */
  const [vonHand, setVonHand] = useState(false);
  const [antwort, setAntwort] = useState("");
  const [unbrauchbar, setUnbrauchbar] = useState(false);

  const aufgabe = t("ki.aufgabe", {
    breite: String(ziel.w),
    hoehe: String(ziel.h),
    farben: farbangebot(palette, garne)
      .map((f) => `  ${f.hex} ${garnname(f.garn?.name ?? "", f.hex, t)}`)
      .join("\n"),
    wunsch: wunsch.trim(),
  });

  const schliessen = () => {
    setKopiert(null);
    setVonHand(false);
    setAntwort("");
    setUnbrauchbar(false);
    onSchliessen();
  };

  const kopieren = async () => {
    setUnbrauchbar(false);
    try {
      await navigator.clipboard.writeText(aufgabe);
      setKopiert("ja");
    } catch {
      setKopiert("nein");
    }
  };

  const verwenden = async (text: string) => {
    const stueck = await motivAusAntwort(text, ziel, palette, garne);
    if (!stueck) {
      setUnbrauchbar(true);
      return;
    }
    onFertig(stueck, wunsch.trim().slice(0, 40) || null);
    setWunsch("");
    schliessen();
  };

  const einfuegen = async () => {
    setUnbrauchbar(false);
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Nicht jeder Browser lässt eine Seite die Zwischenablage lesen.
      setVonHand(true);
      return;
    }
    await verwenden(text);
  };

  return (
    <Dialog
      offen={offen}
      titel={t("ki.titel")}
      bestaetigenText={t("allgemein.abbrechen")}
      bestaetigenArt="haupt"
      nurSchliessen
      onBestaetigen={schliessen}
      onAbbrechen={schliessen}
    >
      <ol className="flex flex-col gap-6">
        <li>
          <label htmlFor="ki-wunsch" className="mb-2 block text-[1.1rem] font-semibold">
            {t("ki.schritt1")}
          </label>
          <textarea
            id="ki-wunsch"
            rows={3}
            value={wunsch}
            onChange={(e) => {
              setWunsch(e.target.value);
              // Was in der Zwischenablage liegt, ist damit nicht mehr das,
              // was hier steht.
              setKopiert(null);
            }}
            placeholder={t("ki.platzhalter")}
            className="w-full rounded-xl border-2 border-tinte bg-white px-4 py-3 text-[1.15rem]"
          />
          <p className="mt-1 text-[1rem] text-gedaempft">{t("ki.mikrofon")}</p>
        </li>

        <li className="flex flex-col gap-3">
          <p className="text-[1.1rem] font-semibold">{t("ki.schritt2")}</p>
          <Knopf onClick={kopieren} className="w-full">
            {t("ki.kopieren")}
          </Knopf>
          {kopiert === "ja" ? <Hinweis art="erfolg">{t("ki.kopiert")}</Hinweis> : null}
          {kopiert === "nein" ? (
            <>
              <Hinweis>{t("ki.kopierenVonHand")}</Hinweis>
              <textarea
                readOnly
                rows={4}
                value={aufgabe}
                aria-label={t("ki.kopierenVonHand")}
                onFocus={(e) => e.target.select()}
                className="w-full rounded-xl border-2 border-tinte bg-white px-4 py-3 text-[1rem]"
              />
            </>
          ) : null}
        </li>

        <li className="flex flex-col gap-3">
          <p className="text-[1.1rem] font-semibold">{t("ki.schritt3")}</p>
          {vonHand ? (
            <>
              <label htmlFor="ki-antwort" className="text-[1rem] text-gedaempft">
                {t("ki.einfuegenVonHand")}
              </label>
              <textarea
                id="ki-antwort"
                rows={4}
                value={antwort}
                onChange={(e) => setAntwort(e.target.value)}
                className="w-full rounded-xl border-2 border-tinte bg-white px-4 py-3 text-[1rem]"
              />
              <Knopf onClick={() => void verwenden(antwort)} className="w-full">
                {t("ki.verwenden")}
              </Knopf>
            </>
          ) : (
            <Knopf onClick={einfuegen} className="w-full">
              {t("ki.einfuegen")}
            </Knopf>
          )}
          {unbrauchbar ? <Hinweis art="fehler">{t("ki.unbrauchbar")}</Hinweis> : null}
        </li>
      </ol>
    </Dialog>
  );
}

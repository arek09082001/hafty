"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Seite } from "@/components/Seite";
import { Knopf, KnopfLink, Kurztext } from "@/components/Knopf";
import { Hinweis } from "@/components/Hinweis";
import { Zuschnitt } from "@/components/Zuschnitt";
import { istGanzesBild } from "@/lib/muster/ausschnitt";
import { useMuster } from "@/lib/zustand/MusterProvider";
import { useSprache } from "@/lib/sprache/SprachProvider";
import { useMeldungen } from "@/components/Meldungen";
import { fotoAbholen, fotoFehler, fotoVerkleinern, type Foto } from "@/lib/foto";

export function BildAussuchen() {
  const { bild, bildWaehlen, ausschnittSetzen, zugeordnetesProjekt, neuAnfangen } = useMuster();
  const { t } = useSprache();
  const { melden } = useMeldungen();
  const dateiFeld = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const suche = useSearchParams();

  const neuGewuenscht = suche.get("neu") === "1";
  /** Ein großes Handyfoto zu öffnen dauert einen Augenblick. */
  const [laedt, setLaedt] = useState(neuGewuenscht);

  const fotoAufnehmen = useCallback(
    async (foto: Foto) => {
      try {
        await bildWaehlen(await fotoVerkleinern(foto));
      } catch {
        melden(t("bild.fehlerNichtLesbar"), "fehler");
      }
    },
    [bildWaehlen, melden, t],
  );

  /**
   * „Neues Bild aussuchen" von der Startseite kommt mit `?neu=1` hier an und
   * räumt den Arbeitsstand aus der Anzeige. Das Foto ist dort schon gewählt
   * und wird hier nur noch abgeholt (siehe `FotoKnopf`).
   *
   * Ohne das stand hier das zuletzt bearbeitete Bild: die App holt beim
   * Öffnen den Arbeitsstand zurück, damit ein Absturz nichts kostet. Wer ein
   * neues Foto wollte, war damit wieder in seinem alten Projekt. Gelöscht
   * wird nichts – über „Meine Muster" führt der Weg zu jedem Projekt zurück.
   */
  const abgeholt = useRef(false);
  useEffect(() => {
    if (!neuGewuenscht || abgeholt.current) return;
    abgeholt.current = true;
    neuAnfangen();
    void fotoAbholen()
      .then((foto) => (foto ? fotoAufnehmen(foto) : undefined))
      .finally(() => setLaedt(false));
    // Die Marke hat ihre Aufgabe erfüllt. Bliebe sie in der Adresse stehen,
    // räumte ein Neuladen der Seite das gerade ausgesuchte Foto wieder weg.
    router.replace("/schritt/bild");
  }, [neuGewuenscht, neuAnfangen, fotoAufnehmen, router]);

  /**
   * Den Dateiauswahl-Dialog des Geräts aufmachen – und zwar sofort, mit
   * diesem einen Tipp und ohne Zwischenseite.
   *
   * Die Reihenfolge ist mit Bedacht so herum: Erst der Dialog, dann das
   * Vollbild. Das Vollbild verbraucht die „frische“ Nutzeraktion des
   * Browsers; stünde es vorn, bliebe der Dateidialog in manchen Browsern
   * einfach zu. Wie groß das Fenster des Geräts dann wird, entscheidet das
   * Betriebssystem – die App kann nur dafür sorgen, dass es sich über eine
   * bildschirmfüllende Seite legt und nicht über ein halbes Fenster.
   */
  function explorerOeffnen() {
    dateiFeld.current?.click();
    // Nur am Rechner: auf dem Handy liegt die Galerie ohnehin über allem, und
    // im Vollbild fehlten danach die gewohnten Tasten des Geräts.
    if (window.matchMedia("(pointer: fine)").matches) void vollbild();
  }

  async function dateiGewaehlt(e: React.ChangeEvent<HTMLInputElement>) {
    const datei = e.target.files?.[0];
    e.target.value = ""; // damit dieselbe Datei noch einmal gewählt werden kann
    if (!datei) return;

    const fehler = fotoFehler(datei);
    if (fehler) {
      melden(t(fehler), "fehler");
      return;
    }

    setLaedt(true);
    await fotoAufnehmen({ name: datei.name, blob: datei });
    setLaedt(false);
  }

  return (
    <Seite
      titel={t("bild.titel")}
      erklaerung={bild || laedt ? undefined : t("bild.erklaerung")}
      fuss={
        <>
          <span className="text-[1.05rem] max-sm:hidden">
            {bild ? t("bild.ausgewaehlt", { name: bild.name }) : t("bild.nochKeins")}
          </span>
          {/* Auf dem Handy neben „Weiter" statt als eigene Zeile über dem Bild. */}
          {bild ? (
            <Knopf art="neben" onClick={explorerOeffnen} disabled={laedt} className="sm:hidden">
              {t("bild.anderesKurz")}
            </Knopf>
          ) : null}
          {bild && !laedt ? (
            <KnopfLink art="haupt" gross href="/schritt/einstellungen">
              <Kurztext kurz={t("allgemein.weiter")}>{t("bild.weiter")}</Kurztext>
            </KnopfLink>
          ) : (
            <Knopf art="haupt" gross disabled>
              <Kurztext kurz={t("allgemein.weiter")}>{t("bild.weiter")}</Kurztext>
            </Knopf>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-4 sm:gap-8">
        {laedt ? <p className="text-[1.1rem] font-semibold">{t("bild.wirdGeoeffnet")}</p> : null}

        {/* Dasselbe Foto wie neulich: die neue Fassung kommt zu den alten
            Ständen dazu, statt ein zweites Projekt aufzumachen. */}
        {bild && zugeordnetesProjekt ? (
          <Hinweis>{t("bild.schonBekannt", { name: zugeordnetesProjekt })}</Hinweis>
        ) : null}

        {/* Das Feld ist immer da, auch wenn noch kein Bild gewählt wurde:
            beide Knöpfe tippen darauf. */}
        <input
          ref={dateiFeld}
          type="file"
          accept="image/*"
          onChange={dateiGewaehlt}
          className="sr-only"
          id="bilddatei"
        />

        {bild ? (
          /* Das gewählte Bild und gleich darunter der Ausschnitt. Er steht
             offen da und nicht hinter einem Knopf: versteckte Einstellungen
             findet hier niemand. Wer nichts anrührt, bekommt das ganze Bild.

             Kein Rahmen mehr um das Ganze: die Überschrift und die Linie
             darunter sagen schon, dass hier ein Abschnitt anfängt. */
          <section className="flex flex-col gap-4 sm:gap-5">
            <div className="hidden flex-wrap items-center justify-between gap-4 border-b border-linie pb-4 sm:flex">
              <div>
                <p className="text-[1.2rem] font-bold">{t("bild.wirdVerwendet")}</p>
                <p className="text-[1.05rem] text-gedaempft">{bild.name}</p>
              </div>
              {/* Ein Tipp, ein Dialog. Das alte Bild bleibt so lange stehen,
                  bis wirklich ein neues gewählt ist – wer den Dialog wieder
                  zumacht, steht nicht plötzlich ohne Bild da. */}
              <Knopf art="neben" onClick={explorerOeffnen} disabled={laedt}>
                {t("bild.anderesWaehlen")}
              </Knopf>
            </div>

            <div className="max-sm:hidden">
              <h2 className="text-[1.3rem] font-bold">{t("zuschnitt.titel")}</h2>
              <p className="mt-1 max-w-[70ch] text-[1.05rem] text-gedaempft max-sm:hidden">
                {t("zuschnitt.erklaerung")}
              </p>
            </div>

            <Zuschnitt
              bildUrl={bild.vorschauUrl}
              bildBreite={bild.masse.breite}
              bildHoehe={bild.masse.hoehe}
              ausschnitt={bild.ausschnitt}
              onAendern={ausschnittSetzen}
            />

            {!istGanzesBild(bild.ausschnitt, bild.masse.breite, bild.masse.hoehe) ? (
              <Hinweis>{t("zuschnitt.hinweisGewaehlt")}</Hinweis>
            ) : null}
          </section>
        ) : null}

        {/* Nur solange kein Bild da ist. Danach steht „Anderes Bild" oben, und
            derselbe Knopf zweimal auf einer Seite macht nur ratlos. */}
        {bild || laedt ? null : (
          <section className="flex flex-col gap-4">
            <h2 className="text-[1.3rem] font-bold">{t("bild.eigenesFoto")}</h2>
            <p className="max-w-[60ch] text-[1.05rem] text-gedaempft">{t("bild.eigenesFotoText")}</p>
            <Knopf art="haupt" gross onClick={explorerOeffnen}>
              {t("bild.fotoWaehlen")}
            </Knopf>
          </section>
        )}
      </div>
    </Seite>
  );

}

/**
 * Die Seite auf Vollbild stellen, damit der Dateidialog des Geräts vor einer
 * ganzen Seite steht und nicht vor einem kleinen Fensterausschnitt.
 *
 * Best effort: Browser dürfen das ablehnen (etwa wenn schon Vollbild ist oder
 * die Einstellung es verbietet). Dann wird eben nichts größer – das Bild
 * aussuchen geht trotzdem, deshalb gibt es hier auch keine Fehlermeldung.
 */
async function vollbild() {
  if (typeof document === "undefined") return;
  const seite = document.documentElement;
  if (document.fullscreenElement || typeof seite.requestFullscreen !== "function") return;
  try {
    await seite.requestFullscreen();
  } catch {
    // Kein Vollbild – kein Problem.
  }
}

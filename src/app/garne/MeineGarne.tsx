"use client";

import { useEffect, useRef, useState } from "react";
import { Seite } from "@/components/Seite";
import { Knopf, KnopfLink } from "@/components/Knopf";
import { Hinweis } from "@/components/Hinweis";
import { Dialog } from "@/components/Dialog";
import { Garnwahl } from "@/components/Garnwahl";
import {
  garneLaden,
  vorratAufnehmen,
  vorratEntfernen,
  vorratAlleAufnehmen,
  vorratLeeren,
  type GarnMitVorrat,
} from "@/lib/speicher/garne";
import { useSprache } from "@/lib/sprache/SprachProvider";
import { useMeldungen } from "@/components/Meldungen";

/**
 * Der eigene Garnvorrat: welche Garne die Nutzerin zu Hause hat.
 *
 * Die Liste steht **an einer Stelle**. Früher gab es oben noch einmal alles
 * Angekreuzte als eigene Liste; beim Antippen wuchs die obere Liste und schob
 * die untere weg, sodass unter dem Finger plötzlich eine andere Farbe lag.
 * Jetzt ändert ein Antippen nur die Karte selbst – nichts springt. Wer sehen
 * will, was schon eingetragen ist, schaltet auf „nur meine Garne zeigen“.
 */
export function MeineGarne() {
  const [garne, setGarne] = useState<GarnMitVorrat[]>([]);
  const [geladen, setGeladen] = useState(false);
  const [gingSchief, setGingSchief] = useState(false);
  const { t, zahl } = useSprache();
  const { melden } = useMeldungen();
  const [nurMeine, setNurMeine] = useState(false);
  const [leerenFragen, setLeerenFragen] = useState(false);
  const [arbeitet, setArbeitet] = useState(false);

  // Geladen wird genau einmal beim Öffnen. Damit der Fehlerfall trotzdem die
  // heutige Sprache erwischt, geht er über einen Ref und nicht über die
  // Abhängigkeiten des Effekts.
  const meldenRef = useRef<() => void>(() => {});
  useEffect(() => {
    meldenRef.current = () => melden(t("garne.fehlerLaden"), "fehler");
  }, [melden, t]);

  useEffect(() => {
    let abgebrochen = false;
    garneLaden()
      .then((liste) => {
        if (!abgebrochen) {
          setGarne(liste);
          setGingSchief(false);
        }
      })
      .catch(() => {
        if (!abgebrochen) {
          setGingSchief(true);
          meldenRef.current();
        }
      })
      .finally(() => {
        if (!abgebrochen) setGeladen(true);
      });
    return () => {
      abgebrochen = true;
    };
  }, []);

  async function umschalten(garn: GarnMitVorrat) {
    const neu = !garn.imVorrat;
    // Sofort umschalten, damit sich das Antippen nicht zäh anfühlt.
    setGarne((liste) => liste.map((g) => (g.id === garn.id ? { ...g, imVorrat: neu } : g)));
    const geklappt = neu ? await vorratAufnehmen(garn.id) : await vorratEntfernen(garn.id);
    if (!geklappt) {
      setGarne((liste) => liste.map((g) => (g.id === garn.id ? { ...g, imVorrat: !neu } : g)));
      melden(t("garne.fehlerAendern"), "fehler");
    }
  }

  async function alleAufnehmen() {
    setArbeitet(true);
    const vorher = garne;
    setGarne((liste) => liste.map((g) => ({ ...g, imVorrat: true })));
    const geklappt = await vorratAlleAufnehmen(garne.map((g) => g.id));
    if (!geklappt) {
      setGarne(vorher);
      melden(t("garne.fehlerAendern"), "fehler");
    }
    setArbeitet(false);
  }

  async function alleEntfernen() {
    setLeerenFragen(false);
    setArbeitet(true);
    const vorher = garne;
    setGarne((liste) => liste.map((g) => ({ ...g, imVorrat: false })));
    const geklappt = await vorratLeeren();
    if (!geklappt) {
      setGarne(vorher);
      melden(t("garne.fehlerAendern"), "fehler");
    }
    setArbeitet(false);
  }

  const meine = garne.filter((g) => g.imVorrat);
  const gezeigt = nurMeine ? meine : garne;
  const alleDrin = garne.length > 0 && meine.length === garne.length;

  return (
    <Seite
      weit
      titel={t("garne.titel")}
      erklaerung={t("garne.erklaerung")}
      fuss={
        <>
          <KnopfLink art="neben" href="/schritt/muster">
            {t("garne.zurueckMuster")}
          </KnopfLink>
          <span className="text-[1.1rem] font-semibold max-sm:hidden">
            {meine.length === 0
              ? t("garne.keinsEingetragen")
              : t("garne.eingetragen", { anzahl: zahl(meine.length) })}
          </span>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-4">
          <h2 className="text-[1.4rem] font-bold">{t("garne.hinzufuegen")}</h2>

          {!geladen ? (
            <p className="text-[1.05rem] text-gedaempft">{t("garne.wirdGeholt")}</p>
          ) : gingSchief ? (
            <Hinweis art="fehler">{t("garne.fehlerLaden")}</Hinweis>
          ) : garne.length === 0 ? (
            <Hinweis>{t("garne.listeLeer")}</Hinweis>
          ) : (
            <>
              <p className="max-w-[70ch] text-[1.05rem]">{t("garne.antippenText")}</p>

              {/* Alles auf einmal – für alle, die die ganze Garnkarte haben. */}
              <div className="flex flex-wrap items-center gap-3">
                <Knopf
                  art="neben"
                  disabled={arbeitet || alleDrin}
                  onClick={alleAufnehmen}
                >
                  {t("garne.alleEintragen", { anzahl: zahl(garne.length) })}
                </Knopf>
                {meine.length > 0 ? (
                  <Knopf art="neben" disabled={arbeitet} onClick={() => setLeerenFragen(true)}>
                    {t("garne.alleEntfernen")}
                  </Knopf>
                ) : null}
                {meine.length > 0 ? (
                  <Knopf
                    art="neben"
                    aria-pressed={nurMeine}
                    onClick={() => setNurMeine((n) => !n)}
                    className={nurMeine ? "border-hauptaktion bg-gewaehlt hover:bg-gewaehlt-tief" : ""}
                  >
                    {nurMeine
                      ? t("garne.alleZeigen", { anzahl: zahl(garne.length) })
                      : t("garne.nurMeineZeigen", { anzahl: zahl(meine.length) })}
                  </Knopf>
                ) : null}
              </div>

              {gezeigt.length === 0 ? (
                <Hinweis>{t("garne.keinsEingetragen")}</Hinweis>
              ) : (
                <Garnwahl
                  garne={gezeigt}
                  markiert={(g) => g.imVorrat}
                  markierungText={t("garne.habeIch")}
                  onWaehlen={umschalten}
                  hoehe="max-h-none"
                />
              )}
            </>
          )}
        </section>
      </div>

      <Dialog
        offen={leerenFragen}
        titel={t("garne.alleEntfernenFrage")}
        text={t("garne.alleEntfernenText", { anzahl: zahl(meine.length) })}
        bestaetigenText={t("garne.alleEntfernenJa")}
        bestaetigenArt="gefahr"
        abbrechenText={t("allgemein.abbrechen")}
        onBestaetigen={alleEntfernen}
        onAbbrechen={() => setLeerenFragen(false)}
      />
    </Seite>
  );
}

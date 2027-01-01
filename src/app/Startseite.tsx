"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Kopfzeile } from "@/components/Kopfzeile";
import { Seite } from "@/components/Seite";
import { Knopf, KnopfLink, Kurztext } from "@/components/Knopf";
import { FotoKnopf } from "@/components/FotoKnopf";
import { Hinweis } from "@/components/Hinweis";
import { MusterLoeschen } from "@/components/Musterbild";
import { useMeldungen } from "@/components/Meldungen";
import { Vergleich } from "@/components/Vergleich";
import { Sicherungszeichen } from "@/components/Sicherungszeichen";
import { projektLoeschen, projektOeffnen, projekteLaden, type Projektuebersicht } from "@/lib/speicher/projekte";
import { zeitpunktText } from "@/lib/speicher/staende";
import { useAbgleich } from "@/lib/ferne/AbgleichProvider";
import { useSprache } from "@/lib/sprache/SprachProvider";

/**
 * Die Startseite: woran zuletzt gearbeitet wurde.
 * ---------------------------------------------------------------------------
 *
 * Vorher fing die App immer mit „Bild aussuchen" an. Für den ersten Besuch
 * ist das richtig, für jeden weiteren nicht: die Nutzerin kommt zurück, um
 * an dem Muster von gestern weiterzumachen, und musste dafür das Foto noch
 * einmal auf der Festplatte suchen.
 *
 * Jetzt steht hier, was da ist: das hochgeladene Bild, wann zuletzt daran
 * gearbeitet wurde und die letzten Stände als Bildchen. Ein Tipp auf eines
 * davon öffnet genau diesen Stand.
 *
 * Wer noch nichts hat, sieht nur den grünen Knopf – und für den ist der Weg
 * derselbe wie vorher.
 */
export function Startseite() {
  const { t, zahl } = useSprache();
  const { zustand: abgleich, jetztSichern } = useAbgleich();
  const { melden } = useMeldungen();
  const router = useRouter();
  const [projekte, setProjekte] = useState<Projektuebersicht[] | null>(null);
  const [oeffnetGerade, setOeffnetGerade] = useState<string | null>(null);
  const [vergleich, setVergleich] = useState<string | null>(null);
  const [zumLoeschen, setZumLoeschen] = useState<Projektuebersicht | null>(null);

  const zeit = (iso: string) => zeitpunktText(iso, t);

  const neuLaden = useCallback(() => {
    projekteLaden()
      .then(setProjekte)
      .catch(() => setProjekte([]));
  }, []);

  useEffect(() => {
    neuLaden();
    // Beim ersten Start auf einem neuen Gerät kommen die Muster erst nach und
    // nach aus der Sicherung an. `zuletzt` springt bei jedem Stück – dann
    // steht die Liste kurz darauf von selbst da, ohne dass jemand die Seite
    // neu laden muss.
  }, [neuLaden, abgleich.zuletzt]);

  async function oeffnen(projektId: string, standId?: string) {
    setOeffnetGerade(projektId);
    const geklappt = await projektOeffnen(projektId, standId);
    if (geklappt) {
      router.push("/schritt/muster");
      return;
    }
    setOeffnetGerade(null);
    melden(t("verwalten.fehlerOeffnen"), "fehler");
  }

  async function loeschen() {
    if (!zumLoeschen) return;
    const weg = await projektLoeschen(zumLoeschen.id);
    if (!weg) melden(t("verwalten.fehlerLoeschen"), "fehler");
    setZumLoeschen(null);
    neuLaden();
    // Gelöscht heißt gelöscht: das gehört sofort auch aus der Sicherung
    // heraus und nicht erst beim nächsten Durchgang.
    jetztSichern();
  }

  return (
    <>
      <Kopfzeile />
      <main className="flex min-h-0 flex-1 flex-col overflow-auto">
        <Seite
          titel={t("start.titel")}
          erklaerung={t("start.erklaerung")}
          erklaerungNurBreit
          weit
          kopfEnde={<Sicherungszeichen />}
          fuss={
            <>
              <span className="text-[1.05rem] text-gedaempft max-sm:hidden">{t("start.fussHinweis")}</span>
              {/* Ein Muster muss nicht aus einem Foto entstehen: wer ein
                  Alphabet oder eine Bordüre sticken will, fängt mit leerem
                  Stoff an und setzt seine Motive selbst. */}
              <KnopfLink art="neben" href="/kanwa" className="max-sm:hidden">
                {t("start.leereKanwa")}
              </KnopfLink>
              <FotoKnopf gross />
            </>
          }
        >
          {projekte === null ? (
            <p className="text-[1.05rem] text-gedaempft">{t("start.wirdGeholt")}</p>
          ) : projekte.length === 0 ? (
            <Hinweis>{t("start.nochNichts")}</Hinweis>
          ) : (
            <section className="flex flex-col gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-[1.3rem] font-bold">{t("start.zuletzt")}</h2>
                {/* Hier stehen nur die zuletzt angefassten Muster. Wer
                    aufräumen, suchen oder umbenennen will, geht weiter in die
                    Verwaltung. */}
                <Link href="/wzory" className="text-[1.05rem] font-semibold underline max-sm:hidden">
                  {t("start.alleVerwalten")}
                </Link>
              </div>
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {projekte.map((projekt) => (
                  <li
                    key={projekt.id}
                    className="flex flex-col gap-3 rounded-xl border border-linie bg-white p-4"
                  >
                    <button
                      type="button"
                      onClick={() => oeffnen(projekt.id)}
                      disabled={oeffnetGerade !== null}
                      className="flex min-h-[56px] items-start gap-4 rounded-lg text-left hover:bg-hinweis disabled:opacity-60"
                    >
                      {projekt.bildUrl ? (
                        <Image
                          src={projekt.bildUrl}
                          alt=""
                          width={120}
                          height={120}
                          unoptimized
                          className="h-[110px] w-[110px] shrink-0 rounded-lg border border-linie bg-hinweis object-cover"
                        />
                      ) : projekt.aktuell?.vorschauUrl ? (
                        // Ohne Foto steht hier das Muster selbst, wie es
                        // zuletzt aussah.
                        <Image
                          src={projekt.aktuell.vorschauUrl}
                          alt=""
                          width={120}
                          height={120}
                          unoptimized
                          className="raster h-[110px] w-[110px] shrink-0 rounded-lg border border-linie bg-hinweis object-contain"
                        />
                      ) : (
                        <span className="flex h-[110px] w-[110px] shrink-0 items-center justify-center rounded-lg border border-linie bg-hinweis text-[0.9rem] text-gedaempft">
                          {t("start.ohneBild")}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-[1.1rem] font-bold [overflow-wrap:anywhere]">
                          {projekt.name || t("start.ohneNamen")}
                        </span>
                        <span className="mt-1 block text-[1rem] text-gedaempft">
                          {zeit(projekt.zuletztAm)}
                        </span>
                        <span className="mt-1 block text-[1rem] text-gedaempft">
                          {projekt.staendeAnzahl === 1
                            ? t("start.standEiner")
                            : t("start.staende", { anzahl: zahl(projekt.staendeAnzahl) })}
                        </span>
                      </span>
                    </button>

                    {/* Eine einzige Fassung zeigt auf dem Handy nur noch einmal
                        dasselbe Bild – dort bleibt sie weg. */}
                    {projekt.staende.length > 0 ? (
                      <ul
                        className={`gap-2 ${projekt.staendeAnzahl > 1 ? "flex" : "hidden sm:flex"} overflow-x-auto pb-1`}
                      >
                        {projekt.staende.map((stand) => (
                          <li key={stand.id} className="shrink-0">
                            <button
                              type="button"
                              onClick={() => oeffnen(projekt.id, stand.id)}
                              disabled={oeffnetGerade !== null}
                              title={zeit(stand.angelegtAm)}
                              className="flex min-h-[56px] w-[92px] flex-col items-center gap-1 rounded-lg border border-linie bg-white p-1 hover:bg-hinweis disabled:opacity-60"
                            >
                              {stand.vorschauUrl ? (
                                <Image
                                  src={stand.vorschauUrl}
                                  alt=""
                                  width={84}
                                  height={64}
                                  unoptimized
                                  className="raster h-[64px] w-[84px] rounded border border-linie bg-hinweis object-contain"
                                />
                              ) : (
                                <span className="h-[64px] w-[84px] rounded border border-linie bg-hinweis" />
                              )}
                              <span className="text-[0.8rem] leading-tight text-gedaempft">
                                {t("start.farben", { anzahl: zahl(stand.farben) })}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <div className="flex flex-wrap gap-2 max-sm:flex-nowrap max-sm:[&>button]:px-3">
                      <Knopf klein className="max-sm:flex-1" onClick={() => oeffnen(projekt.id)} disabled={oeffnetGerade !== null}>
                        {oeffnetGerade === projekt.id ? t("allgemein.wirdGeholt") : t("start.oeffnen")}
                      </Knopf>
                      <Knopf
                        klein
                        onClick={() => setVergleich(projekt.id)}
                        disabled={projekt.staendeAnzahl === 0}
                        className={projekt.staendeAnzahl > 1 ? "max-sm:flex-1" : "max-sm:hidden"}
                      >
                        <Kurztext kurz={t("start.vergleichenKurz")}>{t("start.vergleichen")}</Kurztext>
                      </Knopf>
                      <Knopf art="still" klein onClick={() => setZumLoeschen(projekt)}>
                        {t("start.loeschen")}
                      </Knopf>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* Auf dem Handy gehört die Fußleiste allein dem Foto; die leere
              Kanwa steht dort am Ende der Liste. */}
          <div className="mt-6 pb-4 sm:hidden">
            <KnopfLink art="neben" href="/kanwa" className="w-full">
              {t("start.leereKanwa")}
            </KnopfLink>
          </div>
        </Seite>
      </main>

      <Vergleich
        musterId={vergleich}
        offen={vergleich !== null}
        onSchliessen={() => setVergleich(null)}
        onGeloescht={() => {
          neuLaden();
          jetztSichern();
        }}
      />

      <MusterLoeschen
        projekt={zumLoeschen}
        onLoeschen={loeschen}
        onAbbrechen={() => setZumLoeschen(null)}
      />
    </>
  );
}

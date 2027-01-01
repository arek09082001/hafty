"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Seite } from "@/components/Seite";
import { Abschnitt } from "@/components/Abschnitt";
import { Knopf, KnopfLink, Kurztext } from "@/components/Knopf";
import { Hinweis } from "@/components/Hinweis";
import { Legende } from "@/components/Legende";
import { Zahlenwahl } from "@/components/Zahlenwahl";
import { Rasteransicht, useZoom } from "@/components/Rasteransicht";
import { useMuster } from "@/lib/zustand/MusterProvider";
import { cmText, sticheInCm } from "@/lib/muster/typen";
import { freieFelder, paletteNachzaehlen } from "@/lib/muster/raster";
import { Druckbereich } from "@/components/Druckbereich";
import {
  BLATT_BREITE,
  BLATT_HOEHE,
  bereichPalette,
  bereichsdruck,
  blaetterVon,
  blattanzahl,
  musterAlsPdf,
  quadratMillimeter,
  seitenzahl,
  type Rechteck,
} from "@/lib/druck/pdf";
import {
  MAX_QUADRATE,
  MIN_QUADRATE,
  QUADRATGROESSEN,
  quadrateLaden,
  quadrateMerken,
} from "@/lib/druck/quadratgroesse";
import { gedrucktMerken, nochNichtGedruckt } from "@/lib/druck/gedruckte-farben";
import { garnlaengeMeter, meterText } from "@/lib/druck/garnverbrauch";
import { useSprache } from "@/lib/sprache/SprachProvider";
import { useMeldungen } from "@/components/Meldungen";
import type { Textschluessel } from "@/lib/sprache/texte";

/**
 * „rosen.jpg" wird zu „rosen". Nur Endungen von Bildern fallen weg: ein selbst
 * vergebener Name wie „Róże 2.0" bleibt, wie er ist.
 */
function ohneDateiendung(name: string): string {
  return name.replace(/\.(jpe?g|jfif|png|webp|gif|bmp|heic|heif|avif|tiff?|svg)$/i, "").trim();
}

/** So viele Stiche kommen um ein Motiv herum mit – zum Anlegen am Stoff. */
const MOTIV_RAND = 5;

export function MusterDrucken() {
  const { bereit, muster, raster, einstellungen, musterName, musterId, platzierungen } =
    useMuster();
  const [laeuft, setLaeuft] = useState(false);
  const [fortschritt, setFortschritt] = useState<{
    text: Textschluessel;
    anteil: number;
    werte?: Record<string, string>;
  } | null>(null);
  const { t, zahl, landeskennung } = useSprache();
  const { melden } = useMeldungen();
  const [datei, setDatei] = useState<{ url: string; name: string; offen: boolean } | null>(null);
  // Darf schon beim ersten Zeichnen aus dem Browserspeicher kommen: solange
  // `bereit` nicht steht, ist von der Anzahl nichts zu sehen.
  const [quadrate, setQuadrate] = useState(quadrateLaden);
  /**
   * Nur ein Stück drucken: der gewählte Bereich, oder `null` für das ganze
   * Muster. Nach einer kleinen Änderung will niemand zwanzig Blätter neu.
   */
  const [bereich, setBereich] = useState<Rechteck | null>(null);
  /**
   * Die Garnliste zum Bereich: `null` heißt, die App entscheidet – sie kommt
   * mit, sobald eine Farbe noch auf keiner gedruckten Liste steht.
   */
  const [listenwunsch, setListenwunsch] = useState<boolean | null>(null);
  const zoom = useZoom(4);
  const flaeche = useRef<HTMLDivElement>(null);
  const eingepasst = useRef(false);

  const { einpassen } = zoom;
  useEffect(() => {
    if (eingepasst.current || !muster || !flaeche.current) return;
    eingepasst.current = true;
    // Der Innenabstand der Fläche (links, rechts und unten je 30) und die
    // Ränder des Bildes gehen ab – sonst wäre die rechte Kante abgeschnitten.
    einpassen(
      flaeche.current.clientWidth - 64,
      flaeche.current.clientHeight - 34,
      muster.breite,
      muster.hoehe,
    );
  }, [muster, einpassen]);

  // Die Adresse der Datei wird beim Verlassen der Seite **nicht** freigegeben:
  // im anderen Fenster steht das PDF womöglich noch offen, und dort liefe
  // „Speichern" oder „Drucken" dann ins Leere. Der Browser räumt sie auf,
  // sobald die App geschlossen wird.

  if (!bereit) {
    return (
      <Seite titel={t("druck.titel")}>
        <p className="text-[1.05rem] text-gedaempft">{t("allgemein.wirdGeholt")}</p>
      </Seite>
    );
  }

  if (!muster || !raster) {
    return (
      <Seite
        titel={t("druck.titel")}
        erklaerung={t("editor.keinMuster")}
        fuss={
          <KnopfLink art="haupt" gross href="/schritt/bild">
            {t("einst.zurueckBildAussuchen")}
          </KnopfLink>
        }
      >
        <Hinweis>{t("editor.keinMusterText")}</Hinweis>
      </Seite>
    );
  }

  const breiteCm = sticheInCm(muster.breite, einstellungen.stoffzaehlung);
  const hoeheCm = sticheInCm(muster.hoehe, einstellungen.stoffzaehlung);
  const blaetter = blattanzahl(muster.breite, muster.hoehe, quadrate);
  // Passt das Muster selbst mit den größten Quadraten auf ein Blatt, gibt es
  // nichts zu wählen: sie werden dann ohnehin so groß wie möglich.
  const immerEinBlatt = blattanzahl(muster.breite, muster.hoehe, MIN_QUADRATE) === 1;

  // Gezählt wird das, was jetzt im Muster steht, und nicht das, was beim
  // Erzeugen herauskam: von Hand gemalte Stiche und freigestellte Motive
  // ändern beides. Auf dieser Seite steht die Einkaufsliste – hier darf
  // keine Zahl von gestern stehen.
  const paletteJetzt = paletteNachzaehlen(muster.palette, raster);
  const paletteGebraucht = paletteJetzt.filter((e) => e.stiche > 0);
  const freieStellen = freieFelder(raster);
  const gesamtStiche = paletteJetzt.reduce((s, e) => s + e.stiche, 0);
  const gesamtGarn = paletteJetzt.reduce(
    (s, e) => s + garnlaengeMeter(e.stiche, einstellungen.stoffzaehlung),
    0,
  );

  const alleBlaetter = blaetterVon(muster.breite, muster.hoehe, quadrate);
  /** Die eingesetzten Motive, das jüngste zuerst: darum geht es meistens. */
  const motive = [...platzierungen].reverse().map((p, i, alle) => {
    const name = p.name ?? t("editor.motivAngefasstTitel");
    const gleiche = alle.filter((q) => q.name === p.name);
    return {
      id: p.id,
      // Zweimal dieselbe Blume: dann hilft eine Nummer beim Unterscheiden.
      name: gleiche.length > 1 ? `${name} ${gleiche.length - gleiche.indexOf(p)}` : name,
      bereich: {
        x0: Math.max(0, p.x0 - MOTIV_RAND),
        y0: Math.max(0, p.y0 - MOTIV_RAND),
        x1: Math.min(muster.breite, p.x1 + 1 + MOTIV_RAND),
        y1: Math.min(muster.hoehe, p.y1 + 1 + MOTIV_RAND),
      },
    };
  });
  const bereichDruck = bereich
    ? bereichsdruck(muster.breite, muster.hoehe, quadrate, bereich)
    : { blaetter: [], mm: 0 };
  const blattGewaehlt = bereich
    ? alleBlaetter.find((b) => gleicherBereich(b, bereich))
    : undefined;

  const garneGezeigt = bereich
    ? bereichPalette(paletteGebraucht, raster, muster.breite, bereich)
    : paletteGebraucht;

  const neueFarben = bereich ? nochNichtGedruckt(musterId, garneGezeigt).length : 0;
  const mitGarnliste = listenwunsch ?? neueFarben > 0;

  function bereichWaehlen(neu: Rechteck | null) {
    // Wer das Farbblatt verlangt hat, behält es beim Zurechtziehen. Ein „ohne"
    // gilt dagegen nur für den Bereich, für den es gesagt wurde.
    if (!neu || !listenwunsch) setListenwunsch(null);
    setBereich(neu);
    // Die fertige Datei zeigt noch das vorige.
    setDatei(null);
  }

  function quadrateWaehlen(neu: number) {
    if (neu === quadrate) return;
    setQuadrate(neu);
    quadrateMerken(neu);
    // Die fertige Datei hat noch die alte Aufteilung – sie darf nicht mehr
    // angeboten werden.
    setDatei(null);
  }

  async function drucken() {
    if (!muster || !raster) return;
    setLaeuft(true);
    setFortschritt({ text: "arbeit.vorbereiten", anteil: 0.02 });

    try {
      const titel = ohneDateiendung(musterName ?? "") || t("druck.meinMuster");
      const blob = await musterAlsPdf({
        name: titel,
        breite: muster.breite,
        hoehe: muster.hoehe,
        raster,
        palette: paletteGebraucht,
        stoffzaehlung: einstellungen.stoffzaehlung,
        quadrate,
        bereich: bereich ?? undefined,
        mitGarnliste,
        t,
        zahl,
        landeskennung,
        melden: (text, anteil, werte) => setFortschritt({ text, anteil, werte }),
      });

      if (!bereich || mitGarnliste) gedrucktMerken(musterId, garneGezeigt, !bereich);

      const url = URL.createObjectURL(blob);
      const dateiname = titel.replace(/[^\wäöüÄÖÜßąćęłńóśźżĄĆĘŁŃÓŚŹŻ. -]/g, "").trim();

      // Das Fenster zum Drucken öffnet sich von selbst – so muss die
      // Nutzerin die Datei nicht erst suchen. Manche Browser halten es auf;
      // dann steht hier nicht, es sei aufgegangen. (Ohne „noopener", denn
      // damit käme immer `null` zurück. Geöffnet wird nur die eigene Datei.)
      const fenster = window.open(url, "_blank");
      setDatei({
        url,
        name: `${dateiname || t("druck.meinMuster")}.pdf`,
        offen: fenster !== null,
      });
    } catch {
      melden(t("druck.fehler"), "fehler");
    } finally {
      setLaeuft(false);
      setFortschritt(null);
    }
  }

  return (
    <Seite
      dicht
      titel={t("druck.titel")}
      kopfEnde={
        <p className="text-[1.05rem] text-gedaempft">
          {t("editor.masse", {
            breite: String(muster.breite),
            hoehe: String(muster.hoehe),
            cmBreite: cmText(breiteCm, landeskennung),
            cmHoehe: cmText(hoeheCm, landeskennung),
            zaehlung: String(einstellungen.stoffzaehlung),
          })}
        </p>
      }
      fuss={
        <>
          <KnopfLink art="neben" href="/schritt/muster">
            <Kurztext kurz={t("allgemein.zurueck")}>{t("druck.zurueckMuster")}</Kurztext>
          </KnopfLink>
          <Knopf art="haupt" gross onClick={drucken} disabled={laeuft}>
            {t(laeuft ? "druck.wirdVorbereitet" : bereich ? "druck.knopfFragment" : "druck.knopf")}
          </Knopf>
        </>
      }
    >
      {/* Derselbe Aufbau wie beim Bearbeiten: links die Arbeitsfläche mit dem
          Muster, rechts eine Spalte mit Abschnitten, getrennt durch eine
          Haarlinie. Wer von Schritt 3 herkommt, findet sich sofort zurecht. */}
      <div className="flex h-full min-h-0 flex-col overflow-y-auto border-t border-linie lg:grid lg:grid-cols-[minmax(0,1fr)_440px] lg:overflow-hidden">
        <section className="flex min-h-0 shrink-0 flex-col lg:shrink">
          <p className="shrink-0 px-6 py-3 text-[1.05rem] font-semibold">
            {bereich
              ? t("druck.fragmentWaehlen", {
                  breite: String(bereich.x1 - bereich.x0),
                  hoehe: String(bereich.y1 - bereich.y0),
                  anzahl: zahl(bereichDruck.blaetter.length),
                })
              : t("druck.soSiehtAus")}
          </p>
          <div
            ref={flaeche}
            className="grid h-[46vh] min-h-0 shrink-0 place-items-center overflow-auto px-6 pb-6 lg:h-auto lg:flex-1 lg:shrink"
          >
            <div className="relative w-fit border border-linie bg-white shadow-[0_2px_12px_rgba(0,0,0,0.10)]">
              <Rasteransicht
                breite={muster.breite}
                hoehe={muster.hoehe}
                raster={raster}
                palette={paletteJetzt}
                zoom={zoom.zoom}
                mitLinien={false}
                beschriftung={t("druck.vorschauBeschriftung")}
              />
              {bereich ? (
                <Druckbereich
                  breite={muster.breite}
                  hoehe={muster.hoehe}
                  zoom={zoom.zoom}
                  blaetter={alleBlaetter}
                  teile={bereichDruck.blaetter}
                  bereich={bereich}
                  gesperrt={laeuft}
                  onWaehlen={bereichWaehlen}
                />
              ) : null}
            </div>
          </div>
        </section>

        {/* Schmal rollt die ganze Seite; dürfte die Spalte dort schrumpfen, bliebe
            von ihr nichts übrig. */}
        <aside className="flex shrink-0 flex-col border-t border-linie bg-white lg:min-h-0 lg:shrink lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <Abschnitt titel={t("druck.wasDrucken")}>
            <div className="grid grid-cols-2 gap-2">
              <Wahlknopf gewaehlt={!bereich} gesperrt={laeuft} onClick={() => bereichWaehlen(null)}>
                {t("druck.ganzesMuster")}
              </Wahlknopf>
              <Wahlknopf
                gewaehlt={bereich !== null}
                gesperrt={laeuft}
                onClick={() => {
                  if (!bereich) bereichWaehlen(motive[0]?.bereich ?? ohneNummer(alleBlaetter[0]));
                }}
              >
                {t("druck.nurFragment")}
              </Wahlknopf>
            </div>
          </Abschnitt>

          {bereich ? (
            <>
              <Abschnitt titel={t("druck.fragmentTitel")} hinweis={t("druck.fragmentHinweis")}>
                {motive.length > 0 ? (
                  <>
                    <p className="mb-2 text-[1.05rem] font-semibold">{t("druck.fragmentMotive")}</p>
                    <div className="grid max-h-[220px] grid-cols-2 gap-2 overflow-y-auto">
                      {motive.map((motiv) => (
                        <Wahlknopf
                          key={motiv.id}
                          gewaehlt={gleicherBereich(motiv.bereich, bereich)}
                          gesperrt={laeuft}
                          onClick={() => bereichWaehlen(motiv.bereich)}
                        >
                          {motiv.name}
                        </Wahlknopf>
                      ))}
                    </div>
                  </>
                ) : null}
                <p aria-live="polite" className="mt-3 min-h-[5.6rem] text-[1.05rem]">
                  {t("druck.fragmentErgebnis", {
                    breite: String(bereich.x1 - bereich.x0),
                    hoehe: String(bereich.y1 - bereich.y0),
                    anzahl: zahl(bereichDruck.blaetter.length),
                    mm: bereichDruck.mm.toLocaleString(landeskennung, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }),
                  })}
                </p>
                {blattGewaehlt && alleBlaetter.length > 1 ? (
                  <p className="mt-2 text-[1rem] text-gedaempft">
                    {t("druck.fragmentKartka", {
                      spalte: String(blattGewaehlt.spalte + 1),
                      reihe: String(blattGewaehlt.reihe + 1),
                    })}
                  </p>
                ) : null}
                <div className="mt-3">
                  <Knopf
                    art="neben"
                    disabled={laeuft || bereichDruck.blaetter.length === 1}
                    onClick={() => bereichWaehlen(aufEinBlatt(bereich))}
                  >
                    {t(
                      bereichDruck.blaetter.length === 1
                        ? "druck.fragmentPasst"
                        : "druck.fragmentPassend",
                    )}
                  </Knopf>
                  <p className="mt-2 text-[1rem] text-gedaempft">
                    {t("druck.fragmentHoechstens", {
                      breite: String(BLATT_BREITE),
                      hoehe: String(BLATT_HOEHE),
                    })}
                  </p>
                </div>
                <div className="mt-6 flex flex-col gap-6">
                  <Zahlenwahl
                    beschriftung={t("druck.fragmentBreite")}
                    wert={bereich.x1 - bereich.x0}
                    min={1}
                    max={muster.breite}
                    gesperrt={laeuft}
                    onAendern={(neu) => {
                      const x0 = Math.min(bereich.x0, muster.breite - neu);
                      bereichWaehlen({ ...bereich, x0, x1: x0 + neu });
                    }}
                  />
                  <Zahlenwahl
                    beschriftung={t("druck.fragmentHoehe")}
                    wert={bereich.y1 - bereich.y0}
                    min={1}
                    max={muster.hoehe}
                    gesperrt={laeuft}
                    onAendern={(neu) => {
                      const y0 = Math.min(bereich.y0, muster.hoehe - neu);
                      bereichWaehlen({ ...bereich, y0, y1: y0 + neu });
                    }}
                  />
                </div>
              </Abschnitt>

              <Abschnitt>
                <label className="flex min-h-[56px] cursor-pointer items-center gap-4 text-[1.05rem] font-semibold">
                  <input
                    type="checkbox"
                    checked={mitGarnliste}
                    disabled={laeuft}
                    onChange={(e) => {
                      setListenwunsch(e.target.checked);
                      setDatei(null);
                    }}
                    className="h-7 w-7 shrink-0 accent-hauptaktion"
                  />
                  {t("druck.fragmentMitNici")}
                </label>
                {neueFarben > 0 ? (
                  <p className="mt-1 text-[1rem] text-gedaempft">
                    {t("druck.fragmentNeueFarben", { anzahl: zahl(neueFarben) })}
                  </p>
                ) : null}
              </Abschnitt>
            </>
          ) : null}

          {/* Steht zuoberst: die Meldungen darunter kommen und gehen, und die
              Knöpfe sollen dabei nicht unter dem Finger wegrutschen. */}
          {bereich ? null : (
            <Abschnitt
              titel={t("druck.quadratTitel")}
              hinweis={t(immerEinBlatt ? "druck.quadratEinBlatt" : "druck.quadratHinweis")}
            >
              {immerEinBlatt ? null : (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {QUADRATGROESSEN.map(({ quadrate: wert, titel }) => {
                      const gewaehlt = quadrate === wert;
                      const anzahl = zahl(blattanzahl(muster.breite, muster.hoehe, wert));
                      return (
                        <button
                          key={wert}
                          type="button"
                          onClick={() => quadrateWaehlen(wert)}
                          aria-pressed={gewaehlt}
                          disabled={laeuft}
                          className={`flex min-h-[72px] flex-col items-center justify-center rounded-xl border-2 px-2 py-2 text-center leading-tight disabled:cursor-not-allowed disabled:opacity-40 ${
                            gewaehlt
                              ? "border-hauptaktion bg-gewaehlt hover:bg-gewaehlt-tief"
                              : "border-linie bg-white hover:bg-hinweis"
                          }`}
                        >
                          <span className="text-[1.05rem] font-semibold">{t(titel)}</span>
                          <span className="mt-1 text-[1rem]">{t("druck.quadratKartki", { anzahl })}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-5">
                    <Zahlenwahl
                      beschriftung={t("druck.quadrateBreite")}
                      wert={quadrate}
                      min={MIN_QUADRATE}
                      max={MAX_QUADRATE}
                      onAendern={quadrateWaehlen}
                      gesperrt={laeuft}
                      hinweis={
                        // Auf einem einzigen Blatt wachsen die Quadrate über
                        // die eingestellte Größe hinaus.
                        blaetter === 1
                          ? t("druck.quadratEinBlatt")
                          : t("druck.quadrateErgebnis", {
                              mm: quadratMillimeter(quadrate).toLocaleString(landeskennung, {
                                minimumFractionDigits: 1,
                                maximumFractionDigits: 1,
                              }),
                              anzahl: zahl(blaetter),
                            })
                      }
                    />
                  </div>
                </>
              )}
            </Abschnitt>
          )}

          {laeuft && fortschritt ? (
            // Wie in Schritt 2: die Meldung wechselt im Sekundentakt und ist
            // verschieden lang – zwei Zeilen sind fest vorgesehen.
            <Abschnitt
              titel={
                <span className="flex min-h-[2.8rem] items-center">{t(fortschritt.text, fortschritt.werte)}</span>
              }
            >
              <div className="h-4 w-full overflow-hidden rounded-full bg-hinweis">
                <div
                  className="h-full bg-hauptaktion transition-[width] duration-300"
                  style={{ width: `${Math.round(fortschritt.anteil * 100)}%` }}
                />
              </div>
            </Abschnitt>
          ) : null}

          {datei ? (
            <Abschnitt hinweis={datei.offen ? t("druck.keinFenster") : undefined}>
              <Hinweis art="erfolg">
                {datei.offen ? t("druck.fertig") : t("druck.fertigOhneFenster")}
              </Hinweis>
              <a
                href={datei.url}
                download={datei.name}
                className="mt-3 inline-flex min-h-[56px] w-full items-center justify-center rounded-xl border-2 border-tinte bg-white px-6 py-3 text-[1.05rem] font-semibold hover:bg-hinweis"
              >
                {t("druck.sichern")}
              </a>
            </Abschnitt>
          ) : null}

          {bereich ? null : (
            <>
              <Abschnitt titel={t("druck.ausDrucker")} hinweis={t("druck.blaetterHinweis")}>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-[1.05rem]">
                  <li>{t("druck.seiteVorschau")}</li>
                  <li>{t("druck.seiteGarnliste")}</li>
                  <li>
                    {t("druck.seitenFarbe", {
                      anzahl: zahl(blaetter),
                      gesamt: zahl(
                        seitenzahl(
                          muster.breite,
                          muster.hoehe,
                          paletteGebraucht.length,
                          quadrate,
                        ),
                      ),
                    })}
                  </li>
                </ul>
              </Abschnitt>

              <Abschnitt titel={t("druck.brauchenSie")} hinweis={t("druck.stoffHinweis")}>
                <dl className="flex flex-col text-[1.05rem]">
                  <div className="flex justify-between gap-4 border-b border-linie py-2">
                    <dt>{t("druck.stoff")}</dt>
                    <dd className="text-right font-semibold">
                      {t("druck.stoffMasse", {
                        zaehlung: String(einstellungen.stoffzaehlung),
                        breite: cmText(breiteCm + 10, landeskennung),
                        hoehe: cmText(hoeheCm + 10, landeskennung),
                      })}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-linie py-2">
                    <dt>{t("druck.farben")}</dt>
                    <dd className="font-semibold">{paletteGebraucht.length}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-linie py-2">
                    <dt>{t("druck.stiche")}</dt>
                    <dd className="font-semibold">{zahl(gesamtStiche)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2">
                    <dt>{t("druck.garnZusammen")}</dt>
                    <dd className="font-semibold">
                      {t("druck.ungefaehr", { menge: meterText(gesamtGarn, landeskennung) })}
                    </dd>
                  </div>
                </dl>
              </Abschnitt>
            </>
          )}

          <Abschnitt titel={t(bereich ? "druck.fragmentNici" : "editor.ihreGarne", {
              anzahl: String(garneGezeigt.length),
            })}>
            {/* Nur Garne, die auch gebraucht werden: wer ein Motiv
                freigestellt hat, soll keine Farbe kaufen, die im Muster gar
                nicht mehr vorkommt. */}
            <Legende palette={garneGezeigt} stoffzaehlung={einstellungen.stoffzaehlung} />
            {freieStellen > 0 && !bereich ? (
              <p className="mt-3 text-[1rem] text-gedaempft">
                {t("editor.freieFelder", { anzahl: zahl(freieStellen) })}
              </p>
            ) : null}
          </Abschnitt>
        </aside>
      </div>
    </Seite>
  );
}

function gleicherBereich(a: Rechteck, b: Rechteck): boolean {
  return a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;
}

/** Um seine Mitte so weit verkleinert, dass alles auf ein Blatt passt. */
function aufEinBlatt(r: Rechteck): Rechteck {
  const breite = Math.min(BLATT_BREITE, r.x1 - r.x0);
  const hoehe = Math.min(BLATT_HOEHE, r.y1 - r.y0);
  const x0 = r.x0 + Math.floor((r.x1 - r.x0 - breite) / 2);
  const y0 = r.y0 + Math.floor((r.y1 - r.y0 - hoehe) / 2);
  return { x0, y0, x1: x0 + breite, y1: y0 + hoehe };
}

function ohneNummer({ x0, y0, x1, y1 }: Rechteck): Rechteck {
  return { x0, y0, x1, y1 };
}

function Wahlknopf({
  gewaehlt,
  gesperrt,
  onClick,
  children,
}: {
  gewaehlt: boolean;
  gesperrt: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={gewaehlt}
      disabled={gesperrt}
      className={`min-h-[56px] rounded-xl border-2 px-2 py-2 text-center text-[1.05rem] leading-tight font-semibold break-words disabled:cursor-not-allowed disabled:opacity-40 ${
        gewaehlt
          ? "border-hauptaktion bg-gewaehlt hover:bg-gewaehlt-tief"
          : "border-linie bg-white hover:bg-hinweis"
      }`}
    >
      {children}
    </button>
  );
}

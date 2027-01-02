"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "./Dialog";
import { Hinweis } from "./Hinweis";
import { Knopf } from "./Knopf";
import { Rasteransicht } from "./Rasteransicht";
import { fotoFehler } from "@/lib/foto";
import {
  aenderungBerechnen,
  bereichInProzent,
  bildEinlesen,
  musterAlsBild,
  KI_STUFEN,
  KI_STUFE_NORMAL,
  type Aenderung,
  type Vergleichsbild,
  type Vorlage,
} from "@/lib/muster/kibild";
import type { Auswahl } from "@/lib/muster/raster";
import type { Garn } from "@/lib/muster/typen";
import { useSprache } from "@/lib/sprache/SprachProvider";
import type { Textschluessel } from "@/lib/sprache/texte";

/**
 * Das ganze Muster an eine KI geben und die Änderungen zurückholen.
 *
 * Dasselbe Hin und Her wie bei `KiMotiv`, nur mit einem Bild: hinaus geht das
 * Muster samt Aufgabe, zurück kommt ein Bild. Bevor davon etwas im Muster
 * landet, ist es hier zu sehen – vorher und nachher, mit zwei Knöpfen für
 * „weniger" und „mehr" davon.
 */
export function KiBild({
  offen,
  vorlage,
  auswahl,
  garne,
  onFertig,
  onSchliessen,
}: {
  offen: boolean;
  vorlage: Vorlage;
  /** Nur hier soll sich etwas ändern; ohne Auswahl überall. */
  auswahl: Auswahl | null;
  garne: Garn[];
  onFertig: (aenderung: Aenderung) => void;
  onSchliessen: () => void;
}) {
  const { t, zahl } = useSprache();
  const [wunsch, setWunsch] = useState("");
  const [verschickt, setVerschickt] = useState<"geteilt" | "gespeichert" | null>(null);
  const [kopiert, setKopiert] = useState<boolean | null>(null);
  const [rechnet, setRechnet] = useState(false);
  const [fehler, setFehler] = useState<Textschluessel | null>(null);
  const [neues, setNeues] = useState<Vergleichsbild | null>(null);
  const [stufe, setStufe] = useState<number>(KI_STUFE_NORMAL);
  const [vorher, setVorher] = useState(false);
  const datei = useRef<HTMLInputElement>(null);

  /**
   * Das Bild liegt schon bereit, bevor getippt wird. Teilen und Kopieren
   * erlaubt der Browser nur unmittelbar nach einem Tipp; müsste das Bild erst
   * gezeichnet werden, wäre der Augenblick vorbei.
   */
  const [bild, setBild] = useState<File | null>(null);
  const { breite, hoehe, raster, palette } = vorlage;
  useEffect(() => {
    if (!offen) return;
    let abgebrochen = false;
    void musterAlsBild({ breite, hoehe, raster, palette }).then((blob) => {
      if (!abgebrochen && blob) setBild(new File([blob], "wzor.png", { type: "image/png" }));
    });
    return () => {
      abgebrochen = true;
    };
  }, [offen, breite, hoehe, raster, palette]);

  const bereich = auswahl && auswahl.anzahl > 0 ? auswahl : null;
  const aufgabe = t("kibild.aufgabe", {
    stelle: bereich
      ? t("kibild.aufgabeStelle", bereichInProzent(breite, hoehe, bereich))
      : t("kibild.aufgabeUeberall"),
    wunsch: wunsch.trim(),
  });

  const aenderung = useMemo(
    () =>
      neues
        ? aenderungBerechnen(
            { breite, hoehe, raster, palette },
            neues,
            garne,
            stufe,
            bereich?.maske ?? null,
          )
        : null,
    [neues, breite, hoehe, raster, palette, garne, stufe, bereich],
  );

  const schliessen = () => {
    setVerschickt(null);
    setKopiert(null);
    setFehler(null);
    setNeues(null);
    setStufe(KI_STUFE_NORMAL);
    setVorher(false);
    setBild(null);
    onSchliessen();
  };

  const kopieren = () =>
    navigator.clipboard
      .writeText(aufgabe)
      .then(() => setKopiert(true))
      .catch(() => setKopiert(false));

  const verschicken = () => {
    if (!bild) return;
    setFehler(null);
    // Beides im selben Tipp und ohne dazwischen zu warten, siehe oben.
    try {
      void kopieren();
    } catch {
      setKopiert(false);
    }
    if (navigator.canShare?.({ files: [bild] })) {
      navigator
        .share({ files: [bild] })
        .then(() => setVerschickt("geteilt"))
        .catch((e: unknown) => {
          // Selbst abgebrochen ist kein Fehler.
          if (e instanceof DOMException && e.name === "AbortError") return;
          speichern();
        });
      return;
    }
    speichern();
  };

  const speichern = () => {
    if (!bild) return;
    const adresse = URL.createObjectURL(bild);
    const verweis = document.createElement("a");
    verweis.href = adresse;
    verweis.download = bild.name;
    verweis.click();
    window.setTimeout(() => URL.revokeObjectURL(adresse), 10_000);
    setVerschickt("gespeichert");
  };

  const einlesen = async (blob: Blob) => {
    setFehler(null);
    setRechnet(true);
    // Einmal zeichnen lassen, damit „wird verglichen" auch zu sehen ist.
    await new Promise((weiter) => window.setTimeout(weiter, 30));
    try {
      const ergebnis = await bildEinlesen(vorlage, blob);
      if (ergebnis) setNeues(ergebnis);
      else setFehler("kibild.fremd");
    } catch {
      setFehler("bild.fehlerNichtLesbar");
    }
    setRechnet(false);
  };

  const dateiGewaehlt = (e: React.ChangeEvent<HTMLInputElement>) => {
    const gewaehlt = e.target.files?.[0];
    e.target.value = "";
    if (!gewaehlt) return;
    const grund = fotoFehler(gewaehlt);
    if (grund) setFehler(grund);
    else void einlesen(gewaehlt);
  };

  const einfuegen = async () => {
    setFehler(null);
    try {
      for (const stueck of await navigator.clipboard.read()) {
        const art = stueck.types.find((a) => a.startsWith("image/"));
        if (art) return void einlesen(await stueck.getType(art));
      }
    } catch {
      // Nicht jeder Browser lässt das zu – der andere Knopf geht immer.
    }
    setFehler("kibild.keinBildKopiert");
  };

  // --- Das Ergebnis ansehen ------------------------------------------------
  if (neues && aenderung) {
    const nichts = aenderung.indizes.length === 0;
    const zoom = Math.min(560 / breite, 420 / hoehe);
    return (
      <Dialog
        offen={offen}
        titel={t("kibild.ergebnisTitel")}
        bestaetigenText={nichts ? t("kibild.anderesBild") : t("kibild.uebernehmen")}
        onBestaetigen={() => {
          if (nichts) {
            setNeues(null);
            return;
          }
          onFertig(aenderung);
          setWunsch("");
          schliessen();
        }}
        onAbbrechen={schliessen}
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            <Knopf klein aria-pressed={vorher} onClick={() => setVorher(true)} className={vorher ? "border-hauptaktion! bg-gewaehlt! text-hauptaktion!" : ""}>
              {t("kibild.vorher")}
            </Knopf>
            <Knopf klein aria-pressed={!vorher} onClick={() => setVorher(false)} className={vorher ? "" : "border-hauptaktion! bg-gewaehlt! text-hauptaktion!"}>
              {t("kibild.nachher")}
            </Knopf>
          </div>
          <div className="self-center border border-linie [&>canvas]:!h-auto [&>canvas]:!max-w-full">
            <Rasteransicht
              breite={breite}
              hoehe={hoehe}
              raster={vorher ? raster : aenderung.raster}
              palette={aenderung.palette}
              zoom={zoom}
              mitLinien={false}
              beschriftung={t(vorher ? "kibild.vorher" : "kibild.nachher")}
            />
          </div>
          <p aria-live="polite" className="text-[1.05rem]">
            {nichts
              ? t("kibild.nichtsGeaendert")
              : KI_STUFEN[stufe] === 0
                ? t("kibild.allesNeu")
                : t("kibild.geaendert", { anzahl: zahl(aenderung.indizes.length) })}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Knopf klein onClick={() => setStufe((s) => s - 1)} disabled={stufe <= 0}>
              {t("kibild.weniger")}
            </Knopf>
            <Knopf
              klein
              onClick={() => setStufe((s) => s + 1)}
              disabled={stufe >= KI_STUFEN.length - 1}
            >
              {t("kibild.mehr")}
            </Knopf>
          </div>
        </div>
      </Dialog>
    );
  }

  // --- Der Weg dorthin -----------------------------------------------------
  return (
    <Dialog
      offen={offen}
      titel={t(bereich ? "kibild.titelHier" : "kibild.titel")}
      bestaetigenText={t("allgemein.abbrechen")}
      nurSchliessen
      onBestaetigen={schliessen}
      onAbbrechen={schliessen}
    >
      <ol className="flex flex-col gap-6">
        <li>
          <label htmlFor="kibild-wunsch" className="mb-2 block text-[1.1rem] font-semibold">
            {t("kibild.schritt1")}
          </label>
          <textarea
            id="kibild-wunsch"
            rows={3}
            value={wunsch}
            onChange={(e) => {
              setWunsch(e.target.value);
              setKopiert(null);
              setVerschickt(null);
            }}
            placeholder={t("kibild.platzhalter")}
            className="w-full rounded-xl border-2 border-tinte bg-white px-4 py-3 text-[1.15rem]"
          />
          <p className="mt-1 text-[1rem] text-gedaempft">{t("ki.mikrofon")}</p>
        </li>

        <li className="flex flex-col gap-3">
          <p className="text-[1.1rem] font-semibold">{t("kibild.schritt2")}</p>
          <Knopf onClick={verschicken} disabled={!bild} className="w-full">
            {t("kibild.verschicken")}
          </Knopf>
          {verschickt && kopiert !== false ? (
            <Hinweis art="erfolg">
              {t(verschickt === "geteilt" ? "kibild.geteilt" : "kibild.gespeichert")}
            </Hinweis>
          ) : null}
          {verschickt && kopiert ? (
            <Knopf art="still" onClick={() => void kopieren()} className="self-start">
              {t("kibild.nochmalKopieren")}
            </Knopf>
          ) : null}
          {kopiert === false ? (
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
          <p className="text-[1.1rem] font-semibold">{t("kibild.schritt3")}</p>
          <input
            ref={datei}
            type="file"
            accept="image/*"
            onChange={dateiGewaehlt}
            className="hidden"
            aria-label={t("kibild.waehlen")}
          />
          <Knopf onClick={() => datei.current?.click()} disabled={rechnet} className="w-full">
            {rechnet ? t("kibild.rechnet") : t("kibild.waehlen")}
          </Knopf>
          <Knopf onClick={() => void einfuegen()} disabled={rechnet} className="w-full">
            {t("kibild.einfuegen")}
          </Knopf>
          {fehler ? <Hinweis art="fehler">{t(fehler)}</Hinweis> : null}
        </li>
      </ol>
    </Dialog>
  );
}

"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Kopfzeile } from "@/components/Kopfzeile";
import { Seite } from "@/components/Seite";
import { Knopf, KnopfLink, Kurztext } from "@/components/Knopf";
import { FotoKnopf } from "@/components/FotoKnopf";
import { Hinweis } from "@/components/Hinweis";
import { Dialog } from "@/components/Dialog";
import { Musterangaben, Musterbild, MusterLoeschen } from "@/components/Musterbild";
import { Vergleich } from "@/components/Vergleich";
import { useMeldungen } from "@/components/Meldungen";
import {
  projektLoeschen,
  projektOeffnen,
  projektUmbenennen,
  projekteLaden,
  type Projektuebersicht,
} from "@/lib/speicher/projekte";
import {
  motivLoeschen,
  motivUmbenennen,
  motiveLaden,
  type Motiv,
} from "@/lib/speicher/motive";
import { useAbgleich } from "@/lib/ferne/AbgleichProvider";
import { useSprache } from "@/lib/sprache/SprachProvider";
import type { Textschluessel } from "@/lib/sprache/texte";

type Filter = "alle" | "foto" | "kanwa" | "leer";

const FILTER: Array<{
  wert: Filter;
  titel: Textschluessel;
  passt: (p: Projektuebersicht) => boolean;
}> = [
  { wert: "alle", titel: "verwalten.filterAlle", passt: () => true },
  { wert: "foto", titel: "verwalten.filterFoto", passt: (p) => p.ausFoto },
  { wert: "kanwa", titel: "verwalten.filterKanwa", passt: (p) => !p.ausFoto },
  { wert: "leer", titel: "verwalten.filterLeer", passt: (p) => p.aktuell?.leer === true },
];

/**
 * Die Verwaltung: alles, was gespeichert ist, an einer Stelle.
 * ---------------------------------------------------------------------------
 *
 * Die Startseite zeigt bewusst nur die zuletzt angefassten Muster – sie ist
 * der Weg zurück in die Arbeit von gestern und soll kurz bleiben. Wer aber
 * aufräumen will, sucht etwas anderes: eine vollständige Liste, ein Suchfeld
 * und die Möglichkeit, einem Muster endlich einen Namen zu geben, der nicht
 * „IMG_20240817.jpg“ lautet.
 *
 * Die Motive stehen hier ebenfalls. Sie gehören keinem einzelnen Muster,
 * sondern der Nutzerin – und waren bis hierher nur im Editor zu erreichen.
 */
export function MusterVerwalten() {
  const { t, zahl } = useSprache();
  const { jetztSichern, zustand: abgleich } = useAbgleich();
  const { melden } = useMeldungen();
  const router = useRouter();

  const [projekte, setProjekte] = useState<Projektuebersicht[] | null>(null);
  const [motive, setMotive] = useState<Motiv[] | null>(null);
  const [suche, setSuche] = useState("");
  const [filterWahl, setFilterWahl] = useState<Filter>("alle");
  const [oeffnetGerade, setOeffnetGerade] = useState<string | null>(null);
  const [vergleich, setVergleich] = useState<string | null>(null);
  const [zumLoeschen, setZumLoeschen] = useState<Projektuebersicht | null>(null);
  const [motivZumLoeschen, setMotivZumLoeschen] = useState<Motiv | null>(null);
  /** Was gerade umbenannt wird – ein Muster oder ein Motiv. */
  const [umbenennen, setUmbenennen] = useState<
    { art: "projekt"; id: string; name: string } | { art: "motiv"; motiv: Motiv; name: string } | null
  >(null);

  const neuLaden = useCallback(() => {
    // Ohne Obergrenze: das ist die vollständige Liste und nicht die Auswahl
    // der Startseite.
    projekteLaden(500)
      .then(setProjekte)
      .catch(() => setProjekte([]));
    motiveLaden()
      .then(setMotive)
      .catch(() => setMotive([]));
  }, []);

  useEffect(() => {
    neuLaden();
    // Kommt gerade etwas aus der Sicherung an, steht es kurz darauf von
    // selbst in der Liste.
  }, [neuLaden, abgleich.zuletzt]);

  /** Nur Knöpfe, hinter denen auch etwas steht. */
  const filterknoepfe = useMemo(
    () =>
      FILTER.map((f) => ({ ...f, anzahl: (projekte ?? []).filter(f.passt).length })).filter(
        (f) => f.wert === "alle" || f.anzahl > 0,
      ),
    [projekte],
  );
  // Ist das letzte Muster einer Gruppe gelöscht, fehlt ihr Knopf – dann
  // stehen wieder alle da und nicht eine leere Liste.
  const filter = filterknoepfe.find((f) => f.wert === filterWahl) ?? filterknoepfe[0];

  const gefunden = useMemo(() => {
    if (!projekte) return null;
    const text = suche.trim().toLocaleLowerCase();
    return projekte.filter(
      (p) => filter.passt(p) && (text === "" || p.name.toLocaleLowerCase().includes(text)),
    );
  }, [projekte, suche, filter]);

  async function oeffnen(projektId: string) {
    setOeffnetGerade(projektId);
    const geklappt = await projektOeffnen(projektId);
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

  async function motivWirklichLoeschen() {
    if (!motivZumLoeschen) return;
    const weg = await motivLoeschen(motivZumLoeschen);
    if (!weg) melden(t("motive.fehlerLoeschen"), "fehler");
    setMotivZumLoeschen(null);
    neuLaden();
  }

  async function namenUebernehmen() {
    if (!umbenennen) return;
    const name = umbenennen.name.trim();
    if (name === "") return;
    const geklappt =
      umbenennen.art === "projekt"
        ? await projektUmbenennen(umbenennen.id, name)
        : await motivUmbenennen(umbenennen.motiv, name);
    setUmbenennen(null);
    if (!geklappt) {
      melden(t("verwalten.fehlerUmbenennen"), "fehler");
      return;
    }
    neuLaden();
    if (umbenennen.art === "projekt") jetztSichern();
    melden(t("verwalten.umbenannt", { name }), "erfolg");
  }

  return (
    <>
      <Kopfzeile />
      <main className="flex min-h-0 flex-1 flex-col overflow-auto">
        <Seite
          titel={t("verwalten.titel")}
          erklaerung={t("verwalten.erklaerung")}
          weit
          fuss={
            <>
              <KnopfLink art="neben" href="/">
                <Kurztext kurz={t("allgemein.zurueck")}>{t("verwalten.zurueck")}</Kurztext>
              </KnopfLink>
              <KnopfLink art="neben" href="/kanwa" className="max-sm:hidden">
                {t("start.leereKanwa")}
              </KnopfLink>
              <FotoKnopf kurz />
            </>
          }
        >
          <div className="flex flex-col gap-9">
            <section className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <label htmlFor="mustersuche" className="text-[1.1rem] font-semibold">
                  {t("verwalten.suche")}
                </label>
                <div className="flex flex-wrap gap-3">
                  <input
                    id="mustersuche"
                    value={suche}
                    onChange={(e) => setSuche(e.target.value)}
                    inputMode="search"
                    placeholder={t("verwalten.suchePlatzhalter")}
                    className="min-h-[60px] w-full max-w-[32rem] rounded-xl border-2 border-tinte bg-white px-4 text-[1.15rem]"
                  />
                  {suche !== "" ? (
                    <Knopf art="neben" onClick={() => setSuche("")}>
                      {t("garne.sucheLeeren")}
                    </Knopf>
                  ) : null}
                </div>
              </div>

              <h2 className="text-[1.3rem] font-bold">
                {t("verwalten.alleMuster", { anzahl: zahl(projekte?.length ?? 0) })}
              </h2>

              {filterknoepfe.length > 1 ? (
                <div role="group" aria-label={t("verwalten.filter")} className="flex flex-wrap gap-2">
                  {filterknoepfe.map((f) => (
                    <button
                      key={f.wert}
                      type="button"
                      onClick={() => setFilterWahl(f.wert)}
                      aria-pressed={f.wert === filter.wert}
                      className={`min-h-[48px] rounded-xl border-2 px-3 text-[0.95rem] font-semibold sm:min-h-[56px] sm:px-5 sm:text-[1.05rem] ${
                        f.wert === filter.wert
                          ? "border-hauptaktion bg-gewaehlt hover:bg-gewaehlt-tief"
                          : "border-linie bg-white hover:bg-hinweis"
                      }`}
                    >
                      {t(f.titel)} ({zahl(f.anzahl)})
                    </button>
                  ))}
                </div>
              ) : null}

              {gefunden === null ? (
                <p className="text-[1.05rem] text-gedaempft">{t("start.wirdGeholt")}</p>
              ) : gefunden.length === 0 ? (
                <Hinweis>
                  {suche === "" ? t("start.nochNichts") : t("verwalten.nichtsGefunden", { suche })}
                </Hinweis>
              ) : (
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
                  {gefunden.map((projekt) => {
                    const name = projekt.name || t("start.ohneNamen");
                    return (
                      <li
                        key={projekt.id}
                        className="flex flex-col gap-3 rounded-xl border border-linie bg-white p-4"
                      >
                        <button
                          type="button"
                          onClick={() => oeffnen(projekt.id)}
                          disabled={oeffnetGerade !== null}
                          aria-label={t("verwalten.bildOeffnen", { name })}
                          className="relative h-[240px] w-full overflow-hidden rounded-lg border border-linie bg-hinweis hover:border-tinte disabled:opacity-60"
                        >
                          <Musterbild projekt={projekt} />
                        </button>

                        <div className="flex flex-1 flex-col gap-2">
                          <p className="text-[1.15rem] leading-tight font-bold break-words">{name}</p>
                          {projekt.inArbeit || projekt.aktuell?.leer ? (
                            <p className="flex flex-wrap gap-2 text-[0.95rem] font-semibold">
                              {projekt.inArbeit ? (
                                <span className="rounded-lg bg-gewaehlt px-3 py-1 text-hauptaktion">
                                  {t("verwalten.inArbeit")}
                                </span>
                              ) : null}
                              {projekt.aktuell?.leer ? (
                                <span className="rounded-lg border border-linie bg-hinweis px-3 py-1">
                                  {t("verwalten.leer")}
                                </span>
                              ) : null}
                            </p>
                          ) : null}
                          <Musterangaben projekt={projekt} />
                        </div>

                        <Knopf
                          art="haupt"
                          klein
                          onClick={() => oeffnen(projekt.id)}
                          disabled={oeffnetGerade !== null}
                        >
                          {oeffnetGerade === projekt.id
                            ? t("allgemein.wirdGeholt")
                            : t("start.oeffnen")}
                        </Knopf>
                        <div className="grid grid-cols-2 gap-2">
                          <Knopf
                            klein
                            onClick={() =>
                              setUmbenennen({ art: "projekt", id: projekt.id, name: projekt.name })
                            }
                          >
                            {t("verwalten.umbenennen")}
                          </Knopf>
                          <Knopf
                            klein
                            onClick={() => setVergleich(projekt.id)}
                            disabled={projekt.staendeAnzahl === 0}
                          >
                            {t("start.vergleichen")}
                          </Knopf>
                        </div>
                        {/* Abgesetzt und in Rot: Löschen soll niemand mit den
                            anderen Knöpfen verwechseln. */}
                        <div className="flex border-t border-linie pt-3">
                          <Knopf
                            art="gefahr"
                            klein
                            className="flex-1"
                            onClick={() => setZumLoeschen(projekt)}
                          >
                            {t("start.loeschen")}
                          </Knopf>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-4 border-t border-linie pt-7">
              <h2 className="text-[1.3rem] font-bold">
                {t("verwalten.alleMotive", { anzahl: zahl(motive?.length ?? 0) })}
              </h2>
              <p className="max-w-[70ch] text-[1.05rem] text-gedaempft">
                {t("verwalten.motiveErklaerung")}
              </p>

              {motive === null ? (
                <p className="text-[1.05rem] text-gedaempft">{t("motive.wirdGeholt")}</p>
              ) : motive.length === 0 ? (
                <Hinweis>{t("motive.keine")}</Hinweis>
              ) : (
                <ul className="flex flex-wrap gap-3">
                  {motive.map((motiv) => (
                    <li
                      key={motiv.id}
                      className="flex w-[170px] flex-col gap-2 rounded-xl border border-linie bg-white p-3"
                    >
                      {motiv.vorschauUrl ? (
                        <Image
                          src={motiv.vorschauUrl}
                          alt=""
                          width={140}
                          height={140}
                          unoptimized
                          className="raster h-[120px] w-full rounded-lg border border-linie bg-hinweis object-contain"
                        />
                      ) : (
                        <span className="flex h-[120px] items-center justify-center rounded-lg border border-linie bg-hinweis text-[0.9rem]">
                          {t("motive.ohneBild")}
                        </span>
                      )}
                      <span className="truncate text-center text-[1rem] font-semibold">
                        {motiv.name}
                      </span>
                      <span className="text-center text-[0.85rem] text-gedaempft">
                        {t("motive.groesse", { w: String(motiv.w), h: String(motiv.h) })}
                      </span>
                      <Knopf
                        klein
                        onClick={() => setUmbenennen({ art: "motiv", motiv, name: motiv.name })}
                      >
                        {t("verwalten.umbenennen")}
                      </Knopf>
                      <Knopf art="still" klein onClick={() => setMotivZumLoeschen(motiv)}>
                        {t("motive.loeschen")}
                      </Knopf>
                    </li>
                  ))}
                </ul>
              )}
            </section>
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

      <Dialog
        offen={umbenennen !== null}
        titel={t("verwalten.umbenennenTitel")}
        text={t("verwalten.umbenennenText")}
        bestaetigenText={t("verwalten.namenSpeichern")}
        abbrechenText={t("allgemein.abbrechen")}
        onBestaetigen={namenUebernehmen}
        onAbbrechen={() => setUmbenennen(null)}
      >
        <input
          value={umbenennen?.name ?? ""}
          onChange={(e) =>
            setUmbenennen((v) => (v ? { ...v, name: e.target.value } : v))
          }
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void namenUebernehmen();
            }
          }}
          autoFocus
          aria-label={t("verwalten.neuerName")}
          className="min-h-[60px] w-full rounded-xl border-2 border-tinte bg-white px-4 text-[1.15rem]"
        />
      </Dialog>

      <MusterLoeschen
        projekt={zumLoeschen}
        onLoeschen={loeschen}
        onAbbrechen={() => setZumLoeschen(null)}
      />

      <Dialog
        offen={motivZumLoeschen !== null}
        titel={t("verwalten.motivLoeschenTitel", { name: motivZumLoeschen?.name ?? "" })}
        text={t("verwalten.motivLoeschenText")}
        bestaetigenText={t("allgemein.jaLoeschen")}
        bestaetigenArt="gefahr"
        abbrechenText={t("allgemein.behalten")}
        onBestaetigen={motivWirklichLoeschen}
        onAbbrechen={() => setMotivZumLoeschen(null)}
      >
        {motivZumLoeschen?.vorschauUrl ? (
          <Image
            src={motivZumLoeschen.vorschauUrl}
            alt=""
            width={240}
            height={240}
            unoptimized
            className="raster h-[220px] w-full rounded-lg border border-linie bg-hinweis object-contain"
          />
        ) : null}
      </Dialog>
    </>
  );
}

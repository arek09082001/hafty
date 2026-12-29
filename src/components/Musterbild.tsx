"use client";

import Image from "next/image";
import { Dialog } from "./Dialog";
import type { Projektuebersicht } from "@/lib/speicher/projekte";
import { zeitpunktText } from "@/lib/speicher/staende";
import { useSprache } from "@/lib/sprache/SprachProvider";

/**
 * Das Muster, wie es zuletzt aussah.
 *
 * Gibt es ein Foto dazu, steht es klein in der Ecke: daran erkennt man auch
 * nach Wochen, woraus das Muster entstanden ist. Füllt den Rahmen, in dem es
 * steht – der braucht `relative` und eine feste Höhe.
 */
export function Musterbild({ projekt }: { projekt: Projektuebersicht }) {
  const { t } = useSprache();
  const muster = projekt.aktuell?.vorschauUrl ?? null;

  if (!muster && !projekt.bildUrl) {
    return (
      <span className="flex h-full w-full items-center justify-center text-[0.95rem] text-gedaempft">
        {t("verwalten.ohneVorschau")}
      </span>
    );
  }
  return (
    <>
      <Image
        src={(muster ?? projekt.bildUrl)!}
        alt=""
        width={480}
        height={480}
        unoptimized
        className={`${muster ? "raster " : ""}h-full w-full object-contain`}
      />
      {muster && projekt.bildUrl ? (
        <Image
          src={projekt.bildUrl}
          alt=""
          width={72}
          height={72}
          unoptimized
          className="absolute right-2 bottom-2 h-[72px] w-[72px] rounded-lg border-2 border-white object-cover shadow-[0_1px_6px_rgba(0,0,0,0.35)]"
        />
      ) : null}
    </>
  );
}

/** Größe, Farben, Versionen und Zeitpunkte – woran man ein Muster erkennt. */
export function Musterangaben({ projekt }: { projekt: Projektuebersicht }) {
  const { t, zahl } = useSprache();
  const { aktuell } = projekt;
  return (
    <div className="text-[1rem] leading-snug text-gedaempft">
      {aktuell?.breite && aktuell.hoehe ? (
        <p>
          {t("verwalten.masse", { breite: String(aktuell.breite), hoehe: String(aktuell.hoehe) })}
          {aktuell.leer ? null : ` · ${t("start.farben", { anzahl: zahl(aktuell.farben) })}`}
        </p>
      ) : null}
      <p>{t("verwalten.geaendert", { zeit: zeitpunktText(projekt.zuletztAm, t) })}</p>
      <p>{t("verwalten.angelegt", { zeit: zeitpunktText(projekt.angelegtAm, t) })}</p>
      <p>
        {projekt.staendeAnzahl === 1
          ? t("start.standEiner")
          : t("start.staende", { anzahl: zahl(projekt.staendeAnzahl) })}
      </p>
    </div>
  );
}

/**
 * Die Rückfrage vor dem Löschen. Sie zeigt das Muster selbst: mehrere heißen
 * „Pusta kanwa“, und am Namen allein ist nicht zu sehen, welches weg wäre.
 */
export function MusterLoeschen({
  projekt,
  onLoeschen,
  onAbbrechen,
}: {
  projekt: Projektuebersicht | null;
  onLoeschen: () => void;
  onAbbrechen: () => void;
}) {
  const { t } = useSprache();
  return (
    <Dialog
      offen={projekt !== null}
      titel={t("start.loeschenTitel", { name: projekt?.name || t("start.ohneNamen") })}
      text={t(projekt && !projekt.ausFoto ? "start.loeschenTextOhneFoto" : "start.loeschenText")}
      bestaetigenText={t("allgemein.jaLoeschen")}
      bestaetigenArt="gefahr"
      abbrechenText={t("allgemein.behalten")}
      onBestaetigen={onLoeschen}
      onAbbrechen={onAbbrechen}
    >
      {projekt ? (
        <div className="flex flex-col gap-3">
          <div className="relative h-[260px] overflow-hidden rounded-lg border border-linie bg-hinweis">
            <Musterbild projekt={projekt} />
          </div>
          {projekt.aktuell?.leer ? (
            <p className="text-[1.05rem] font-semibold">{t("verwalten.leerHinweis")}</p>
          ) : projekt.inArbeit ? (
            <p className="text-[1.05rem] font-semibold text-warnung">
              {t("verwalten.inArbeitHinweis")}
            </p>
          ) : null}
          <Musterangaben projekt={projekt} />
        </div>
      ) : null}
    </Dialog>
  );
}

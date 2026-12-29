"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  MAX_FELDER,
  MIN_BREITE,
  STANDARD_EINSTELLUNGEN,
  einstellungenLesen,
  glaettungBegrenzen,
  glaettungswerte,
  type Einstellungen,
  type Garn,
  type Kennzahlen,
  type PalettenEintrag,
} from "@/lib/muster/typen";
import { bearbeitungUmschreiben, zusammenfuehren } from "@/lib/muster/raster";
import { platzierungenUmschreiben, type Platzierung } from "@/lib/muster/platzierung";
import { kennzahlenBerechnen } from "@/lib/muster/glaettung";
import { arbeitsstandLaden, arbeitsstandSichern } from "@/lib/speicher/browserspeicher";
import { standSichern, type Stand } from "@/lib/speicher/staende";
import { arbeitsstandBewahren, projektMerken, projektNachName } from "@/lib/speicher/projekte";
import { abgleichAnstossen } from "@/lib/ferne/abgleich";
import { garneLaden, type GarnMitVorrat } from "@/lib/speicher/garne";
import { einpassen, type Ausschnitt } from "@/lib/muster/ausschnitt";
import type { AnWorker, AntwortVomWorker, VomWorker } from "@/lib/worker/nachrichten";
import type { Textschluessel } from "@/lib/sprache/texte";

/**
 * Ein Rückgängig-Schritt hält nur die geänderten Felder fest, nicht das ganze
 * Raster: je Feld der Index, der alte und der neue Wert. Ein Muster mit
 * 30.000 Feldern kostet damit pro Schritt ein paar Byte statt 30 Kilobyte,
 * und es passen mühelos über hundert Schritte in den Arbeitsspeicher.
 */
export type Schritt = {
  /** Der Name des Schrittes als Textschlüssel – übersetzt wird erst beim Anzeigen. */
  titel: Textschluessel;
  indizes: Int32Array;
  alt: Int16Array;
  neu: Int16Array;
  /**
   * Mit diesem Schritt kam ein Stück herein – oder wurde eines aufgenommen.
   *
   * Damit läuft die Liste der eingesetzten Motive mit dem Rückgängigmachen
   * mit: wer das Einsetzen zurücknimmt, hat danach auch kein eingesetztes
   * Motiv mehr, und wer es wiederholt, bekommt es zurück.
   */
  platzierungAn?: Platzierung;
  platzierungAb?: Platzierung;
};

/** Gefordert sind mindestens 50 Schritte; wir halten deutlich mehr vor. */
const MAX_SCHRITTE = 120;

export type Muster = {
  breite: number;
  hoehe: number;
  /** Untere Ebene: das erzeugte Muster. */
  basis: Uint16Array;
  /** Obere Ebene: die Handbearbeitungen (-1 = unberührt). */
  bearbeitung: Int16Array;
  palette: PalettenEintrag[];
  kennzahlen: Kennzahlen;
  farbenVorher: number;
  farbenNachher: number;
  garneZusammengelegt: number;
  /** Aus welchem Bild dieses Muster entstanden ist. */
  bildKennung: string;
};

export type Bildquelle = {
  /**
   * Eindeutig je ausgewähltem Bild **und** Ausschnitt – daran hängt, ob von
   * Hand gemalte Stiche übernommen werden. Ein anderer Ausschnitt ergibt ein
   * ganz anderes Raster, also muss er die Kennung mitbestimmen.
   *
   * Sie wird aus der Grundkennung und dem Rechteck gebildet und ist damit
   * wiederholbar: wer den Ausschnitt verschiebt und wieder zurückschiebt,
   * bekommt dieselbe Kennung und behält seine Bearbeitungen.
   */
  kennung: string;
  /** Zufällig, einmal je ausgewähltem Bild. */
  basisKennung: string;
  name: string;
  blob: Blob;
  vorschauUrl: string;
  /** Maße des Quellbildes in Bildpunkten – daraus folgt die Musterhöhe. */
  masse: { breite: number; hoehe: number };
  /**
   * Der gewählte Bildausschnitt in Bildpunkten des Quellbildes. Beim
   * Erzeugen liest `createImageBitmap` gleich nur diesen Teil; das Bild
   * selbst wird nie verändert.
   */
  ausschnitt: Ausschnitt;
};

/** Bildkennung aus Grundkennung und Ausschnitt – gleiches Rechteck, gleiche Kennung. */
function kennungBilden(basis: string, a: Ausschnitt): string {
  return `${basis}:${a.x},${a.y},${a.breite},${a.hoehe}`;
}

// ---------------------------------------------------------------------------
// Zustand und Übergänge
// ---------------------------------------------------------------------------

type Zustand = {
  muster: Muster | null;
  rueckgaengigStapel: Schritt[];
  wiederholenStapel: Schritt[];
  /** Wo Stücke eingesetzt wurden – das älteste zuerst, das oberste zuletzt. */
  platzierungen: Platzierung[];
};

type Aktion =
  /** Ergebnis eines vollen Durchlaufs: untere Ebene neu, Bearbeitungen bleiben. */
  | { art: "erzeugt"; muster: Muster; platzierungen: Platzierung[] }
  /** Antwort des Reglers: das Muster wird aus dem gerade geltenden gebaut. */
  | { art: "geglaettet"; antwort: Geglaettet }
  /** Einen kompletten Stand einsetzen (gespeicherter Stand, Wiederherstellung). */
  | { art: "ersetzen"; muster: Muster; platzierungen?: Platzierung[] }
  /** Alles wegräumen: ein neues Foto bringt sein eigenes Muster mit. */
  | { art: "leeren" }
  | {
      art: "felderAendern";
      titel: Textschluessel;
      indizes: number[];
      werte: number[];
      platzierungAn?: Platzierung;
      platzierungAb?: Platzierung;
    }
  | { art: "bearbeitungErsetzen"; titel: Textschluessel; neue: Int16Array }
  | { art: "paletteErsetzen"; palette: PalettenEintrag[] }
  | { art: "rueckgaengig" }
  | { art: "wiederholen" };

/** Einen Schritt auf die Bearbeitungsebene anwenden und das Muster neu bauen. */
function schrittAnwenden(muster: Muster, indizes: Int32Array, werte: Int16Array): Muster {
  const bearbeitung = Int16Array.from(muster.bearbeitung);
  for (let i = 0; i < indizes.length; i++) bearbeitung[indizes[i]] = werte[i];
  return {
    ...muster,
    bearbeitung,
    kennzahlen: kennzahlenBerechnen(zusammenfuehren(muster.basis, bearbeitung), muster.breite),
  };
}

/**
 * Die Liste der eingesetzten Motive einem Schritt nachführen.
 *
 * Vorwärts (ausführen, wiederholen) kommt hinzu, was der Schritt hereingelegt
 * hat, und fällt weg, was er aufgenommen hat. Rückwärts (rückgängig) genau
 * andersherum. So kann die Liste nicht auseinanderlaufen: sie hängt an
 * denselben Schritten wie das Muster selbst.
 */
function platzierungenNach(
  liste: Platzierung[],
  schritt: Schritt,
  richtung: "vorwaerts" | "rueckwaerts",
): Platzierung[] {
  const dazu = richtung === "vorwaerts" ? schritt.platzierungAn : schritt.platzierungAb;
  const weg = richtung === "vorwaerts" ? schritt.platzierungAb : schritt.platzierungAn;
  if (!dazu && !weg) return liste;
  let neu = liste;
  if (weg) neu = neu.filter((p) => p.id !== weg.id);
  if (dazu && !neu.some((p) => p.id === dazu.id)) neu = [...neu, dazu];
  return neu;
}

function aufStapel(stapel: Schritt[], schritt: Schritt): Schritt[] {
  const neu = [...stapel, schritt];
  return neu.length > MAX_SCHRITTE ? neu.slice(neu.length - MAX_SCHRITTE) : neu;
}

/** Was der Worker nach einer Glättung zurückgibt. */
type Geglaettet = Extract<AntwortVomWorker, { art: "fertig" }>;

/**
 * Was gerechnet werden soll.
 *
 * Nur noch der Detailregler mündet darin. Die Farbzahl steht in Schritt 2
 * fest und wird im Editor nicht mehr verstellt – sie hing an einem neuen
 * k-Means und damit an einer halben Sekunde Rechnen je Zug, während der
 * Detailregler mit zehn bis hundertfünfzig Millisekunden auskommt. Zwei
 * Regler mit so verschiedenem Tempo an derselben Warteschlange waren nicht
 * zu durchschauen: der eine antwortete sofort, der andere schien zu hängen.
 */
type Wunsch = {
  staerke: number;
  farbanzahl: number;
};

function reduzieren(zustand: Zustand, aktion: Aktion): Zustand {
  switch (aktion.art) {
    case "geglaettet": {
      // Die Bearbeitungen der Nutzerin werden auf die neue Palette
      // umgeschrieben. Gerechnet wird das hier und nicht dort, wo die Antwort
      // eintrifft: die Glättung läuft dem Zug am Regler hinterher, und
      // maßgeblich ist immer das Muster, das in diesem Augenblick gilt.
      const muster = zustand.muster;
      if (!muster) return zustand;
      const { antwort } = aktion;
      const gleichGross = muster.breite === antwort.breite && muster.hoehe === antwort.hoehe;
      return {
        muster: {
          breite: antwort.breite,
          hoehe: antwort.hoehe,
          basis: antwort.raster,
          // Auf ein anders großes Raster lassen sich die Handbearbeitungen
          // nicht übertragen – sie lägen an willkürlichen Stellen.
          bearbeitung: gleichGross
            ? bearbeitungUmschreiben(muster.bearbeitung, muster.palette, antwort.palette)
            : new Int16Array(antwort.raster.length).fill(-1),
          palette: antwort.palette,
          kennzahlen: antwort.kennzahlen,
          farbenVorher: antwort.farbenVorher,
          farbenNachher: antwort.farbenNachher,
          garneZusammengelegt: antwort.garneZusammengelegt,
          bildKennung: muster.bildKennung,
        },
        // Die Palettenindizes sind neue – ein alter Rückgängig-Schritt wäre
        // danach sinnlos oder sogar falsch.
        rueckgaengigStapel: [],
        wiederholenStapel: [],
        // Eingesetzte Motive liegen auf der Bearbeitungsebene und bleiben
        // mit ihr stehen – also bleiben sie auch anfassbar.
        platzierungen: gleichGross
          ? platzierungenUmschreiben(zustand.platzierungen, muster.palette, antwort.palette)
          : [],
      };
    }

    case "erzeugt":
      // Die Indizes der Palette sind andere als vorher, deshalb wäre ein alter
      // Rückgängig-Schritt nach dem Neuerzeugen sinnlos oder sogar falsch.
      return {
        muster: aktion.muster,
        rueckgaengigStapel: [],
        wiederholenStapel: [],
        platzierungen: aktion.platzierungen,
      };

    case "ersetzen":
      return {
        muster: aktion.muster,
        rueckgaengigStapel: [],
        wiederholenStapel: [],
        // Ein gespeicherter Stand bringt mit, wo seine Motive liegen.
        platzierungen: aktion.platzierungen ?? [],
      };

    case "leeren":
      return { muster: null, rueckgaengigStapel: [], wiederholenStapel: [], platzierungen: [] };

    case "paletteErsetzen": {
      if (!zustand.muster) return zustand;
      return { ...zustand, muster: { ...zustand.muster, palette: aktion.palette } };
    }

    case "felderAendern": {
      const muster = zustand.muster;
      if (!muster) return zustand;

      // Nur die Felder aufnehmen, die sich wirklich ändern.
      const indizes: number[] = [];
      const alt: number[] = [];
      const neu: number[] = [];
      for (let i = 0; i < aktion.indizes.length; i++) {
        const feld = aktion.indizes[i];
        const wert = aktion.werte[i];
        if (muster.bearbeitung[feld] === wert) continue;
        indizes.push(feld);
        alt.push(muster.bearbeitung[feld]);
        neu.push(wert);
      }
      if (indizes.length === 0) return zustand;

      const schritt: Schritt = {
        titel: aktion.titel,
        indizes: Int32Array.from(indizes),
        alt: Int16Array.from(alt),
        neu: Int16Array.from(neu),
        platzierungAn: aktion.platzierungAn,
        platzierungAb: aktion.platzierungAb,
      };

      return {
        muster: schrittAnwenden(muster, schritt.indizes, schritt.neu),
        rueckgaengigStapel: aufStapel(zustand.rueckgaengigStapel, schritt),
        wiederholenStapel: [],
        platzierungen: platzierungenNach(zustand.platzierungen, schritt, "vorwaerts"),
      };
    }

    case "bearbeitungErsetzen": {
      const muster = zustand.muster;
      if (!muster) return zustand;

      const indizes: number[] = [];
      const alt: number[] = [];
      const neu: number[] = [];
      for (let i = 0; i < aktion.neue.length; i++) {
        if (muster.bearbeitung[i] === aktion.neue[i]) continue;
        indizes.push(i);
        alt.push(muster.bearbeitung[i]);
        neu.push(aktion.neue[i]);
      }
      if (indizes.length === 0) return zustand;

      const schritt: Schritt = {
        titel: aktion.titel,
        indizes: Int32Array.from(indizes),
        alt: Int16Array.from(alt),
        neu: Int16Array.from(neu),
      };

      return {
        muster: schrittAnwenden(muster, schritt.indizes, schritt.neu),
        rueckgaengigStapel: aufStapel(zustand.rueckgaengigStapel, schritt),
        wiederholenStapel: [],
        platzierungen: zustand.platzierungen,
      };
    }

    case "rueckgaengig": {
      const muster = zustand.muster;
      const schritt = zustand.rueckgaengigStapel[zustand.rueckgaengigStapel.length - 1];
      if (!muster || !schritt) return zustand;
      return {
        muster: schrittAnwenden(muster, schritt.indizes, schritt.alt),
        rueckgaengigStapel: zustand.rueckgaengigStapel.slice(0, -1),
        wiederholenStapel: aufStapel(zustand.wiederholenStapel, schritt),
        platzierungen: platzierungenNach(zustand.platzierungen, schritt, "rueckwaerts"),
      };
    }

    case "wiederholen": {
      const muster = zustand.muster;
      const schritt = zustand.wiederholenStapel[zustand.wiederholenStapel.length - 1];
      if (!muster || !schritt) return zustand;
      return {
        muster: schrittAnwenden(muster, schritt.indizes, schritt.neu),
        rueckgaengigStapel: aufStapel(zustand.rueckgaengigStapel, schritt),
        wiederholenStapel: zustand.wiederholenStapel.slice(0, -1),
        platzierungen: platzierungenNach(zustand.platzierungen, schritt, "vorwaerts"),
      };
    }
  }
}

// ---------------------------------------------------------------------------

type MusterKontext = {
  /**
   * Ist nachgesehen, woran zuletzt gearbeitet wurde? Vorher weiß niemand, ob
   * es ein Muster gibt – und „Es gibt noch kein Muster" wäre geraten.
   */
  bereit: boolean;
  bild: Bildquelle | null;
  /** Wählt ein Bild aus und misst dabei gleich seine Maße. */
  bildWaehlen: (quelle: { name: string; blob: Blob }) => Promise<void>;
  ausschnittSetzen: (neu: Ausschnitt) => void;
  bildEntfernen: () => void;
  /**
   * Von vorn anfangen: kein Bild, kein Muster, kein Projekt. Dahin führt
   * „Neues Bild aussuchen" auf der Startseite.
   */
  neuAnfangen: () => void;

  einstellungen: Einstellungen;
  einstellungenSetzen: (e: Partial<Einstellungen>) => void;

  /**
   * Der Name des Projekts, zu dem das gewählte Bild gehört, falls es dieses
   * Bild schon einmal gab. Schritt 1 sagt das dazu – sonst wunderte sich die
   * Nutzerin, warum ihre alten Stände plötzlich wieder da sind.
   */
  zugeordnetesProjekt: string | null;

  /** Der ganze Garnkatalog, mit Kennzeichnung des eigenen Vorrats. */
  alleGarne: GarnMitVorrat[];
  /** Die Garne, mit denen tatsächlich gerechnet wird (siehe nurEigeneGarne). */
  garne: Garn[];
  /** Nach einer Änderung am Vorrat den Katalog neu holen. */
  garneNeuLaden: () => Promise<void>;

  /** Wie das Muster heißt: nach dem Foto oder, ohne Foto, nach der Kanwa. */
  musterName: string | null;
  muster: Muster | null;
  /** Beide Ebenen zusammengeführt – das, was gezeigt und gedruckt wird. */
  raster: Uint16Array | null;

  laeuft: boolean;
  fortschritt: { text: Textschluessel; anteil: number } | null;
  /** Fehlermeldung als Textschlüssel – übersetzt wird erst beim Anzeigen. */
  fehler: Textschluessel | null;
  fehlerSetzen: (schluessel: Textschluessel | null) => void;

  /** Der volle Durchlauf: Bild -> Muster. */
  erzeugen: () => Promise<boolean>;
  /** Nur die Glättung neu rechnen – für den Schieberegler. */
  glaettungSetzen: (staerke: number) => void;
  /** Die Farbzahl neu wählen, ohne das Bild noch einmal zu lesen. */

  /**
   * Felder ändern. Kam damit ein Stück herein (oder wurde eines aufgenommen),
   * läuft das in `platzierung` mit – so hängt die Liste der eingesetzten
   * Motive an denselben Schritten wie das Muster selbst.
   */
  felderAendern: (
    titel: Textschluessel,
    indizes: number[],
    werte: number[],
    platzierung?: { an?: Platzierung; ab?: Platzierung },
  ) => void;
  bearbeitungErsetzen: (titel: Textschluessel, neue: Int16Array) => void;
  paletteErsetzen: (palette: PalettenEintrag[]) => void;
  musterErsetzen: (m: Muster) => void;

  /** Wo in diesem Muster Stücke eingesetzt wurden. */
  platzierungen: Platzierung[];

  /** Das Muster in der Datenbank, sobald es einen gespeicherten Stand gibt. */
  musterId: string | null;
  /** Der Stand, auf dem gerade gearbeitet wird – der Elternteil des nächsten. */
  versionId: string | null;
  /** Wie oft gesichert wurde – die Ständeleiste lädt daraufhin neu. */
  standZaehler: number;
  /**
   * Einen Stand sichern. Läuft bei jedem großen Schritt automatisch und
   * zusätzlich von Hand über „Diesen Stand merken".
   */
  standAnlegen: (beschriftung: Textschluessel, gemerkt?: boolean) => Promise<boolean>;
  /** Nach dem Wiederherstellen: auf diesen Stand als Elternteil umschalten. */
  /** `false`, wenn die bisherige Arbeit vorher nicht gesichert werden konnte. */
  standUebernehmen: (
    stand: Stand,
    muster: Muster,
    platzierungen?: Platzierung[],
  ) => Promise<boolean>;
  /**
   * Ein Stand wurde gelöscht. War es der, auf dem gearbeitet wird, hängt der
   * nächste sonst an einem Elternteil, den es nicht mehr gibt.
   */
  versionVergessen: (standId: string) => void;

  rueckgaengig: () => void;
  wiederholen: () => void;
  kannRueckgaengig: boolean;
  kannWiederholen: boolean;
  letzterSchrittTitel: Textschluessel | null;
  naechsterSchrittTitel: Textschluessel | null;
};

const Kontext = createContext<MusterKontext | null>(null);

export function useMuster(): MusterKontext {
  const k = useContext(Kontext);
  if (!k) throw new Error("useMuster braucht den MusterProvider.");
  return k;
}

export function MusterProvider({ children }: { children: ReactNode }) {
  const [zustand, ausloesen] = useReducer(reduzieren, {
    muster: null,
    rueckgaengigStapel: [],
    wiederholenStapel: [],
    platzierungen: [],
  });
  const [bild, setBild] = useState<Bildquelle | null>(null);
  const [einstellungen, setEinstellungen] = useState<Einstellungen>(STANDARD_EINSTELLUNGEN);
  const [alleGarne, setAlleGarne] = useState<GarnMitVorrat[]>([]);
  const [laeuft, setLaeuft] = useState(false);
  const [fortschritt, setFortschritt] = useState<{ text: Textschluessel; anteil: number } | null>(
    null,
  );
  const [fehler, setFehler] = useState<Textschluessel | null>(null);
  const [wiederhergestellt, setWiederhergestellt] = useState(false);
  const [musterId, setMusterId] = useState<string | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  /**
   * Dieselben zwei Kennungen noch einmal zum sofortigen Nachlesen: zwei
   * Sicherungen kurz hintereinander legten sonst beide ein eigenes Projekt an,
   * weil die zweite von der Kennung der ersten noch nichts wusste.
   */
  const musterIdRef = useRef<string | null>(null);
  const versionIdRef = useRef<string | null>(null);
  const kennungenSetzen = useCallback((projekt: string | null, stand: string | null) => {
    musterIdRef.current = projekt;
    versionIdRef.current = stand;
    setMusterId(projekt);
    setVersionId(stand);
  }, []);
  const [standZaehler, setStandZaehler] = useState(0);
  /** Name des Projekts, zu dem das gewählte Bild gehört – sonst null. */
  const [zugeordnet, setZugeordnet] = useState<string | null>(null);
  /**
   * Der Name eines Musters **ohne Foto** – der leeren Kanwa.
   *
   * Sonst kommt der Name aus dem Dateinamen des Bildes. Eine leere Kanwa hat
   * keinen, und „Muster“ hieße dann jede von ihnen: auf der Übersicht wären
   * fünf gleich benannte Einträge nicht mehr auseinanderzuhalten.
   */
  const [eigenerName, setEigenerName] = useState<string | null>(null);

  const worker = useRef<Worker | null>(null);
  const wartend = useRef<((w: AntwortVomWorker) => void) | null>(null);
  // `erzeugen` sichert den neuen Stand mit, darf aber nicht von `sichern`
  // abhängen – sonst würde sich jede Sicherung selbst neu erzeugen lassen.
  const sichernRef = useRef<
    | ((
        m: Muster,
        beschriftung: Textschluessel,
        gemerkt: boolean,
        platzierungen?: Platzierung[],
      ) => Promise<boolean>)
    | null
  >(null);
  /** Gesichert wird immer nur eins nach dem anderen. */
  const sicherungen = useRef<Promise<unknown>>(Promise.resolve());
  /** Läuft beim Neuanfangen noch das Wegsichern der bisherigen Arbeit? */
  const bewahren = useRef<Promise<unknown>>(Promise.resolve());

  /**
   * Hat die Nutzerin in dieser Sitzung schon selbst gesagt, woran sie
   * arbeitet – ein Foto ausgesucht oder „Neues Bild" gewählt?
   *
   * Der Arbeitsstand liegt in der Datenbank und braucht zum Laden einen
   * Augenblick. Traf er ein, nachdem inzwischen ein neues Foto gewählt war,
   * setzte er das vorherige Bild samt Projekt wieder ein: die Nutzerin
   * landete wieder bei dem Muster, von dem sie gerade weggegangen war.
   * Deshalb gilt ihre Wahl ab dem ersten Tipp und nicht erst, wenn die
   * Datenbank so weit ist.
   */
  const eigeneWahl = useRef(false);

  const { muster } = zustand;

  // Die Rechenschleife und das Bildaussuchen laufen über mehrere Runden
  // weiter und dürfen dabei nicht auf einem alten Stand sitzen bleiben –
  // deshalb über Refs statt über die Abhängigkeiten der Rückrufe.
  const musterRef = useRef(muster);
  const bildRef = useRef(bild);
  /**
   * Das Muster, wie es zuletzt in einem gespeicherten Stand stand. Ist das
   * jetzige ein anderes, gibt es Arbeit, die noch nirgends gesichert ist.
   */
  const gesichertRef = useRef<Muster | null>(null);
  useEffect(() => {
    musterRef.current = muster;
  }, [muster]);
  useEffect(() => {
    bildRef.current = bild;
  }, [bild]);

  /**
   * Für welches Bild der Worker seine Zwischenergebnisse hält.
   *
   * Der Worker behält Rasterbild, Palette und Abstandsliste zwischen zwei
   * Aufträgen – davon leben beide Regler. Nur lebt er kürzer als das Muster:
   * beim Neuladen der Seite kommt der Arbeitsstand aus der Datenbank zurück,
   * der Worker ist aber neu und weiß von nichts. Wer dann am Regler zog,
   * bekam „Es ist noch kein Muster da" zu lesen, obwohl das Muster vor ihm
   * auf dem Bildschirm stand.
   *
   * Deshalb wird hier mitgeschrieben, worauf der Worker gerade eingerichtet
   * ist. Passt es nicht, holt `nachrechnen` die Vorarbeit von selbst nach.
   */
  const workerBereitFuer = useRef<string | null>(null);

  // --- Worker ---------------------------------------------------------------
  const workerHolen = useCallback(() => {
    if (!worker.current) {
      workerBereitFuer.current = null;
      worker.current = new Worker(new URL("../worker/muster.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.current.addEventListener("message", (e: MessageEvent<VomWorker>) => {
        const nachricht = e.data;
        if (nachricht.art === "fortschritt") {
          setFortschritt({ text: nachricht.text, anteil: nachricht.anteil });
          return;
        }
        wartend.current?.(nachricht);
      });
      // Stürzt der Worker ab, kommt nie eine Antwort – ohne das hier stünde
      // der Fortschrittsbalken für immer. Der nächste Auftrag bekommt einen
      // frischen Worker.
      const abgestuerzt = () => {
        worker.current?.terminate();
        worker.current = null;
        workerBereitFuer.current = null;
        wartend.current?.({ art: "fehler", text: "arbeit.fehlerBerechnung" });
      };
      worker.current.addEventListener("error", abgestuerzt);
      worker.current.addEventListener("messageerror", abgestuerzt);
    }
    return worker.current;
  }, []);

  /**
   * Einen Auftrag abschicken, sobald der vorige beantwortet ist. Der Worker
   * kennt nur eine wartende Stelle: zwei Aufträge zugleich vertauschten ihre
   * Antworten, und eine der beiden Seiten wartete ewig.
   */
  const auftraege = useRef<Promise<unknown>>(Promise.resolve());
  const auftragSenden = useCallback(
    (auftrag: AnWorker, transfer: Transferable[] = []): Promise<AntwortVomWorker> => {
      const antwort = auftraege.current.then(() =>
        anWorkerSenden(workerHolen(), wartend, auftrag, transfer),
      );
      auftraege.current = antwort.catch(() => {});
      return antwort;
    },
    [workerHolen],
  );

  useEffect(() => {
    const eigen = worker;
    return () => {
      eigen.current?.terminate();
      eigen.current = null;
      workerBereitFuer.current = null;
    };
  }, []);

  // --- Garnkatalog holen ----------------------------------------------------
  const garneNeuLaden = useCallback(async () => {
    const liste = await garneLaden();
    setAlleGarne(liste);
  }, []);

  useEffect(() => {
    let abgebrochen = false;
    garneLaden()
      .then((liste) => {
        if (!abgebrochen) setAlleGarne(liste);
      })
      .catch(() => {
        // Ohne Katalog rechnet die App mit den Farben aus dem Bild weiter.
      });
    return () => {
      abgebrochen = true;
    };
  }, []);

  /**
   * Womit gerechnet wird. Der Schalter „nur meine Garne verwenden" schränkt
   * die Palette auf den eigenen Vorrat ein – aber nur, wenn dort überhaupt
   * etwas drin ist. Sonst käme ein Muster ohne jede Farbe heraus.
   */
  const garne = useMemo<Garn[]>(() => {
    const eigene = alleGarne.filter((g) => g.imVorrat);
    const quelle = einstellungen.nurEigeneGarne && eigene.length > 0 ? eigene : alleGarne;
    return quelle.map(({ id, marke, code, name, hex, L, a, b }) => ({
      id,
      marke,
      code,
      name,
      hex,
      L,
      a,
      b,
    }));
  }, [alleGarne, einstellungen.nurEigeneGarne]);

  // --- Nach einem Absturz den letzten Arbeitsstand zurückholen --------------
  useEffect(() => {
    let abgebrochen = false;
    const holen = async () => {
      const stand = await arbeitsstandLaden();
      if (abgebrochen) return;
      // Wer inzwischen selbst ein Foto ausgesucht hat, bekommt das vorherige
      // Projekt nicht mehr untergeschoben (siehe `eigeneWahl`).
      if (stand && !eigeneWahl.current) {
        // Ein Arbeitsstand kann auch nur aus dem Bild bestehen: ausgesucht,
        // aber noch nicht gerechnet. Dann gibt es kein Muster einzusetzen –
        // Schritt 3 rechnet es aus dem Bild.
        if (stand.breite > 0 && stand.hoehe > 0) {
          const geholt: Muster = {
            breite: stand.breite,
            hoehe: stand.hoehe,
            basis: stand.basis,
            bearbeitung: stand.bearbeitung,
            palette: stand.palette,
            kennzahlen: kennzahlenBerechnen(
              zusammenfuehren(stand.basis, stand.bearbeitung),
              stand.breite,
            ),
            farbenVorher: stand.palette.length,
            farbenNachher: stand.palette.length,
            garneZusammengelegt: 0,
            bildKennung: stand.bildKennung,
          };
          if (stand.ungesichert === false) gesichertRef.current = geholt;
          ausloesen({
            art: "ersetzen",
            platzierungen: stand.platzierungen ?? [],
            muster: geholt,
          });
        }
        setEinstellungen(einstellungenLesen(stand.einstellungen));
        kennungenSetzen(stand.musterId, stand.versionId);
        // Ohne Bild trägt der Arbeitsstand den Namen selbst – eine leere
        // Kanwa oder ein Projekt, das nur aus Handarbeit besteht.
        if (!stand.bild) setEigenerName(stand.bildName || null);
        if (stand.bild && stand.bildMasse) {
          setBild({
            kennung: stand.bildKennung,
            // Die Grundkennung steckt vor dem Doppelpunkt; ältere Stände
            // kennen sie noch nicht, dann gilt die ganze Kennung.
            basisKennung: stand.bildKennung.split(":")[0],
            name: stand.bildName,
            blob: stand.bild,
            vorschauUrl: URL.createObjectURL(stand.bild),
            masse: stand.bildMasse,
            // Aeltere Staende kennen den Ausschnitt noch nicht; dann gilt
            // wie frueher das ganze Bild.
            ausschnitt: stand.bildAusschnitt ?? {
              x: 0,
              y: 0,
              breite: stand.bildMasse.breite,
              hoehe: stand.bildMasse.hoehe,
            },
          });
        }
      }
    };
    holen()
      .catch(() => {
        // Ein beschädigter Arbeitsstand darf die Seite nicht aufhalten.
      })
      .finally(() => {
        if (!abgebrochen) setWiederhergestellt(true);
      });
    return () => {
      abgebrochen = true;
    };
  }, [kennungenSetzen]);

  // --- Arbeitsstand laufend mitschreiben ------------------------------------
  // Nicht bei jedem Pinselstrich, sondern gebündelt: 800 ms nach der letzten
  // Änderung. Das reicht gegen einen Absturz und belastet nichts.
  //
  // Geschrieben wird auch, wenn erst das Bild da ist und noch kein Muster:
  // sonst stünde nach dem Neuladen der Seite das **vorherige** Projekt wieder
  // da, obwohl gerade ein neues Foto ausgesucht wurde. Ein Arbeitsstand ohne
  // Muster hat die Maße 0 × 0; das Zurückholen kennt diesen Fall.
  //
  // Was in diesen 800 ms noch aussteht, wird beim Verlassen der Seite sofort
  // geschrieben – sonst fehlte nach „malen und gleich zumachen" genau der
  // letzte Strich.
  const ausstehend = useRef<(() => void) | null>(null);
  useEffect(() => {
    ausstehend.current = null;
    if (!wiederhergestellt || (!muster && !bild)) return;
    const schreiben = () => {
      ausstehend.current = null;
      void arbeitsstandSichern({
        musterId,
        versionId,
        name: bild?.name ?? eigenerName ?? "",
        breite: muster?.breite ?? 0,
        hoehe: muster?.hoehe ?? 0,
        basis: muster?.basis ?? new Uint16Array(0),
        bearbeitung: muster?.bearbeitung ?? new Int16Array(0),
        palette: muster?.palette ?? [],
        einstellungen,
        bild: bild?.blob ?? null,
        bildName: bild?.name ?? eigenerName ?? "",
        bildMasse: bild?.masse ?? null,
        bildAusschnitt: bild?.ausschnitt ?? null,
        bildKennung: muster?.bildKennung ?? bild?.kennung ?? "",
        platzierungen: zustand.platzierungen,
        ungesichert: muster !== null && muster !== gesichertRef.current,
        gespeichertAm: Date.now(),
      });
    };
    ausstehend.current = schreiben;
    const zeitgeber = window.setTimeout(schreiben, 800);
    return () => window.clearTimeout(zeitgeber);
  }, [
    muster,
    einstellungen,
    bild,
    wiederhergestellt,
    musterId,
    versionId,
    eigenerName,
    zustand.platzierungen,
  ]);

  useEffect(() => {
    const sofort = () => ausstehend.current?.();
    const versteckt = () => {
      if (document.visibilityState === "hidden") sofort();
    };
    window.addEventListener("pagehide", sofort);
    document.addEventListener("visibilitychange", versteckt);
    return () => {
      window.removeEventListener("pagehide", sofort);
      document.removeEventListener("visibilitychange", versteckt);
      sofort();
    };
  }, []);

  // --- Bild auswählen -------------------------------------------------------
  const bildWaehlen = useCallback(
    async (quelle: { name: string; blob: Blob }) => {
      // Ab hier gilt das neue Foto – auch dann, wenn der Arbeitsstand aus der
      // Datenbank erst gleich eintrifft.
      eigeneWahl.current = true;
      const bitmap = await createImageBitmap(quelle.blob);
      const masse = { breite: bitmap.width, hoehe: bitmap.height };
      bitmap.close();

      /**
       * Was seit dem letzten Sichern von Hand gemalt wurde, gehört zum
       * bisherigen Bild. Es wird als Stand gemerkt, bevor das Muster weicht –
       * sonst wäre die Arbeit einer halben Stunde mit einem Tipp auf
       * „Anderes Bild aussuchen" verloren.
       */
      await bewahren.current;
      await sicherungen.current;
      if (musterRef.current && musterRef.current !== gesichertRef.current) {
        await sichernRef.current?.(musterRef.current, "staende.vorBildwechsel", false);
      }

      /**
       * Zugeordnet wird über den Dateinamen: „blume.jpg" gehört zu dem
       * Projekt, das schon einmal aus „blume.jpg" entstanden ist. Damit
       * landen die Fassung mit 12 Farben und die mit 30 nebeneinander und
       * lassen sich vergleichen, statt zwei fremde Muster zu werden.
       *
       * Die Einstellungen von damals kommen mit: wer dasselbe Bild noch
       * einmal aussucht, will fast immer eine Kleinigkeit ändern und nicht
       * bei den Voreinstellungen anfangen.
       */
      const bekannt = await projektNachName(quelle.name);
      // Der nächste Stand fängt einen eigenen Zweig an – er hängt nicht an
      // dem, an dem beim letzten Mal gearbeitet wurde.
      kennungenSetzen(bekannt?.id ?? null, null);
      // Ab jetzt trägt das Foto den Namen.
      setEigenerName(null);
      setZugeordnet(bekannt ? bekannt.name : null);
      if (bekannt) setEinstellungen(einstellungenLesen(bekannt.einstellungen));

      /**
       * Das bisherige Muster geht mit dem bisherigen Bild.
       *
       * Es weiterzuführen ginge ohnehin nicht: es hängt an der Kennung des
       * alten Bildes, und ein Muster aus einem anderen Foto neben einem
       * neuen Foto stehen zu lassen, hat schon manche Nutzerin glauben
       * lassen, sie sei wieder in ihrem alten Projekt gelandet.
       */
      ausloesen({ art: "leeren" });

      setBild((vorher) => {
        if (vorher) URL.revokeObjectURL(vorher.vorschauUrl);
        const basisKennung = crypto.randomUUID();
        const ausschnitt = { x: 0, y: 0, breite: masse.breite, hoehe: masse.hoehe };
        return {
          ...quelle,
          basisKennung,
          kennung: kennungBilden(basisKennung, ausschnitt),
          vorschauUrl: URL.createObjectURL(quelle.blob),
          masse,
          ausschnitt,
        };
      });
    },
    [kennungenSetzen],
  );

  /**
   * Einen anderen Ausschnitt wählen.
   *
   * Damit ändert sich das Muster von Grund auf, also bekommt das Bild eine
   * neue Kennung. Daran hängt, ob von Hand gemalte Stiche übernommen werden –
   * und die passen zu einem anderen Ausschnitt nicht mehr.
   */
  const ausschnittSetzen = useCallback((neu: Ausschnitt) => {
    setBild((vorher) => {
      if (!vorher) return vorher;
      const ausschnitt = einpassen(neu, vorher.masse.breite, vorher.masse.hoehe);
      return { ...vorher, ausschnitt, kennung: kennungBilden(vorher.basisKennung, ausschnitt) };
    });
  }, []);

  const bildEntfernen = useCallback(() => {
    setBild((vorher) => {
      if (vorher) URL.revokeObjectURL(vorher.vorschauUrl);
      return null;
    });
  }, []);

  /**
   * Von vorn anfangen.
   *
   * „Neues Bild aussuchen" auf der Startseite führt hierher. Vorher stand in
   * Schritt 1 das zuletzt bearbeitete Bild, weil der Arbeitsstand beim
   * Öffnen der Seite zurückgeholt wird – wer ein neues Foto wollte, sah
   * wieder sein altes Projekt und musste es erst wegklicken.
   *
   * Gelöscht wird dabei nichts: Projekte und Stände liegen weiter in der
   * Datenbank, und die Startseite führt zu ihnen zurück.
   */
  const neuAnfangen = useCallback(() => {
    eigeneWahl.current = true;
    // Der Arbeitsstand wird gleich vom neuen Foto überschrieben. Was darin
    // noch ungesichert ist, bekommt vorher seinen Stand.
    ausstehend.current?.();
    bewahren.current = arbeitsstandBewahren();
    bildEntfernen();
    setEigenerName(null);
    kennungenSetzen(null, null);
    setZugeordnet(null);
    setFehler(null);
    ausloesen({ art: "leeren" });
  }, [bildEntfernen, kennungenSetzen]);

  // --- Der volle Durchlauf --------------------------------------------------
  const platzierungen = zustand.platzierungen;
  const erzeugen = useCallback(async () => {
    if (!bild) {
      setFehler("arbeit.fehlerKeinBild");
      return false;
    }

    setFehler(null);
    setLaeuft(true);
    setFortschritt({ text: "arbeit.bildLesen", anteil: 0.02 });

    try {
      // createImageBitmap kann direkt einen Ausschnitt lesen – ohne das Bild
      // vorher über eine Leinwand neu zu zeichnen und dabei zu verlieren.
      const a = bild.ausschnitt;
      const bitmap = await createImageBitmap(bild.blob, a.x, a.y, a.breite, a.hoehe);

      let breiteStiche = Math.round(einstellungen.breiteStiche);
      let hoeheStiche = Math.max(1, Math.round((breiteStiche * bitmap.height) / bitmap.width));

      // Sicherheitsnetz gegen Muster, die den Speicher sprengen würden.
      //
      // Gekürzt wird die **Breite** und nicht die Höhe. Vorher stand hier die
      // Höhe, und damit kam aus einem hochkanten Foto ein gequetschtes
      // Muster heraus – die Nutzerin hätte ein in die Breite gezogenes Bild
      // gestickt und den Fehler erst am Stoff gesehen. Schritt 2 lässt es
      // ohnehin nicht so weit kommen; das hier ist der Fall, dass eine
      // gespeicherte Einstellung von früher zu groß geworden ist.
      if (breiteStiche * hoeheStiche > MAX_FELDER) {
        const verhaeltnis = hoeheStiche / breiteStiche;
        breiteStiche = Math.max(MIN_BREITE, Math.floor(Math.sqrt(MAX_FELDER / verhaeltnis)));
        hoeheStiche = Math.max(1, Math.round(breiteStiche * verhaeltnis));
      }

      const werte = glaettungswerte(einstellungen.glaettungsstaerke);

      const antwort = await auftragSenden(
        {
          art: "erzeugen",
          bild: bitmap,
          breiteStiche,
          hoeheStiche,
          farbanzahl: einstellungen.farbanzahl,
          lambda: werte.lambda,
          flaechenAnteil: werte.flaechenAnteil,
          verlaufStaerke: werte.verlaufStaerke,
          garne,
        },
        [bitmap],
      );

      if (antwort.art === "fehler") {
        setFehler(antwort.text);
        return false;
      }
      workerBereitFuer.current = bild.kennung;

      // Handbearbeitungen aus einem früheren Durchlauf übernehmen, indem
      // ihre Farben auf die neue Palette umgeschrieben werden.
      //
      // Nur, wenn dasselbe Bild zugrunde liegt und das Raster gleich groß
      // geblieben ist: bei einem anderen Bild lägen die alten Stiche an
      // willkürlichen Stellen und die Nutzerin müsste sie mühsam suchen.
      const passt =
        muster !== null &&
        muster.bildKennung === bild.kennung &&
        muster.breite === antwort.breite &&
        muster.hoehe === antwort.hoehe;
      const bearbeitung = passt
        ? bearbeitungUmschreiben(muster.bearbeitung, muster.palette, antwort.palette)
        : new Int16Array(antwort.raster.length).fill(-1);

      const neu: Muster = {
        breite: antwort.breite,
        hoehe: antwort.hoehe,
        basis: antwort.raster,
        bearbeitung,
        palette: antwort.palette,
        kennzahlen: antwort.kennzahlen,
        farbenVorher: antwort.farbenVorher,
        farbenNachher: antwort.farbenNachher,
        garneZusammengelegt: antwort.garneZusammengelegt,
        bildKennung: bild.kennung,
      };
      // Bleiben die Bearbeitungen, bleiben auch die eingesetzten Motive.
      const motive = passt
        ? platzierungenUmschreiben(platzierungen, muster.palette, antwort.palette)
        : [];
      ausloesen({ art: "erzeugt", muster: neu, platzierungen: motive });

      // Ein großer Schritt – der Stand wird von selbst gesichert.
      void sichernRef.current?.(
        neu,
        passt ? "staende.farbanzahlGeaendert" : "staende.neuErzeugt",
        false,
        motive,
      );
      return true;
    } catch {
      setFehler("arbeit.fehlerBildLesen");
      return false;
    } finally {
      setLaeuft(false);
      setFortschritt(null);
    }
  }, [bild, einstellungen, garne, muster, platzierungen, auftragSenden]);

  // --- Nachrechnen für die beiden Regler ------------------------------------
  /**
   * Beide Regler laufen stufenlos, ein Zug daran erzeugt also Dutzende Werte
   * hintereinander. Gerechnet wird trotzdem immer nur ein Muster: läuft schon
   * eine Runde, wird der neue Wunsch bloß gemerkt und danach allein der
   * zuletzt geäußerte gerechnet. Alles dazwischen wäre überholt, bevor es
   * fertig ist.
   *
   * Das ist nicht nur eine Frage der Rechenzeit: der Worker beantwortet immer
   * genau einen Auftrag, zwei gleichzeitig abgeschickte Aufträge würden ihre
   * Antworten vertauschen. Glättung und Farbzahl hängen deshalb an derselben
   * Warteschlange und nicht an zwei nebeneinanderher laufenden.
   *
   * Zwischen zwei Runden bleibt „es läuft" stehen. Sonst sprängen die Zahlen
   * unter den Reglern bei jedem Zug kurz auf einen Zwischenstand.
   */
  const rechnenLaeuft = useRef(false);
  const offenerWunsch = useRef<Wunsch | null>(null);

  const nachrechnen = useCallback(
    async (wunsch: Wunsch) => {
      rechnenLaeuft.current = true;
      setLaeuft(true);

      try {
        let naechster: Wunsch | null = wunsch;
        while (naechster !== null) {
          const werte = glaettungswerte(naechster.staerke);
          const jetzt = musterRef.current;
          const quelle = bildRef.current;

          // Hält der Worker die Vorarbeit noch? Nach einem Neuladen der Seite
          // nicht – dann wird sie hier aus dem Bild nachgeholt, in genau der
          // Größe des Musters, das gerade auf dem Bildschirm steht. So passen
          // die Raster aufeinander und die eigenen Stiche der Nutzerin
          // überleben den Umweg (siehe „geglaettet" im Reduzierer).
          const nachzuholen =
            quelle !== null && jetzt !== null && workerBereitFuer.current !== quelle.kennung;

          let auftrag: AnWorker;
          let mitgeben: Transferable[] = [];

          if (nachzuholen) {
            const a = quelle.ausschnitt;
            const bitmap = await createImageBitmap(quelle.blob, a.x, a.y, a.breite, a.hoehe);
            auftrag = {
              art: "erzeugen",
              bild: bitmap,
              breiteStiche: jetzt.breite,
              hoeheStiche: jetzt.hoehe,
              farbanzahl: naechster.farbanzahl,
              lambda: werte.lambda,
              flaechenAnteil: werte.flaechenAnteil,
              verlaufStaerke: werte.verlaufStaerke,
              garne,
            };
            mitgeben = [bitmap];
          } else {
            auftrag = {
              art: "glaetten",
              lambda: werte.lambda,
              flaechenAnteil: werte.flaechenAnteil,
              verlaufStaerke: werte.verlaufStaerke,
            };
          }

          const antwort = await auftragSenden(auftrag, mitgeben);

          if (antwort.art === "fehler") {
            setFehler(antwort.text);
          } else {
            if (nachzuholen && quelle) workerBereitFuer.current = quelle.kennung;
            ausloesen({ art: "geglaettet", antwort });
          }

          naechster = offenerWunsch.current;
          offenerWunsch.current = null;
        }
      } catch {
        offenerWunsch.current = null;
        setFehler("arbeit.fehlerBerechnung");
      } finally {
        rechnenLaeuft.current = false;
        setLaeuft(false);
        setFortschritt(null);
      }
    },
    [garne, auftragSenden],
  );

  /**
   * Einen Wunsch anmelden. Läuft gerade eine Runde, wird er nur gemerkt;
   * gerechnet wird danach allein der zuletzt geäußerte – alles dazwischen
   * wäre überholt, bevor es fertig ist.
   */
  const anmelden = useCallback(
    (wunsch: Wunsch) => {
      if (!muster) return;
      if (rechnenLaeuft.current) {
        offenerWunsch.current = wunsch;
        return;
      }
      void nachrechnen(wunsch);
    },
    [muster, nachrechnen],
  );

  const glaettungSetzen = useCallback(
    (staerke: number) => {
      const wert = glaettungBegrenzen(staerke);
      setEinstellungen((e) => ({ ...e, glaettungsstaerke: wert }));
      anmelden({ staerke: wert, farbanzahl: einstellungen.farbanzahl });
    },
    [anmelden, einstellungen.farbanzahl],
  );

  const raster = useMemo(
    () => (muster ? zusammenfuehren(muster.basis, muster.bearbeitung) : null),
    [muster],
  );

  /**
   * Einen Stand sichern. Nimmt das Muster ausdrücklich entgegen, damit auch
   * direkt nach dem Erzeugen gesichert werden kann – dort steht der neue
   * Stand noch nicht im Zustand des Hooks.
   */
  const sichern = useCallback(
    (
      zuSichern: Muster,
      beschriftung: Textschluessel,
      gemerkt: boolean,
      platzierungen: Platzierung[] = zustand.platzierungen,
    ): Promise<boolean> => {
      const ablauf = async () => {
        const ergebnis = await standSichern({
          musterId: musterIdRef.current,
          elternId: versionIdRef.current,
          name: bild?.name ?? eigenerName ?? "",
          beschriftung,
          gemerkt,
          breite: zuSichern.breite,
          hoehe: zuSichern.hoehe,
          basis: zuSichern.basis,
          bearbeitung: zuSichern.bearbeitung,
          raster: zusammenfuehren(zuSichern.basis, zuSichern.bearbeitung),
          palette: zuSichern.palette,
          einstellungen,
          quellbild: musterIdRef.current ? null : (bild?.blob ?? null),
          platzierungen,
        });
        if (!ergebnis) return false;
        gesichertRef.current = zuSichern;
        kennungenSetzen(ergebnis.musterId, ergebnis.standId);
        setStandZaehler((z) => z + 1);

        // Das Projekt kennt danach seinen neuesten Zeitpunkt – daran hängt die
        // Reihenfolge auf der Startseite.
        await projektMerken({
          id: ergebnis.musterId,
          name: bild?.name ?? eigenerName ?? "",
          bild: bild?.blob ?? null,
          bildMasse: bild?.masse ?? null,
          bildAusschnitt: bild?.ausschnitt ?? null,
          bildKennung: zuSichern.bildKennung,
          einstellungen,
        });

        // Und sofort in die Ferne, wenn es eine gibt und Netz da ist. Gewartet
        // wird darauf nicht: gespeichert ist der Stand schon.
        void abgleichAnstossen();
        return true;
      };
      const fertig = sicherungen.current.then(ablauf);
      sicherungen.current = fertig.catch(() => {});
      return fertig;
    },
    [bild, eigenerName, einstellungen, zustand.platzierungen, kennungenSetzen],
  );

  useEffect(() => {
    sichernRef.current = sichern;
  }, [sichern]);

  /**
   * Eine leere Kanwa bekommt sofort ihren Eintrag in der Übersicht.
   * -------------------------------------------------------------------------
   *
   * Ein Muster aus einem Foto wird beim Erzeugen gesichert und steht damit auf
   * der Startseite. Eine leere Kanwa wird nicht erzeugt, sondern angelegt – sie
   * hätte bis zum ersten großen Schritt kein Projekt und wäre nirgends zu
   * finden: wer die App zumachte, bevor er ein Motiv einsetzte, fand sie nicht
   * wieder.
   *
   * Deshalb wird sie einmal gesichert, sobald sie da ist. Erkennbar ist sie
   * daran, dass es ein Muster, aber kein Bild und noch kein Projekt gibt.
   */
  const kanwaGesichert = useRef(false);
  useEffect(() => {
    if (!wiederhergestellt || bild !== null || musterId !== null) return;
    if (!muster || kanwaGesichert.current) return;
    kanwaGesichert.current = true;
    void sichernRef.current?.(muster, "staende.leereKanwa", false);
  }, [wiederhergestellt, bild, musterId, muster]);

  const standAnlegen = useCallback(
    async (beschriftung: Textschluessel, gemerkt = false) => {
      // Über die Refs: so gilt immer das Muster von jetzt, auch wenn der
      // Aufruf noch von vor dem letzten Schritt stammt.
      if (!musterRef.current || !sichernRef.current) return false;
      return sichernRef.current(musterRef.current, beschriftung, gemerkt);
    },
    [],
  );

  /**
   * Ein alter Stand wird wieder eingesetzt. Er wird zum Elternteil des
   * nächsten Standes – so entsteht der Baum, statt dass die Nutzerin den
   * neueren Stand verliert.
   */
  const standUebernehmen = useCallback(
    async (stand: Stand, neuesMuster: Muster, platzierungen?: Platzierung[]) => {
      // „Dabei geht nichts verloren" steht auf dem Schirm – also wird, was
      // noch in keinem Stand steht, vorher zu einem.
      await sicherungen.current;
      if (musterRef.current && musterRef.current !== gesichertRef.current) {
        const geklappt = await sichernRef.current?.(
          musterRef.current,
          "staende.vorWiederherstellen",
          false,
        );
        if (!geklappt) return false;
      }

      kennungenSetzen(stand.musterId, stand.id);
      // Größe des Stoffes und Reglerstellung gehören zum Stand dazu.
      if (stand.einstellungen) setEinstellungen(einstellungenLesen(stand.einstellungen));
      // Die Vorarbeit des Workers gehört zum bisherigen Muster, womöglich in
      // einer anderen Größe. Der Regler holt sie sich beim nächsten Zug neu.
      workerBereitFuer.current = null;
      gesichertRef.current = neuesMuster;
      ausloesen({ art: "ersetzen", muster: neuesMuster, platzierungen });
      return true;
    },
    [kennungenSetzen],
  );

  const wert = useMemo<MusterKontext>(
    () => ({
      bereit: wiederhergestellt,
      musterName: bild?.name ?? eigenerName,
      bild,
      bildWaehlen,
      ausschnittSetzen,
      bildEntfernen,
      neuAnfangen,
      einstellungen,
      einstellungenSetzen: (teil) => setEinstellungen((e) => ({ ...e, ...teil })),
      zugeordnetesProjekt: zugeordnet,
      alleGarne,
      garne,
      garneNeuLaden,
      muster,
      raster,
      laeuft,
      fortschritt,
      fehler,
      fehlerSetzen: setFehler,
      erzeugen,
      glaettungSetzen,
      felderAendern: (titel, indizes, werte, platzierung) =>
        ausloesen({
          art: "felderAendern",
          titel,
          indizes,
          werte,
          platzierungAn: platzierung?.an,
          platzierungAb: platzierung?.ab,
        }),
      bearbeitungErsetzen: (titel, neue) =>
        ausloesen({ art: "bearbeitungErsetzen", titel, neue }),
      paletteErsetzen: (palette) => ausloesen({ art: "paletteErsetzen", palette }),
      musterErsetzen: (m) => ausloesen({ art: "ersetzen", muster: m }),
      platzierungen: zustand.platzierungen,
      musterId,
      versionId,
      standZaehler,
      standAnlegen,
      standUebernehmen,
      versionVergessen: (standId) => {
        if (versionIdRef.current === standId) kennungenSetzen(musterIdRef.current, null);
        setStandZaehler((z) => z + 1);
      },
      rueckgaengig: () => ausloesen({ art: "rueckgaengig" }),
      wiederholen: () => ausloesen({ art: "wiederholen" }),
      kannRueckgaengig: zustand.rueckgaengigStapel.length > 0,
      kannWiederholen: zustand.wiederholenStapel.length > 0,
      letzterSchrittTitel:
        zustand.rueckgaengigStapel[zustand.rueckgaengigStapel.length - 1]?.titel ?? null,
      naechsterSchrittTitel:
        zustand.wiederholenStapel[zustand.wiederholenStapel.length - 1]?.titel ?? null,
    }),
    [
      wiederhergestellt,
      eigenerName,
      kennungenSetzen,
      bild,
      bildWaehlen,
      ausschnittSetzen,
      bildEntfernen,
      neuAnfangen,
      einstellungen,
      zugeordnet,
      alleGarne,
      garne,
      garneNeuLaden,
      muster,
      raster,
      laeuft,
      fortschritt,
      fehler,
      erzeugen,
      glaettungSetzen,
      musterId,
      versionId,
      standZaehler,
      standAnlegen,
      standUebernehmen,
      zustand.rueckgaengigStapel,
      zustand.wiederholenStapel,
      zustand.platzierungen,
    ],
  );

  return <Kontext.Provider value={wert}>{children}</Kontext.Provider>;
}

/** Einen Auftrag an den Worker schicken und auf genau eine Antwort warten. */
function anWorkerSenden(
  worker: Worker,
  wartend: React.RefObject<((w: AntwortVomWorker) => void) | null>,
  auftrag: AnWorker,
  transfer: Transferable[] = [],
): Promise<AntwortVomWorker> {
  return new Promise((aufloesen) => {
    wartend.current = (nachricht) => {
      wartend.current = null;
      aufloesen(nachricht);
    };
    worker.postMessage(auftrag, transfer);
  });
}

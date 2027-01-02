"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Seite } from "@/components/Seite";
import { Abschnitt } from "@/components/Abschnitt";
import { Knopf, KnopfLink, Kurztext } from "@/components/Knopf";
import { Hinweis } from "@/components/Hinweis";
import { Dialog } from "@/components/Dialog";
import { Glaettungsregler } from "@/components/Glaettungsregler";
import { Legende } from "@/components/Legende";
import { Farbstreifen } from "@/components/Farbstreifen";
import { Rechenfortschritt } from "@/components/Rechenfortschritt";
import { Motivliste } from "@/components/Motivliste";
import { KiMotiv } from "@/components/KiMotiv";
import { KiBild } from "@/components/KiBild";
import { Staendeleiste } from "@/components/Staendeleiste";
import { Vergleich } from "@/components/Vergleich";
import { Garnwahl } from "@/components/Garnwahl";
import { Arbeitsflaeche, useAnsicht, type Zeigerereignis } from "@/components/Arbeitsflaeche";
import {
  Werkzeugleiste,
  maltMitFarbe,
  waehltAus,
  werkzeugFinden,
  type Werkzeug,
} from "@/components/Werkzeugleiste";
import { Bereichswahl } from "@/components/Bereichswahl";
import { useMeldungen } from "@/components/Meldungen";
import { Auswahlbereich } from "@/components/Auswahlbereich";
import { useSprache } from "@/lib/sprache/SprachProvider";
import { garnname } from "@/lib/farbe/farbwort";
import { garnlaengeMeter, meterText } from "@/lib/druck/garnverbrauch";
import { useMuster } from "@/lib/zustand/MusterProvider";
import { cmText, LEER, sticheInCm } from "@/lib/muster/typen";
import {
  allesWiederSticken,
  ausschnittEinsetzen,
  ausschnittHerausloesen,
  auswahlAusMaske,
  auswahlFuellen,
  auswahlNichtSticken,
  drehenGrad,
  freieFelder,
  freihandAuswahl,
  gleicheFlaecheAuswaehlen,
  linieFelder,
  nurAuswahlSticken,
  paletteNachzaehlen,
  rechteckAuswaehlen,
  skalieren,
  skalierteMasse,
  spiegelnSenkrecht,
  spiegelnWaagerecht,
  STUECK_STUFEN,
  STUECK_STUFE_NORMAL,
  type Ausschnitt,
  type Auswahl,
} from "@/lib/muster/raster";
import { ausschnittUebernehmen, farbeAnhaengen } from "@/lib/muster/palette";
import { zielbereich } from "@/lib/muster/kimotiv";
import type { Aenderung } from "@/lib/muster/kibild";
import {
  ausStapelNehmen,
  istVerdeckt,
  nachVorn,
  platzierungAlsAusschnitt,
  platzierungAnlegen,
  platzierungAufheben,
  platzierungBeiFeld,
  platzierungMaske,
  unberuehrt,
  type Platzierung,
} from "@/lib/muster/platzierung";
import {
  STANDARD_AEHNLICHKEIT,
  auswahlVereinen,
  motivAuswaehlen,
  stufeBegrenzen,
} from "@/lib/muster/motivsuche";
import {
  motivHolen,
  motivLoeschen,
  motivSpeichern,
  motiveLaden,
  type Motiv,
} from "@/lib/speicher/motive";
import type { Textschluessel } from "@/lib/sprache/texte";
import { standHolen, type Stand } from "@/lib/speicher/staende";
import type { GarnMitVorrat } from "@/lib/speicher/garne";
import { kennzahlenBerechnen } from "@/lib/muster/glaettung";
import { zusammenfuehren } from "@/lib/muster/raster";

/** Wie ein Stück gerade in der Hand liegt – alles, was sich daran ändern lässt. */
type Stuecklage = {
  quelle: Ausschnitt;
  /** Stelle in STUECK_STUFEN. */
  stufe: number;
  /** Drehung in Grad, in 45er-Schritten. 0 = wie die Vorlage. */
  winkel: number;
  x: number;
  y: number;
};

function lageVon({ quelle, stufe, winkel, x, y }: Stuecklage): Stuecklage {
  return { quelle, stufe, winkel, x, y };
}

export function MusterAnsehen() {
  const {
    bereit,
    bild,
    muster,
    raster,
    einstellungen,
    glaettungSetzen,
    erzeugen,
    laeuft,
    fortschritt,
    felderAendern,
    rueckgaengig,
    wiederholen,
    kannRueckgaengig,
    kannWiederholen,
    letzterSchrittTitel,
    naechsterSchrittTitel,
    musterId,
    versionId,
    standZaehler,
    standAnlegen,
    standUebernehmen,
    versionVergessen,
    alleGarne,
    garne,
    paletteErsetzen,
    platzierungen,
  } = useMuster();

  const { t, zahl, landeskennung } = useSprache();
  /** Welcher der vier Bereiche rechts gerade offen ist. */
  const [bereich, setBereich] = useState("bearbeiten");
  /**
   * Ist die Erklärung über den Reitern aufgeklappt?
   *
   * Zugeklappt, solange niemand sie aufklappt. Auf einem Telefon nahm sie ein
   * Viertel der Bedienspalte ein, und die Regler weiter unten waren nur mit
   * viel Wischen zu erreichen. Die Überschrift bleibt stehen – sie sagt, mit
   * welchem Werkzeug gearbeitet wird; das Ausführliche kommt auf Tipp.
   *
   * Die Wahl bleibt für dieses Fenster erhalten: wer sie einmal aufklappt,
   * bekommt sie beim Werkzeugwechsel nicht wieder zugeklappt.
   */
  const [hinweisOffen, setHinweisOffen] = useState(false);
  const [werkzeug, setWerkzeug] = useState<Werkzeug>("motiv");
  const [farbe, setFarbe] = useState(0);
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  /**
   * Für die automatische Motivauswahl: wie ähnlich eine Farbe der
   * angetippten sein muss, und wohin getippt wurde. Die Tipps werden
   * aufgehoben, damit „Mehr dazunehmen" die Auswahl neu rechnen kann,
   * ohne dass noch einmal getippt werden muss.
   */
  const [aehnlichkeit, setAehnlichkeit] = useState(STANDARD_AEHNLICHKEIT);
  const [tipps, setTipps] = useState<Array<{ x: number; y: number }>>([]);
  const [zwischenablage, setZwischenablage] = useState<Ausschnitt | null>(null);
  /**
   * Das Stück, das gerade eingesetzt wird.
   *
   * Gehalten wird die **unskalierte, ungedrehte** Quelle, dazu der Winkel und
   * die Stufe. Gedreht und vergrößert wird immer erst beim Anzeigen, aus der
   * Quelle heraus: sonst rechnete jeder Tipp auf „Größer" das schon
   * Gerechnete noch einmal um, und nach zweimal hin und her wäre aus dem
   * Motiv ein Klotz geworden. Bei der halben Vierteldrehung (45°) wiegt das
   * doppelt – sie legt das Stück neu auf das Raster und ist nicht umkehrbar.
   * Gespiegelt wird die Quelle selbst, das ist verlustfrei.
   */
  const [vorschau, setVorschau] = useState<(Stuecklage & {
    /**
     * Die Lagen davor, die älteste zuerst. „Cofnij" geht sie einzeln zurück –
     * eingesetzt ist das Stück ja noch nicht, im Verlauf des Musters steht
     * davon also nichts.
     */
    verlauf: Stuecklage[];
    /** Motive lösen beim Einsetzen eine Sicherung aus, Kopien nicht. */
    ausMotiv: boolean;
    /** Der Name des Motivs – er steht später an der Platzierung. */
    name: string | null;
    /**
     * Das eingesetzte Motiv, das hier gerade umgelegt wird.
     *
     * Aus dem Muster genommen wird es erst mit „Hier einsetzen". Bis dahin ist
     * es nur nicht zu sehen: wer es sich anders überlegt, findet es nach
     * „Abbrechen" genau dort wieder, wo es lag.
     */
    aufgenommen: Platzierung | null;
  }) | null>(null);
  /**
   * Welches eingesetzte Motiv gerade angefasst ist.
   *
   * Ein eingesetztes Stück bleibt als solches bekannt (siehe
   * `lib/muster/platzierung.ts`). Ein Tipp mit dem Motivwerkzeug trifft es,
   * und dann steht rechts, was sich damit tun lässt: noch einmal verschieben,
   * drehen, größer machen – oder wieder wegnehmen.
   */
  const [gewaehltePlatzierung, setGewaehltePlatzierung] = useState<string | null>(null);
  const [mitSymbolen, setMitSymbolen] = useState(false);
  /**
   * Das Stichgitter.
   *
   * Zum Sticken braucht man es: ohne die Linien zählt niemand vierzig
   * Kästchen ab. Zum Ansehen steht es im Weg. Bei einem Muster mit vielen
   * kleinen Flecken – und genau das ist die linke Hälfte des Detailreglers –
   * deckt es bei ganz normalem Zoom fast ein Fünftel der Fläche mit einer
   * dunklen Linie zu. Das Muster wirkt dadurch matter und grauer, als es
   * ist; wer sehen will, ob das Foto noch zu erkennen ist, sieht vor allem
   * das Gitter.
   *
   * Also ein Schalter, wie schon bei den Symbolen, und an bleibt die
   * Voreinstellung. Die Druckvorschau macht es seit jeher genauso.
   */
  const [mitLinien, setMitLinien] = useState(true);

  /**
   * Die Stickansicht: das Muster als fertiges Stück statt als Plan.
   *
   * Ein Kästchenplan beantwortet nicht die Frage, die vor dem Anfangen
   * zählt – sieht das gestickt gut aus? Auf dem Stoff ist ein Stich kein
   * Quadrat, sondern ein Kreuz aus zwei Fäden mit Stoff dazwischen. Deshalb
   * wirkt eine Stickerei aus der Nähe grober und aus der Ferne weicher als
   * ihr Plan. Hier lässt sich das ansehen, bevor die erste Nadel eingefädelt
   * ist.
   *
   * Aus bleibt die Voreinstellung: gearbeitet wird am Plan.
   */
  const [mitStichen, setMitStichen] = useState(false);
  const { melden, alleWeg } = useMeldungen();

  const [motive, setMotive] = useState<Motiv[]>([]);
  const [motiveLaufen, setMotiveLaufen] = useState(true);
  /** Steht das Fenster offen, mit dem eine KI ein Motiv zeichnet? */
  const [kiOffen, setKiOffen] = useState(false);
  /** Und das, mit dem sie das ganze Muster überarbeitet? */
  const [kiBildOffen, setKiBildOffen] = useState(false);
  const [motivNameOffen, setMotivNameOffen] = useState(false);
  const [motivName, setMotivName] = useState("");
  const [motivZumLoeschen, setMotivZumLoeschen] = useState<Motiv | null>(null);
  /** Eigene Meldung dieser Seite, unabhängig vom Fehler aus dem Provider. */

  /** Für welchen Palettenindex gerade ein anderes Garn gesucht wird. */
  const [garnwechsel, setGarnwechsel] = useState<number | null>(null);
  /** Steht das Fenster offen, mit dem eine Farbe dazugenommen wird? */
  const [farbeDazuOffen, setFarbeDazuOffen] = useState(false);
  /** Welche Farbe gerade durch eine andere ersetzt werden soll. */
  const [farbeErsetzen, setFarbeErsetzen] = useState<number | null>(null);
  /** Ob gerade zwei Stände nebeneinander liegen. */
  const [vergleichOffen, setVergleichOffen] = useState(false);

  const ansicht = useAnsicht(muster?.breite ?? 0, muster?.hoehe ?? 0);

  /**
   * Gehört das Muster, das gerade da ist, zu dem ausgesuchten Foto?
   *
   * Verglichen wird die **Grundkennung**, also das Foto selbst und nicht der
   * Ausschnitt: einen anderen Ausschnitt bestätigt die Nutzerin weiterhin in
   * Schritt 2 mit „Muster erstellen", sonst wären ihre von Hand gemalten
   * Stiche schon beim versehentlichen Verschieben des Rahmens weg.
   */
  const ausDiesemBild =
    bild === null || (muster !== null && muster.bildKennung.split(":")[0] === bild.basisKennung);

  /**
   * Ein neues Foto bringt sein Muster nicht mit – gerechnet wird es hier.
   *
   * Vorher stand in Schritt 3 nach einem Bildwechsel das Muster des
   * vorherigen Projekts, bis jemand in Schritt 2 auf „Muster erstellen"
   * tippte. Wer ein neues Foto aussucht, will es hier sehen und nicht das
   * alte; also wird es gerechnet, sobald diese Seite es zu sehen bekommt.
   */
  const gerechnetFuer = useRef<string | null>(null);
  /** Ist der Versuch schiefgegangen? Dann steht hier kein Wartetext mehr. */
  const [rechnenGescheitert, setRechnenGescheitert] = useState(false);
  useEffect(() => {
    if (!bild || ausDiesemBild || laeuft) return;
    // Ohne Garnkatalog käme ein Muster ohne Garnnamen heraus. Er liegt fest
    // im Programm und ist im nächsten Augenblick da.
    if (alleGarne.length === 0) return;
    // Nur ein Anlauf je Foto: schlägt das Rechnen fehl, sagt die Meldung
    // Bescheid – ein zweiter Versuch von selbst scheiterte genauso.
    if (gerechnetFuer.current === bild.kennung) return;
    gerechnetFuer.current = bild.kennung;
    setRechnenGescheitert(false);
    void erzeugen().then((geklappt) => setRechnenGescheitert(!geklappt));
  }, [bild, ausDiesemBild, laeuft, alleGarne, erzeugen]);

  // Während eines Fingerzugs gesammelte Daten – nichts davon gehört in den
  // React-Zustand, weil es bei jedem Ereignis anfällt.
  const spur = useRef<Array<{ x: number; y: number }>>([]);
  const rechteckStart = useRef<{ x: number; y: number } | null>(null);
  const schiebeGriff = useRef<{ dx: number; dy: number; neu?: boolean } | null>(null);
  /**
   * Auf welchem eingesetzten Motiv der laufende Zug angefangen hat. Bleibt es
   * beim Tipp, ist das Motiv nur angefasst; wird gezogen, kommt es mit.
   */
  const ziehKandidat = useRef<{ platzierung: Platzierung; x: number; y: number } | null>(null);

  /**
   * Der gerade gezogene Pinselstrich, bevor er festgeschrieben wird. Er
   * gehört in den Zustand und nicht in ein Ref, weil er sofort zu sehen sein
   * muss – sonst malt die Nutzerin ins Blaue und sieht erst beim Loslassen,
   * was passiert ist. Festgeschrieben wird er beim Loslassen als **ein**
   * Rückgängig-Schritt.
   */
  const [malSpur, setMalSpur] = useState<Map<number, number> | null>(null);

  // Motive einmal holen.
  // Das Laden läuft genau einmal beim Öffnen. Damit der Fehlerfall trotzdem
  // die heutige Sprache erwischt, geht er über einen Ref und nicht über die
  // Abhängigkeiten – sonst lüde die Liste bei jedem Sprachwechsel neu.
  const meldenRef = useRef<() => void>(() => {});
  useEffect(() => {
    meldenRef.current = () => melden(t("motive.fehlerLaden"), "fehler");
  }, [melden, t]);

  useEffect(() => {
    let abgebrochen = false;
    motiveLaden()
      .then((liste) => {
        if (!abgebrochen) setMotive(liste);
      })
      .catch(() => {
        if (!abgebrochen) meldenRef.current();
      })
      .finally(() => {
        if (!abgebrochen) setMotiveLaufen(false);
      });
    return () => {
      abgebrochen = true;
    };
  }, []);

  /** Farben, die von Hand dazugenommen und noch nicht benutzt wurden. */
  const [frischeFarben, setFrischeFarben] = useState<number[]>([]);

  /**
   * Die Garnliste wird vor dem Anzeigen neu gezählt.
   *
   * Die Zahlen aus dem Worker gelten für das frisch erzeugte Muster. Wer von
   * Hand malt oder ein Motiv freistellt, ändert sie – und gerade dann muss
   * hier stehen, wie viel Garn wirklich gebraucht wird.
   */
  const paletteGezaehlt = useMemo(
    () => (muster && raster ? paletteNachzaehlen(muster.palette, raster) : []),
    [muster, raster],
  );

  /**
   * Die gewählte Farbe muss es in der Palette wirklich geben.
   *
   * Nachgesehen wird bei jedem Lesen und nicht in einem Effekt nachgeführt –
   * die Palette kann nach einem neuen Durchlauf kleiner sein, und seit sich
   * Farben zusammenlegen lassen, sind ihre Nummern auch nicht mehr lückenlos.
   * Früher stand hier eine Begrenzung auf die Länge der Liste; die zeigte nach
   * dem Entfernen einer Farbe auf eine Nummer, die es nicht mehr gab, und der
   * Pinsel malte damit ins Nichts.
   *
   * Fällt die Wahl zurück, dann auf eine Farbe, die im Muster **vorkommt**:
   * eine leere wäre in der Liste gar nicht zu sehen.
   */
  const farbeSicher = useMemo(() => {
    if (paletteGezaehlt.length === 0) return 0;
    if (paletteGezaehlt.some((e) => e.index === farbe)) return farbe;
    return (paletteGezaehlt.find((e) => e.stiche > 0) ?? paletteGezaehlt[0]).index;
  }, [paletteGezaehlt, farbe]);

  /**
   * Der Schutz einer dazugenommenen Farbe endet mit ihrem ersten Stich: von da
   * an steht sie ohnehin in der Liste, und wird sie später wieder übermalt,
   * soll sie gehen wie jede andere leere Farbe auch.
   *
   * Nachgeführt beim Rendern und nicht in einem Effekt – so gibt es keinen
   * Durchgang, in dem die Liste noch die alte Menge zeigt.
   */
  const frischeNoch = useMemo(
    () =>
      frischeFarben.filter(
        (index) => (paletteGezaehlt.find((e) => e.index === index)?.stiche ?? 0) === 0,
      ),
    [frischeFarben, paletteGezaehlt],
  );
  if (frischeNoch.length !== frischeFarben.length) setFrischeFarben(frischeNoch);

  /**
   * Zu jedem Tipp die Fläche, die er ausgewählt hat.
   *
   * Damit lässt sich ein Element wieder abwählen, indem man es noch einmal
   * antippt: gesucht wird die Fläche, in der der Tipp liegt, und ihr Tipp
   * fällt heraus. Das gehört in ein Ref und nicht in den Zustand – es wird
   * nur beim nächsten Tipp gelesen und soll kein Neuzeichnen auslösen.
   */
  const teilmasken = useRef<Uint8Array[]>([]);

  /**
   * Die Auswahl aus allen angetippten Stellen neu rechnen.
   *
   * Aus den Tipps und der Stufe entsteht die Auswahl immer von Neuem, statt
   * sie schrittweise zu verändern. Nur so ändert „Weniger dazunehmen" die
   * Auswahl auch wieder zurück – wüchse sie nur, wäre der Weg eine
   * Einbahnstraße.
   */
  const motivWaehlen = useCallback(
    (punkte: Array<{ x: number; y: number }>, stufe: number) => {
      if (!muster || !raster || punkte.length === 0) {
        teilmasken.current = [];
        setAuswahl(null);
        return;
      }
      const masken: Uint8Array[] = [];
      let ergebnis: Auswahl | null = null;
      for (const punkt of punkte) {
        const teil = motivAuswaehlen(
          raster,
          muster.breite,
          muster.hoehe,
          muster.palette,
          punkt.x,
          punkt.y,
          stufe,
        );
        masken.push(teil.maske);
        ergebnis = ergebnis ? auswahlVereinen(ergebnis, teil, muster.breite) : teil;
      }
      teilmasken.current = masken;
      setAuswahl(ergebnis);
    },
    [muster, raster],
  );

  /**
   * Tipps und die dazu gerechneten Flächen zusammen vergessen.
   *
   * Beides muss immer gemeinsam verschwinden. Bliebe eine Fläche liegen,
   * ohne dass es den Tipp dazu noch gibt, dann träfe der nächste Tipp
   * darauf und wollte ein Element abwählen, das gar nicht mehr ausgewählt
   * ist – für die Nutzerin sähe es aus, als täte der Tipp nichts.
   */
  const tippsVergessen = useCallback(() => {
    teilmasken.current = [];
    setTipps([]);
  }, []);

  /** „Mehr dazunehmen" und „Weniger": eine Stufe weiter, Auswahl neu rechnen. */
  const aehnlichkeitAendern = (richtung: 1 | -1) => {
    const neueStufe = stufeBegrenzen(aehnlichkeit + richtung);
    if (neueStufe === aehnlichkeit) return;
    setAehnlichkeit(neueStufe);
    motivWaehlen(tipps, neueStufe);
  };

  /** Nichts mehr ausgewählt – auch die gemerkten Flächen sind dann hinfällig. */
  const auswahlAufheben = useCallback(() => {
    setAuswahl(null);
    setGewaehltePlatzierung(null);
    tippsVergessen();
  }, [tippsVergessen]);

  /**
   * Einen Schritt zurück – der eine Knopf für alles.
   *
   * Liegt ein Stück in der Hand, geht es dort Zug um Zug zurück. Ist kein Zug
   * mehr übrig, wird es losgelassen: ein aufgenommenes Motiv liegt dann wieder
   * genau da, wo es lag. Früher war der Knopf währenddessen gesperrt – also
   * gerade dann, wenn sich etwas verschoben hatte.
   */
  const zuruecknehmen = useCallback(() => {
    if (vorschau) {
      const davor = vorschau.verlauf[vorschau.verlauf.length - 1];
      if (davor) {
        setVorschau({ ...vorschau, ...davor, verlauf: vorschau.verlauf.slice(0, -1) });
      } else {
        setVorschau(null);
        alleWeg();
      }
      return;
    }
    if (!kannRueckgaengig) return;
    rueckgaengig();
    // Der Rahmen um ein angefasstes Motiv stünde sonst noch an der Stelle,
    // von der es gerade verschwunden ist.
    if (gewaehltePlatzierung) auswahlAufheben();
  }, [vorschau, kannRueckgaengig, rueckgaengig, gewaehltePlatzierung, auswahlAufheben, alleWeg]);

  const vorwaerts = useCallback(() => {
    if (vorschau || !kannWiederholen) return;
    wiederholen();
    if (gewaehltePlatzierung) auswahlAufheben();
  }, [vorschau, kannWiederholen, wiederholen, gewaehltePlatzierung, auswahlAufheben]);

  /**
   * Escape räumt auf, Strg+Z nimmt zurück, Strg+Y holt wieder.
   *
   * Was markiert ist, ist auf dem Bildschirm blau umrandet, und wer damit
   * fertig ist, sucht den Weg zurück. „Auswahl aufheben" steht zwar in der
   * Spalte, aber nur wenn man im richtigen Reiter ist – Escape geht immer.
   *
   * Der Reihe nach: Liegt ein Stück zum Einsetzen bereit, ist **das** das
   * Vordringliche und wird abgebrochen; sonst fällt die Auswahl weg. Zwei
   * Dinge auf einmal wegzuräumen wäre für die Nutzerin nicht mehr
   * nachvollziehbar.
   *
   * Steht ein Fenster offen, gehört Escape dem Fenster (siehe `Dialog.tsx`) –
   * sonst schlösse ein einziger Tastendruck das Fenster und hübe zugleich
   * eine Auswahl auf, die man gar nicht gemeint hat. Dasselbe gilt, während
   * in einem Feld geschrieben wird.
   */
  const einFensterOffen =
    vergleichOffen ||
    garnwechsel !== null ||
    farbeDazuOffen ||
    farbeErsetzen !== null ||
    kiOffen ||
    kiBildOffen ||
    motivNameOffen ||
    motivZumLoeschen !== null;

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (einFensterOffen) return;
      const buchstabe = e.ctrlKey || e.metaKey ? e.key.toLowerCase() : "";
      const zurueck = buchstabe === "z" && !e.shiftKey;
      const vor = buchstabe === "y" || (buchstabe === "z" && e.shiftKey);
      if (e.key !== "Escape" && !zurueck && !vor) return;
      const ziel = e.target as HTMLElement | null;
      if (ziel && (ziel.tagName === "INPUT" || ziel.tagName === "TEXTAREA" || ziel.isContentEditable)) {
        return;
      }
      if (zurueck || vor) {
        e.preventDefault();
        if (zurueck) zuruecknehmen();
        else vorwaerts();
        return;
      }
      if (vorschau) {
        setVorschau(null);
        alleWeg();
        return;
      }
      auswahlAufheben();
    };
    window.addEventListener("keydown", taste);
    return () => window.removeEventListener("keydown", taste);
  }, [einFensterOffen, vorschau, auswahlAufheben, alleWeg, zuruecknehmen, vorwaerts]);

  /**
   * Ein anderes Werkzeug wählen.
   *
   * Dabei springt die Bedienspalte auf „Bearbeiten": dort stehen die Knöpfe,
   * die zu dem neuen Werkzeug gehören. Wer in der Garnliste steht und den
   * Pinsel nimmt, will als Nächstes malen und nicht die Liste weiterlesen.
   */
  const werkzeugWaehlen = (neu: Werkzeug) => {
    setWerkzeug(neu);
    setBereich("bearbeiten");
  };

  /**
   * Das Stück, wie es gerade auf der Leinwand liegt: die Quelle auf der
   * gewählten Stufe. Gerechnet wird nur, wenn sich Quelle oder Stufe
   * ändern – beim bloßen Verschieben bleibt es dasselbe.
   */
  const vorschauQuelle = vorschau?.quelle ?? null;
  const vorschauStufe = vorschau?.stufe ?? STUECK_STUFE_NORMAL;
  const vorschauWinkel = vorschau?.winkel ?? 0;
  /** Die Quelle im gewählten Winkel – Grundlage für Maße und Stufen. */
  const vorschauBasis = useMemo(
    () => (vorschauQuelle ? drehenGrad(vorschauQuelle, vorschauWinkel) : null),
    [vorschauQuelle, vorschauWinkel],
  );
  const vorschauStueck = useMemo(
    () => (vorschauBasis ? skalieren(vorschauBasis, STUECK_STUFEN[vorschauStufe]) : null),
    [vorschauBasis, vorschauStufe],
  );

  /**
   * Ein eingesetztes Motiv anfassen: es wird umrandet, und rechts steht, was
   * sich damit tun lässt.
   */
  const platzierungAnfassen = useCallback(
    (p: Platzierung) => {
      if (!muster) return;
      setGewaehltePlatzierung(p.id);
      setAuswahl(
        auswahlAusMaske(
          platzierungMaske(p, platzierungen, muster.bearbeitung, muster.breite * muster.hoehe),
          muster.breite,
        ),
      );
      tippsVergessen();
    },
    [muster, platzierungen, tippsVergessen],
  );

  /**
   * Ein eingesetztes Motiv wieder aufnehmen – auf Wunsch gleich um ein paar
   * Felder versetzt, wenn es mit demselben Zug schon gezogen wird.
   *
   * Zurückgegeben wird nur, was dem Motiv heute noch gehört: wo darübergemalt
   * wurde oder ein zweites Motiv liegt, hat die spätere Arbeit das Sagen. An
   * den eigenen Feldern kommt zum Vorschein, was vor dem Einsetzen da war.
   *
   * Ist das Motiv unberührt, wird seine **Vorlage** wieder aufgenommen und
   * nicht das, was auf dem Muster steht: nur so bleibt es beim Vergrößern und
   * Drehen so scharf wie beim ersten Mal. Das gilt auch, wenn ein anderes
   * Motiv darüberliegt – der verdeckte Teil ginge sonst verloren.
   */
  const platzierungAufnehmen = useCallback(
    (p: Platzierung, umX = 0, umY = 0): { x: number; y: number } | null => {
      if (!muster || !raster) return null;

      const vorlage = unberuehrt(p, platzierungen, muster.bearbeitung) ? p.quelle : null;
      const stueck =
        vorlage ??
        platzierungAlsAusschnitt(
          p,
          platzierungen,
          raster,
          muster.bearbeitung,
          muster.breite,
          muster.palette,
        );
      if (!stueck) {
        melden(t("editor.motivWegGemalt"), "fehler");
        return null;
      }

      // Die Vorlage liegt, wo sie abgelegt wurde; was vom Muster gelesen
      // wurde, fängt bei seinem ersten Stich an.
      const x = vorlage ? (p.lageX ?? p.x0) : p.x0;
      const y = vorlage ? (p.lageY ?? p.y0) : p.y0;
      setVorschau({
        quelle: stueck,
        // Eine unberührte Vorlage kommt mit ihrer Stufe und ihrem Winkel
        // zurück; was vom Muster gelesen wurde, liegt schon so, wie es liegt.
        stufe: vorlage ? p.stufe : STUECK_STUFE_NORMAL,
        winkel: vorlage ? p.winkel : 0,
        x: x + umX,
        y: y + umY,
        ausMotiv: p.ausMotiv,
        name: p.name,
        aufgenommen: p,
        verlauf: [],
      });
      setGewaehltePlatzierung(null);
      setAuswahl(null);
      tippsVergessen();
      melden(t("editor.einsetzenMeldung"));
      return { x, y };
    },
    [muster, raster, platzierungen, melden, t, tippsVergessen],
  );

  // ---------------------------------------------------------------------
  // Zeigerbehandlung
  // ---------------------------------------------------------------------
  const zeiger = useCallback(
    (e: Zeigerereignis) => {
      if (!muster || !raster) return;
      const { breite, hoehe } = muster;

      // Ein abgebrochener Zug – zum Beispiel, weil ein zweiter Finger
      // dazugekommen ist und jetzt gezoomt wird – schreibt nichts fest.
      if (e.abbruch) {
        spur.current = [];
        rechteckStart.current = null;
        schiebeGriff.current = null;
        ziehKandidat.current = null;
        setMalSpur(null);
        if (werkzeug === "freihand" || werkzeug === "rechteck") setAuswahl(null);
        return;
      }

      // Liegt eine Einfügevorschau, verschiebt jeder Zug nur sie.
      if (vorschau) {
        if (e.beginn) {
          schiebeGriff.current = { dx: e.x - vorschau.x, dy: e.y - vorschau.y, neu: true };
        }
        const griff = (schiebeGriff.current ??= { dx: 0, dy: 0, neu: true });
        // Ein Zipfel bleibt immer auf dem Muster: ganz hinausgeschoben wäre
        // das Stück nicht mehr zu sehen und nicht mehr zu greifen.
        const w = vorschauStueck?.w ?? 1;
        const h = vorschauStueck?.h ?? 1;
        const x = Math.max(1 - w, Math.min(breite - 1, e.x - griff.dx));
        const y = Math.max(1 - h, Math.min(hoehe - 1, e.y - griff.dy));
        if (x === vorschau.x && y === vorschau.y) return;
        // Ein ganzer Zug ist ein Schritt zurück und nicht jedes Feld einzeln.
        const merken = griff.neu === true;
        griff.neu = false;
        setVorschau((v) =>
          v ? { ...v, x, y, verlauf: merken ? [...v.verlauf, lageVon(v)] : v.verlauf } : v,
        );
        return;
      }

      switch (werkzeug) {
        case "schieben":
          // Das Schieben erledigt die Arbeitsfläche selbst.
          return;

        case "motiv": {
          if (!e.beginn) {
            const griff = ziehKandidat.current;
            if (!griff || (e.x === griff.x && e.y === griff.y)) return;
            const lage = platzierungAufnehmen(
              griff.platzierung,
              e.x - griff.x,
              e.y - griff.y,
            );
            // Der Rest des Zuges verschiebt das Stück, das jetzt in der Hand
            // liegt – gegriffen dort, wo der Finger aufgesetzt hat.
            if (lage) schiebeGriff.current = { dx: griff.x - lage.x, dy: griff.y - lage.y };
            else ziehKandidat.current = null;
            return;
          }
          ziehKandidat.current = null;
          const getippt = e.y * breite + e.x;

          /**
           * Zuerst: liegt hier ein **eingesetztes** Motiv?
           *
           * Dann ist es das, was die Nutzerin meint. Sie hat es selbst dorthin
           * gelegt, es ist als Ganzes bekannt, und ein Tipp darauf soll es
           * wieder anfassbar machen – nicht eine Farbfläche auswählen, die
           * zufällig darunterliegt. Was nicht eingesetzt wurde, wird wie
           * bisher über die Farbe ausgewählt.
           */
          const eingesetzt = platzierungBeiFeld(platzierungen, getippt, muster.bearbeitung);
          if (eingesetzt) {
            platzierungAnfassen(eingesetzt);
            ziehKandidat.current = { platzierung: eingesetzt, x: e.x, y: e.y };
            return;
          }
          setGewaehltePlatzierung(null);

          // Jeder Tipp nimmt ein Element dazu. Wer auf ein schon
          // ausgewähltes tippt, nimmt es wieder heraus – dasselbe Tun in
          // beide Richtungen, ohne Schalter, den man erst finden muss.
          const feld = e.y * breite + e.x;
          const schonDrin = teilmasken.current.findIndex((maske) => maske[feld] === 1);
          const punkte =
            schonDrin >= 0
              ? tipps.filter((_, i) => i !== schonDrin)
              : [...tipps, { x: e.x, y: e.y }];
          setTipps(punkte);
          motivWaehlen(punkte, aehnlichkeit);
          return;
        }

        case "flaeche": {
          if (!e.beginn) return;
          setGewaehltePlatzierung(null);
          // Ein anderes Auswahlwerkzeug setzt die Auswahl neu. Was die
          // Motivsuche sich gemerkt hat, gehört dann nicht mehr zu dem, was
          // auf der Leinwand umrandet ist.
          if (tipps.length > 0) tippsVergessen();
          setAuswahl(gleicheFlaecheAuswaehlen(raster, breite, e.x, e.y));
          return;
        }

        case "rechteck": {
          if (e.beginn) {
            setGewaehltePlatzierung(null);
            rechteckStart.current = { x: e.x, y: e.y };
            if (tipps.length > 0) tippsVergessen();
          }
          const start = rechteckStart.current;
          if (!start) return;
          setAuswahl(rechteckAuswaehlen(breite, hoehe, start.x, start.y, e.x, e.y));
          if (!e.gedrueckt) rechteckStart.current = null;
          return;
        }

        case "freihand": {
          if (e.beginn) {
            setGewaehltePlatzierung(null);
            spur.current = [];
            if (tipps.length > 0) tippsVergessen();
          }
          spur.current.push({ x: e.x, y: e.y });
          if (e.gedrueckt) {
            // Während des Ziehens nur die Spur zeigen, damit man sieht,
            // wo man schon war. Erst beim Loslassen wird das Innere gefüllt.
            const maske = new Uint8Array(breite * hoehe);
            let anzahl = 0;
            for (let i = 1; i < spur.current.length; i++) {
              for (const f of linieFelder(
                spur.current[i - 1].x,
                spur.current[i - 1].y,
                spur.current[i].x,
                spur.current[i].y,
              )) {
                if (f.x < 0 || f.y < 0 || f.x >= breite || f.y >= hoehe) continue;
                const feld = f.y * breite + f.x;
                if (!maske[feld]) anzahl++;
                maske[feld] = 1;
              }
            }
            setAuswahl({ maske, x0: 0, y0: 0, x1: breite - 1, y1: hoehe - 1, anzahl });
          } else {
            setAuswahl(freihandAuswahl(breite, hoehe, spur.current));
            spur.current = [];
          }
          return;
        }

        case "malen": {
          // Ohne eine einzige Farbe – die leere Kanwa, bevor etwas gewählt
          // wurde – gäbe der Pinsel eine Nummer auf, die es nicht gibt.
          // Statt nichts zu tun, geht das Fenster auf, in dem man eine wählt.
          if (muster.palette.length === 0) {
            if (!e.gedrueckt) setFarbeDazuOffen(true);
            return;
          }
          const bisher = e.beginn ? new Map<number, number>() : new Map(malSpur ?? []);
          const vorheriges = spur.current[spur.current.length - 1];
          const felder =
            vorheriges && !e.beginn
              ? linieFelder(vorheriges.x, vorheriges.y, e.x, e.y)
              : [{ x: e.x, y: e.y }];
          for (const f of felder) {
            if (f.x < 0 || f.y < 0 || f.x >= breite || f.y >= hoehe) continue;
            bisher.set(f.y * breite + f.x, farbeSicher);
          }
          spur.current = e.gedrueckt ? [{ x: e.x, y: e.y }] : [];

          if (e.gedrueckt) {
            setMalSpur(bisher);
          } else {
            const indizes = [...bisher.keys()];
            felderAendern(
              indizes.length > 1 ? "schrittname.gemalt" : "schrittname.einStichGemalt",
              indizes,
              indizes.map((i) => bisher.get(i) as number),
            );
            setMalSpur(null);
          }
          return;
        }

        case "fuellen": {
          if (muster.palette.length === 0) {
            if (!e.gedrueckt) setFarbeDazuOffen(true);
            return;
          }
          if (!e.beginn) return;
          const flaecheAuswahl = gleicheFlaecheAuswaehlen(raster, breite, e.x, e.y);
          if (flaecheAuswahl.anzahl === 0) return;
          const { indizes, werte } = auswahlFuellen(flaecheAuswahl, farbeSicher);
          felderAendern("schrittname.flaecheGefaerbt", indizes, werte);
          return;
        }
      }
    },
    [
      muster,
      raster,
      vorschau,
      vorschauStueck,
      werkzeug,
      farbeSicher,
      malSpur,
      felderAendern,
      tipps,
      tippsVergessen,
      aehnlichkeit,
      motivWaehlen,
      platzierungen,
      platzierungAnfassen,
      platzierungAufnehmen,
    ],
  );

  /** Ein Tipp mit der Hand: trifft er ein eingesetztes Motiv, ist es gemeint. */
  const handTipp = ({ x, y }: { x: number; y: number }) => {
    if (!muster) return;
    const p = platzierungBeiFeld(platzierungen, y * muster.breite + x, muster.bearbeitung);
    if (p) platzierungAnfassen(p);
    else if (gewaehltePlatzierung) auswahlAufheben();
  };

  // Was auf der Leinwand steht: das zusammengeführte Raster, überlagert von
  // dem Pinselstrich, der gerade noch gezogen wird.
  //
  // Wird ein eingesetztes Motiv gerade umgelegt, ist es an seiner alten Stelle
  // nicht zu sehen – darunter steht, was vorher dort war.
  const aufgenommen = vorschau?.aufgenommen ?? null;
  const anzeigeRaster = useMemo(() => {
    if (!raster || !muster) return raster;
    if (aufgenommen) {
      const kopie = Uint16Array.from(raster);
      const { indizes, werte } = platzierungAufheben(
        aufgenommen,
        platzierungen,
        muster.bearbeitung,
      );
      indizes.forEach((feld, i) => {
        kopie[feld] = werte[i] >= 0 ? werte[i] : muster.basis[feld];
      });
      return kopie;
    }
    if (!malSpur || malSpur.size === 0) return raster;
    const kopie = Uint16Array.from(raster);
    for (const [feld, wert] of malSpur) kopie[feld] = wert;
    return kopie;
  }, [raster, malSpur, muster, aufgenommen, platzierungen]);

  /**
   * Die Garnliste, wie sie angezeigt wird: nur Farben, die auch vorkommen.
   * -------------------------------------------------------------------------
   *
   * Leere Farben entstehen ganz von selbst: ein Motiv aus einem anderen Muster
   * bringt seine Farben mit, und wer es danach verschiebt, überdeckt oder
   * wieder abnimmt, lässt sie ohne einen einzigen Stich zurück. Am Ende standen
   * sechsundsechzig Garne in der Liste, dreizehn davon mit null Stichen – und
   * beim Einkaufen sucht man Garne, die im Muster gar nicht vorkommen.
   *
   * Deshalb fallen sie von selbst heraus, ohne Knopf und ohne Nachfrage: die
   * Liste zeigt, was gestickt wird. Zwei bleiben trotzdem stehen, obwohl sie
   * keinen Stich haben:
   *
   *   - die **gewählte** Farbe – mit ihr soll ja gerade gemalt werden;
   *   - jede von Hand **dazugenommene**, solange sie noch unbenutzt ist. Wer
   *     sich auf der leeren Kanwa erst vier Garne zurechtlegt und dann malt,
   *     soll seine Auswahl vorfinden und nicht drei verschwundene Farben.
   *
   * Sobald so eine Farbe den ersten Stich hat, zählt für sie wieder die Regel:
   * wird sie später vollständig übermalt, geht auch sie.
   *
   * Aus der Palette des Musters genommen werden sie dabei *nicht*. Dort hängt
   * das Rückgängig-Machen daran: wer einen Pinselstrich zurücknimmt, bekommt
   * die alten Stiche wieder, und deren Farbe muss es dann noch geben – sonst
   * käme statt ihrer leerer Stoff zum Vorschein. Sie sind nur nicht zu sehen
   * und tauchen von allein wieder auf, sobald wieder ein Stich auf sie fällt.
   */
  const paletteJetzt = useMemo(
    () =>
      paletteGezaehlt.filter(
        (e) => e.stiche > 0 || e.index === farbeSicher || frischeNoch.includes(e.index),
      ),
    [paletteGezaehlt, farbeSicher, frischeNoch],
  );

  /** Das Muster, wie es an die KI geht – mit frisch gezählten Farben. */
  const kiVorlage = useMemo(
    () =>
      muster && raster
        ? { breite: muster.breite, hoehe: muster.hoehe, raster, palette: paletteGezaehlt }
        : null,
    [muster, raster, paletteGezaehlt],
  );

  /** Wie viele Felder bleiben frei, werden also nicht gestickt? */
  const freieStellen = useMemo(() => (raster ? freieFelder(raster) : 0), [raster]);
  /**
   * Lässt sich davon etwas wieder sticken? Auf einer leeren Kanwa ist alles
   * frei, ohne dass je etwas weggelassen wurde – dort täte der Knopf nichts.
   */
  const etwasWeggelassen = useMemo(
    () => (muster ? muster.basis.some((f, i) => f !== LEER && muster.bearbeitung[i] === LEER) : false),
    [muster],
  );

  // ---------------------------------------------------------------------
  // Aktionen
  // ---------------------------------------------------------------------
  const auswahlKopieren = () => {
    if (!muster || !raster || !auswahl || auswahl.anzahl === 0) return;
    const stueck = ausschnittHerausloesen(raster, muster.breite, auswahl, muster.palette);
    if (!stueck) return;
    setZwischenablage(stueck);
    melden(t("editor.kopiertMeldung", { anzahl: zahl(auswahl.anzahl) }), "erfolg");
  };

  const einfuegenStarten = (
    stueck: Ausschnitt,
    ausMotiv = false,
    name: string | null = null,
    /** Wo die Mitte des Stückes liegen soll – sonst in der Mitte des Musters. */
    mitte?: { mitteX: number; mitteY: number },
  ) => {
    if (!muster) return;
    setVorschau({
      quelle: stueck,
      stufe: STUECK_STUFE_NORMAL,
      winkel: 0,
      ausMotiv,
      name,
      aufgenommen: null,
      verlauf: [],
      x: Math.max(0, Math.floor((mitte?.mitteX ?? muster.breite / 2) - stueck.w / 2)),
      y: Math.max(0, Math.floor((mitte?.mitteY ?? muster.hoehe / 2) - stueck.h / 2)),
    });
    setAuswahl(null);
    tippsVergessen();
    melden(t("editor.einsetzenMeldung"));
  };

  const vorschauFestschreiben = () => {
    if (!muster || !vorschau || !vorschauStueck) return;
    const { indizes, werte } = ausschnittEinsetzen(
      vorschauStueck,
      muster.breite,
      muster.hoehe,
      vorschau.x,
      vorschau.y,
    );

    // Liegt kein einziger Stich auf dem Muster, gibt es nichts einzusetzen –
    // das Stück bleibt in der Hand, statt spurlos zu verschwinden.
    if (indizes.length === 0) {
      melden(t("editor.einsetzenMeldung"));
      return;
    }

    /**
     * Wurde ein liegendes Motiv umgelegt, kommt es in **demselben** Schritt
     * von seiner alten Stelle weg. Ein „Rückgängig" bringt es dorthin zurück.
     */
    const alt = vorschau.aufgenommen;
    const weg = alt
      ? platzierungAufheben(alt, platzierungen, muster.bearbeitung)
      : { indizes: [], werte: [] };
    const danach = new Map<number, number>(weg.indizes.map((feld, i) => [feld, weg.werte[i]]));
    const vorher = indizes.map((feld) => danach.get(feld) ?? muster.bearbeitung[feld]);
    indizes.forEach((feld, i) => danach.set(feld, werte[i]));

    /**
     * Das Stück wird nicht nur ins Raster geschrieben, sondern **gemerkt**:
     * wo es liegt, was dort vorher stand und aus welcher Vorlage es kam.
     * Damit bleibt es ein Motiv und wird nicht zu einer Handvoll gefärbter
     * Felder – ein Tipp darauf nimmt es später wieder auf.
     */
    const platzierung = platzierungAnlegen(
      indizes,
      vorher,
      werte,
      muster.breite,
      {
        lageX: vorschau.x,
        lageY: vorschau.y,
        ausMotiv: vorschau.ausMotiv,
        name: vorschau.name,
        quelle: vorschau.quelle,
        stufe: vorschau.stufe,
        winkel: vorschau.winkel,
      },
    );
    // An genau dieselbe Stelle zurückgelegt: dann ändert sich nichts, und
    // das Motiv bleibt das, das es war.
    const geaendert = [...danach].some(([feld, wert]) => muster.bearbeitung[feld] !== wert);
    if (geaendert) {
      felderAendern(alt ? "schrittname.stueckVerschoben" : "schrittname.stueckEingesetzt", [...danach.keys()], [...danach.values()], [
        ...(alt ? ausStapelNehmen(platzierungen, alt) : platzierungen),
        platzierung,
      ]);
    }
    setGewaehltePlatzierung(geaendert || !alt ? platzierung.id : alt.id);

    // Ein eingesetztes Motiv ist ein großer Schritt und wird gesichert.
    const warMotiv = vorschau.ausMotiv;
    setVorschau(null);
    setAuswahl(null);
    alleWeg();
    if (warMotiv) {
      window.setTimeout(() => void standAnlegen("staende.motivEingesetzt"), 0);
    }
  };

  /** Das eingesetzte Motiv, das gerade angefasst ist – falls es noch da ist. */
  const platzierungJetzt = useMemo(() => {
    if (!gewaehltePlatzierung || !muster) return null;
    return platzierungen.find((p) => p.id === gewaehltePlatzierung) ?? null;
  }, [gewaehltePlatzierung, platzierungen, muster]);

  /**
   * Zwei Farben zusammenlegen.
   * -------------------------------------------------------------------------
   *
   * „Eine Farbe ersetzen" heißt hier: jeder Stich dieser Farbe bekommt eine
   * andere, und die alte verschwindet aus der Liste. Das ist der Weg von
   * sechsundsechzig Garnen auf zwanzig – zwei Rottöne, die nebeneinander
   * ohnehin gleich aussehen, werden einer.
   *
   * Das ist etwas anderes als „anderes Garn": dort behält die Farbe ihren
   * Platz in der Liste und bekommt nur eine andere Rolle Garn zugewiesen.
   */
  const farbeZusammenlegen = (ziel: number) => {
    if (!muster || !raster || farbeErsetzen === null) return;
    const alt = farbeErsetzen;
    setFarbeErsetzen(null);
    if (ziel === alt) return;

    const indizes: number[] = [];
    for (let i = 0; i < raster.length; i++) {
      if (raster[i] === alt) indizes.push(i);
    }
    if (indizes.length > 0) {
      felderAendern(
        "schrittname.farbeErsetzt",
        indizes,
        indizes.map(() => ziel),
      );
    }
    // Aus der Palette genommen wird die alte Farbe nicht: ohne Stiche steht sie
    // ohnehin nicht mehr in der Liste, und wer die Zusammenlegung rückgängig
    // macht, bekommt seine Stiche in ihrer Farbe wieder statt leeren Stoffs.
    setFrischeFarben((bisher) => bisher.filter((index) => index !== alt));
    setFarbe(ziel);

    const name = (index: number) => {
      const eintrag = muster.palette.find((e) => e.index === index);
      return eintrag?.garn ? `${eintrag.garn.marke} ${eintrag.garn.code}` : t("legende.eigeneFarbe");
    };
    melden(
      t("editor.farbeErsetzt", {
        alt: name(alt),
        neu: name(ziel),
        anzahl: zahl(indizes.length),
      }),
      "erfolg",
    );
  };

  /** Liegt über dem angefassten Motiv ein anderes? */
  const motivVerdeckt = useMemo(
    () =>
      platzierungJetzt !== null &&
      muster !== null &&
      istVerdeckt(platzierungJetzt, platzierungen, muster.bearbeitung),
    [platzierungJetzt, platzierungen, muster],
  );

  /** Das angefasste Motiv über alle anderen legen. */
  const platzierungNachVorn = () => {
    if (!muster || !platzierungJetzt) return;
    const { indizes, werte, liste } = nachVorn(
      platzierungJetzt,
      platzierungen,
      muster.bearbeitung,
    );
    felderAendern("schrittname.motivNachVorn", indizes, werte, liste);
    // Die Umrandung zeigt danach das ganze Motiv und nicht nur den Teil, der
    // vorher herausschaute.
    const bearbeitung = Int16Array.from(muster.bearbeitung);
    indizes.forEach((feld, i) => (bearbeitung[feld] = werte[i]));
    setAuswahl(
      auswahlAusMaske(
        platzierungMaske(liste[liste.length - 1], liste, bearbeitung, bearbeitung.length),
        muster.breite,
      ),
    );
    melden(t("editor.motivNachVornFertig"), "erfolg");
  };

  /** Ein eingesetztes Motiv wieder wegnehmen – darunter kommt das Alte zurück. */
  const platzierungEntfernen = () => {
    if (!muster || !platzierungJetzt) return;
    const p = platzierungJetzt;
    const { indizes, werte } = platzierungAufheben(p, platzierungen, muster.bearbeitung);
    if (indizes.length === 0) return;
    felderAendern("schrittname.motivWeggenommen", indizes, werte, ausStapelNehmen(platzierungen, p));
    setGewaehltePlatzierung(null);
    setAuswahl(null);
    tippsVergessen();
    melden(t("editor.motivWeggenommen"), "erfolg");
  };

  /**
   * Um 45° oder 90° weiterdrehen.
   *
   * Gedreht wird nicht das, was liegt, sondern immer die Vorlage im neuen
   * Winkel: zwei halbe Vierteldrehungen ergeben so die saubere
   * Vierteldrehung, und achtmal 45° bringen das Motiv unversehrt dorthin
   * zurück, wo es angefangen hat.
   *
   * Schräg gestellt wird das Stück breiter (eine Raute braucht ihre
   * Diagonale). Damit es dabei nicht vom Fleck rutscht, den die Nutzerin
   * gerade getroffen hat, wächst es um seine Mitte – wie beim Vergrößern.
   */
  const vorschauDrehen = (schritt: number) => {
    setVorschau((v) => {
      if (!v) return v;
      const winkel = (v.winkel + schritt + 360) % 360;
      const alt = skalierteMasse(drehenGrad(v.quelle, v.winkel), STUECK_STUFEN[v.stufe]);
      const jetzt = skalierteMasse(drehenGrad(v.quelle, winkel), STUECK_STUFEN[v.stufe]);
      return {
        ...v,
        verlauf: [...v.verlauf, lageVon(v)],
        winkel,
        x: Math.round(v.x + (alt.w - jetzt.w) / 2),
        y: Math.round(v.y + (alt.h - jetzt.h) / 2),
      };
    });
  };

  /**
   * Spiegeln – an dem, was zu sehen ist, und nicht an der Vorlage.
   *
   * Ist das Stück schräg gestellt, dreht sich der Winkel beim Spiegeln mit
   * um (aus 45° wird 315°). Ohne das kippte ein gespiegeltes Motiv zur
   * anderen Seite weg, obwohl die Nutzerin nur die Seiten tauschen wollte.
   */
  const vorschauSpiegeln = (richtung: "waagerecht" | "senkrecht") => {
    setVorschau((v) =>
      v
        ? {
            ...v,
            verlauf: [...v.verlauf, lageVon(v)],
            quelle:
              richtung === "waagerecht"
                ? spiegelnWaagerecht(v.quelle)
                : spiegelnSenkrecht(v.quelle),
            winkel: (360 - v.winkel) % 360,
          }
        : v,
    );
  };

  /**
   * Eine Stufe größer oder kleiner.
   *
   * Das Stück wächst um seine Mitte herum und nicht von der linken oberen
   * Ecke aus – sonst rutschte es bei jedem Tipp vom Fleck, den man gerade
   * getroffen hat.
   */
  /**
   * Wächst darf ein Stück, solange es ins Muster passt – darüber wäre der
   * größte Teil davon ohnehin abgeschnitten. Zurück auf seine eigene Größe
   * kommt es aber immer: ein Motiv, das schon von Haus aus größer ist als
   * das Muster, ließe sich sonst verkleinern und nie wieder herstellen.
   */
  const stufeErlaubt = (stufe: number): boolean => {
    if (!vorschau || !vorschauBasis || !muster) return false;
    if (stufe < 0 || stufe >= STUECK_STUFEN.length) return false;
    if (STUECK_STUFEN[stufe] <= 100) return true;
    const masse = skalierteMasse(vorschauBasis, STUECK_STUFEN[stufe]);
    return masse.w <= muster.breite && masse.h <= muster.hoehe;
  };

  const kannStueckKleiner = vorschau ? stufeErlaubt(vorschau.stufe - 1) : false;
  const kannStueckGroesser = vorschau ? stufeErlaubt(vorschau.stufe + 1) : false;

  const vorschauSkalieren = (richtung: 1 | -1) => {
    setVorschau((v) => {
      if (!v) return v;
      const neu = v.stufe + richtung;
      if (neu < 0 || neu >= STUECK_STUFEN.length) return v;
      const gedreht = drehenGrad(v.quelle, v.winkel);
      const alt = skalierteMasse(gedreht, STUECK_STUFEN[v.stufe]);
      const jetzt = skalierteMasse(gedreht, STUECK_STUFEN[neu]);
      return {
        ...v,
        verlauf: [...v.verlauf, lageVon(v)],
        stufe: neu,
        x: Math.round(v.x + (alt.w - jetzt.w) / 2),
        y: Math.round(v.y + (alt.h - jetzt.h) / 2),
      };
    });
  };

  const auswahlFaerben = () => {
    if (!auswahl || auswahl.anzahl === 0) return;
    const { indizes, werte } = auswahlFuellen(auswahl, farbeSicher);
    felderAendern("schrittname.auswahlGefaerbt", indizes, werte);
  };

  /**
   * Freistellen: nur das Ausgewählte wird gestickt, alles andere bleibt
   * blanker Stoff.
   *
   * Es wird nichts gelöscht und nichts abgeschnitten – die Felder bekommen
   * nur den Vermerk „hier nicht sticken". Deshalb genügt hier auch keine
   * Rückfrage, sondern der Hinweis, dass ein Tipp auf „Rückgängig" alles
   * zurückholt. Das Muster behält seine Größe; nur das Motiv steht darin.
   */
  const nurAuswahlBehalten = () => {
    if (!auswahl || auswahl.anzahl === 0) return;
    const { indizes, werte } = nurAuswahlSticken(auswahl);
    if (indizes.length === 0) return;
    felderAendern("schrittname.freigestellt", indizes, werte);
    setAuswahl(null);
    tippsVergessen();
    melden(t("editor.nurDasGestickt"), "erfolg");
  };

  /** Der umgekehrte Weg: genau das Ausgewählte bleibt frei. */
  const auswahlWeglassen = () => {
    if (!auswahl || auswahl.anzahl === 0) return;
    const { indizes, werte } = auswahlNichtSticken(auswahl);
    if (indizes.length === 0) return;
    felderAendern("schrittname.nichtGestickt", indizes, werte);
    setAuswahl(null);
    tippsVergessen();
    melden(t("editor.auswahlWeggelassen"), "erfolg");
  };

  /** Alle freien Stellen wieder sticken. */
  const wiederAllesSticken = () => {
    if (!muster) return;
    const { indizes, werte } = allesWiederSticken(muster.bearbeitung);
    if (indizes.length === 0) return;
    felderAendern("schrittname.wiederGestickt", indizes, werte);
    melden(t("editor.wiederAllesGestickt"), "erfolg");
  };

  const motivWirdGespeichert = useRef(false);
  const motivMerken = async () => {
    if (!muster || !raster || !auswahl || auswahl.anzahl === 0) return;
    const stueck = ausschnittHerausloesen(raster, muster.breite, auswahl, muster.palette);
    if (!stueck) return;
    // Zweimal getippt ist trotzdem nur ein Motiv.
    if (motivWirdGespeichert.current) return;
    motivWirdGespeichert.current = true;
    const gespeichert = await motivSpeichern(
      motivName.trim() || t("motive.ohneNamen"),
      stueck,
    );
    motivWirdGespeichert.current = false;
    setMotivNameOffen(false);
    setMotivName("");
    if (gespeichert) {
      setMotive((liste) => [gespeichert, ...liste]);
      melden(t("editor.motivGemerkt", { name: gespeichert.name }), "erfolg");
    } else {
      melden(t("motive.fehlerMerken"), "fehler");
    }
  };

  /**
   * Ein Motiv einsetzen – mitsamt seinen Farben.
   *
   * Im Raster steht je Feld nur die *Nummer* einer Farbe, und dieselbe Nummer
   * bedeutet in einem anderen Muster einen anderen Ton. Deshalb werden die
   * Farben des Motivs erst in die Palette dieses Musters übernommen und die
   * Feldnummern darauf umgeschrieben; sonst käme die Rose grün heraus – und
   * auf einer leeren Kanwa, deren Palette noch keine einzige Farbe hat,
   * überhaupt nicht.
   */
  const motivEinsetzen = async (motiv: Motiv) => {
    if (!muster) return;
    const stueck = await motivHolen(motiv);
    if (!stueck) {
      melden(t("motive.fehlerHolen"), "fehler");
      return;
    }
    mitFarbenEinsetzen(stueck, motiv.name);
  };

  /** Was die KI am Muster geändert hat, übernehmen – als **ein** Schritt. */
  const kiBildUebernehmen = (aenderung: Aenderung) => {
    if (!muster) return;
    if (aenderung.palette !== muster.palette) paletteErsetzen(aenderung.palette);
    felderAendern("schrittname.kiBild", aenderung.indizes, aenderung.werte);
    setAuswahl(null);
    tippsVergessen();
    melden(t("kibild.fertig"), "erfolg");
    window.setTimeout(() => void standAnlegen("staende.kiBild"), 0);
  };

  const mitFarbenEinsetzen = (
    stueck: Ausschnitt,
    name: string | null,
    mitte?: { mitteX: number; mitteY: number },
  ) => {
    if (!muster) return;
    const uebernommen = ausschnittUebernehmen(muster.palette, stueck);
    if (uebernommen.palette !== muster.palette) {
      paletteErsetzen(uebernommen.palette);
      const dazu = uebernommen.palette.length - muster.palette.length;
      if (dazu > 0) melden(t("editor.farbenAusMotiv", { anzahl: zahl(dazu) }));
    }
    einfuegenStarten(uebernommen.stueck, true, name, mitte);
  };

  /**
   * Eine Farbe dazunehmen, die im Muster noch gar nicht vorkommt.
   *
   * Gebraucht wird das auf der leeren Kanwa – dort fängt die Palette bei null
   * an –, aber auch sonst: wer einen Stern in einer Farbe sticken will, die
   * das Foto nicht hergab, holt sie sich hier aus dem Garnkatalog.
   */
  const farbeDazunehmen = (garn: GarnMitVorrat) => {
    if (!muster) return;
    const angaben = {
      id: garn.id,
      marke: garn.marke,
      code: garn.code,
      name: garn.name,
      hex: garn.hex,
      L: garn.L,
      a: garn.a,
      b: garn.b,
    };
    const ergebnis = farbeAnhaengen(muster.palette, {
      hex: garn.hex,
      L: garn.L,
      a: garn.a,
      b: garn.b,
      garn: angaben,
    });
    setFarbeDazuOffen(false);
    if (!ergebnis) {
      melden(t("editor.farbeVoll"), "fehler");
      return;
    }
    if (ergebnis.palette !== muster.palette) paletteErsetzen(ergebnis.palette);
    // Sie bleibt in der Liste stehen, bis sie benutzt wird: wer sich mehrere
    // Garne zurechtlegt, soll sie alle wiederfinden.
    setFrischeFarben((bisher) =>
      bisher.includes(ergebnis.index) ? bisher : [...bisher, ergebnis.index],
    );
    setFarbe(ergebnis.index);
    melden(
      t("editor.farbeDazugenommen", {
        marke: garn.marke,
        code: garn.code,
        name: garnname(garn.name, garn.hex, t),
      }),
      "erfolg",
    );
  };

  /**
   * Einen früheren Stand wiederherstellen. Der alte Stand wird zum Elternteil
   * des nächsten – die neuere Arbeit bleibt als eigener Zweig erhalten.
   */
  const standWiederherstellen = async (stand: Stand) => {
    if (!muster) return;
    const inhalt = await standHolen(stand);
    if (!inhalt) {
      melden(t("staende.fehlerHolen"), "fehler");
      return;
    }
    const geklappt = await standUebernehmen(stand, {
      breite: inhalt.breite,
      hoehe: inhalt.hoehe,
      basis: inhalt.basis,
      bearbeitung: inhalt.bearbeitung,
      palette: inhalt.palette,
      kennzahlen: kennzahlenBerechnen(
        zusammenfuehren(inhalt.basis, inhalt.bearbeitung),
        inhalt.breite,
      ),
      farbenVorher: inhalt.palette.length,
      farbenNachher: inhalt.palette.length,
      garneZusammengelegt: 0,
      // Ein wiederhergestellter Stand gehört weiter zum selben Bild.
      bildKennung: muster.bildKennung,
    }, inhalt.platzierungen);
    if (!geklappt) {
      melden(t("staende.fehlerMerken"), "fehler");
      return;
    }
    setAuswahl(null);
    setGewaehltePlatzierung(null);
    tippsVergessen();
    melden(t("editor.standWiederher"), "erfolg");
  };

  const standGemerkt = async () => {
    const geklappt = await standAnlegen("staende.vonHandGemerkt", true);
    if (geklappt) melden(t("editor.standGemerkt"), "erfolg");
    if (!geklappt) melden(t("staende.fehlerMerken"), "fehler");
  };

  /**
   * Eine Farbe der Legende von Hand auf ein anderes Garn setzen.
   *
   * Die Hexwerte der Hersteller sind Näherungen. Wer die Garnkarte vor sich
   * hat, sieht manchmal, dass ein anderer Ton besser passt – deshalb muss
   * jede Farbe von Hand änderbar sein, und die Änderung bleibt erhalten.
   */
  const garnSetzen = async (garn: GarnMitVorrat) => {
    if (!muster || garnwechsel === null) return;
    // Gesucht wird über die Nummer der Farbe, nicht über ihre Stelle in der
    // Liste – nach dem Zusammenlegen oder Dazunehmen ist das zweierlei.
    if (!muster.palette.some((e) => e.index === garnwechsel)) return;

    const neuePalette = muster.palette.map((eintrag) =>
      eintrag.index === garnwechsel
        ? {
            ...eintrag,
            hex: garn.hex,
            L: garn.L,
            a: garn.a,
            b: garn.b,
            garn: {
              id: garn.id,
              marke: garn.marke,
              code: garn.code,
              name: garn.name,
              hex: garn.hex,
              L: garn.L,
              a: garn.a,
              b: garn.b,
            },
          }
        : eintrag,
    );
    paletteErsetzen(neuePalette);
    setGarnwechsel(null);
    melden(
      t("editor.garnGewechselt", {
        marke: garn.marke,
        code: garn.code,
        name: garnname(garn.name, garn.hex, t),
      }),
      "erfolg",
    );

    // Früher ging das gewechselte Garn zusätzlich in eine eigene Tabelle.
    // Das ist nicht mehr nötig: die Palette gehört zum Muster, wird laufend
    // mitgeschrieben und liegt in jedem gespeicherten Stand mit drin.
  };

  const motivWirklichLoeschen = async () => {
    if (!motivZumLoeschen) return;
    const weg = await motivLoeschen(motivZumLoeschen);
    if (weg) setMotive((liste) => liste.filter((m) => m.id !== motivZumLoeschen.id));
    else melden(t("motive.fehlerLoeschen"), "fehler");
    setMotivZumLoeschen(null);
  };

  // ---------------------------------------------------------------------

  // Noch wird nachgesehen, woran zuletzt gearbeitet wurde.
  if (!bereit) {
    return (
      <Seite titel={t("editor.titel")}>
        <p className="text-[1.05rem] text-gedaempft">{t("allgemein.wirdGeholt")}</p>
      </Seite>
    );
  }

  if (!muster || !anzeigeRaster || !ausDiesemBild) {
    /* Das Foto ist da, das Muster wird gerade daraus gerechnet. Zu sehen ist
       hier das Foto selbst: es ist das, was die Nutzerin eben ausgesucht hat,
       und sie sieht sofort, dass sie das richtige erwischt hat. */
    if (bild && !rechnenGescheitert) {
      return (
        <Seite
          titel={t("editor.titel")}
          erklaerung={t("editor.wirdErstellt", { name: bild.name })}
          fuss={
            <KnopfLink art="neben" href="/schritt/einstellungen">
              {t("editor.zurueckGroesse")}
            </KnopfLink>
          }
        >
          <div className="flex flex-col gap-6">
            <Rechenfortschritt fortschritt={fortschritt} />
            {/* Kein next/image: die Adresse ist eine Objekt-URL aus dem
                Browser der Nutzerin. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={bild.vorschauUrl}
              alt={bild.name}
              className="mx-auto max-h-[45vh] max-w-full rounded-xl border border-linie"
            />
          </div>
        </Seite>
      );
    }

    return (
      <Seite
        titel={t("editor.titel")}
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
  const hatAuswahl = (auswahl?.anzahl ?? 0) > 0;
  const werkzeugJetzt = werkzeugFinden(werkzeug);
  const farbeJetzt = paletteJetzt.find((e) => e.index === farbeSicher) ?? paletteJetzt[0];
  /** Wohin ein neu gezeichnetes Motiv kommt: auf die Auswahl, wenn es eine gibt. */
  const kiZiel = zielbereich(muster.breite, muster.hoehe, auswahl);
  const masse = t("editor.masse", {
    breite: String(muster.breite),
    hoehe: String(muster.hoehe),
    cmBreite: cmText(breiteCm, landeskennung),
    cmHoehe: cmText(hoeheCm, landeskennung),
    zaehlung: String(einstellungen.stoffzaehlung),
  });

  /** Was der große Knopf als Nächstes zurücknimmt. */
  const zurueckWas: Textschluessel | null = vorschau
    ? vorschau.verlauf.length > 0
      ? "editor.zurueckZug"
      : vorschau.aufgenommen
        ? "editor.zurueckAnPlatz"
        : "editor.zurueckNichtEinsetzen"
    : letzterSchrittTitel;

  const zurueckKnoepfe = (
    <>
      <button
        type="button"
        onClick={zuruecknehmen}
        disabled={!vorschau && !kannRueckgaengig}
        className="flex min-h-[56px] items-center gap-3 rounded-xl border-2 border-hauptaktion bg-white px-4 sm:min-h-[72px] sm:px-5 py-1 text-left text-hauptaktion shadow-[0_2px_10px_rgba(0,0,0,0.15)] hover:bg-gewaehlt active:translate-y-[1px] disabled:cursor-not-allowed disabled:border-linie disabled:text-gedaempft disabled:shadow-none disabled:hover:bg-white"
      >
        <Bogenpfeil />
        <span>
          <span className="block text-[1.1rem] leading-tight font-bold sm:text-[1.3rem]">
            {t("editor.rueckgaengig")}
          </span>
          {zurueckWas ? (
            <span className="block text-[0.9rem] leading-tight text-gedaempft">{t(zurueckWas)}</span>
          ) : null}
        </span>
      </button>
      {kannWiederholen && !vorschau ? (
        <Knopf
          art="neben"
          klein
          onClick={vorwaerts}
          title={naechsterSchrittTitel ? t(naechsterSchrittTitel) : undefined}
        >
          {t("editor.wiederholen")}
        </Knopf>
      ) : null}
    </>
  );

  // Breit schweben sie mit über der Leinwand. Auf dem Handy verdeckten sie dort
  // ein Drittel des Musters und stehen deshalb darunter.
  const ansichtSchalter = (
    <>
      <Sichtknopf onClick={() => setMitStichen((a) => !a)} gedrueckt={mitStichen}>
        {mitStichen ? t("editor.sticheAus") : t("editor.sticheAn")}
      </Sichtknopf>
      {/* Gitter und Symbole werden auch über der Stickansicht
          gezeichnet – beides ist das, wonach abgezählt wird. Ihre
          Schalter bleiben deshalb überall bedienbar. */}
      <Sichtknopf onClick={() => setMitSymbolen((a) => !a)} gedrueckt={mitSymbolen}>
        {mitSymbolen ? t("editor.symboleAus") : t("editor.symboleAn")}
      </Sichtknopf>
      <Sichtknopf
        onClick={() => setMitLinien((a) => !a)}
        gedrueckt={!mitLinien}
      >
        {mitLinien ? t("editor.gitterAus") : t("editor.gitterAn")}
      </Sichtknopf>
    </>
  );

  return (
    <Seite
      dicht
      ohneKopf
      titel={t("editor.titel")}
      fuss={
        /* Flach und in einer Zeile: was früher zweizeilige Knöpfe mit dem
           Namen des letzten Schrittes waren, steht jetzt in der Sprechblase
           am Knopf. Die Zeile darunter fehlte dem Muster. */
        <>
          <div className="flex flex-wrap items-center gap-2">
            <KnopfLink art="neben" klein href="/schritt/einstellungen" className="max-sm:hidden">
              {t("editor.einSchrittZurueck")}
            </KnopfLink>
            {/* Schmal liegt die Leinwand über der Bedienung und rollt weg;
                die Fußleiste bleibt immer stehen. */}
            <div className="flex gap-2 lg:hidden">{zurueckKnoepfe}</div>
          </div>
          {/* Liegt noch ein Stück in der Hand, wird es dort eingesetzt, wo es
              zu sehen ist – auf dem Ausdruck soll stehen, was hier steht. */}
          <KnopfLink
            art="haupt"
            href="/schritt/drucken"
            onClick={() => {
              if (vorschau) vorschauFestschreiben();
            }}
          >
            <Kurztext kurz={t("allgemein.weiter")}>{t("editor.weiterDrucken")}</Kurztext>
          </KnopfLink>
        </>
      }
    >
      {/*
        Drei Spalten: ganz links die Werkzeuge, in der Mitte die Arbeitsfläche
        mit dem Muster, rechts die Bedienung. Getrennt sind sie durch
        Haarlinien und nicht durch gerahmte Kästen – der Bildschirm soll als
        ein Stück Arbeit lesbar sein und nicht als Stapel Karten.

        Die Arbeitsfläche bekommt allen Platz, der übrig bleibt: sie hat keine
        eigene Kopfzeile mehr, keine Knopfleiste darüber und keine Rollbalken.
        Vergrößert und verschoben wird im Bild selbst.

        Unter 1024 Punkten Breite liegt alles untereinander: die Werkzeuge als
        Streifen oben, darunter die Leinwand mit fester Höhe, darunter die
        Bedienung.
      */}
      <div className="flex h-full min-h-0 flex-col overflow-y-auto border-t border-linie lg:grid lg:grid-cols-[auto_minmax(0,1fr)_420px] lg:overflow-hidden">
        <Werkzeugleiste gewaehlt={werkzeug} onWaehlen={werkzeugWaehlen} />

        <Arbeitsflaeche
          ansicht={ansicht}
          breite={muster.breite}
          hoehe={muster.hoehe}
          raster={anzeigeRaster}
          palette={muster.palette}
          mitLinien={mitLinien}
          mitSymbolen={mitSymbolen}
          mitStichen={mitStichen}
          auswahl={auswahl?.maske ?? null}
          vorschau={
            vorschau && vorschauStueck
              ? {
                  x: vorschau.x,
                  y: vorschau.y,
                  w: vorschauStueck.w,
                  h: vorschauStueck.h,
                  daten: vorschauStueck.daten,
                  maske: vorschauStueck.maske,
                }
              : null
          }
          onZeiger={zeiger}
          onTipp={handTipp}
          schieben={werkzeug === "schieben" && !vorschau}
          beschriftung={t("editor.leinwandBeschriftung", {
            breite: String(muster.breite),
            hoehe: String(muster.hoehe),
          })}
          className="h-[62svh] shrink-0 lg:h-auto lg:shrink"
        >
          {/* Die Knöpfe für die Ansicht schweben über der Leinwand, unten
              links. Als eigene Zeile über dem Bild haben sie achtzig Punkte
              Höhe gekostet – und sie gehören ohnehin ans Bild und nicht in
              die Bedienspalte. */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2">
            {/* Groß und direkt am Muster: in der Fußleiste war der Knopf klein
                und wurde übersehen. Nicht oben links – dort legen sich die
                Meldungen darüber, gerade beim Verschieben. */}
            <div className="pointer-events-auto hidden items-center gap-2 lg:flex">
              {zurueckKnoepfe}
            </div>
            <div className="pointer-events-auto flex flex-wrap gap-1 rounded-lg border border-linie bg-white/95 p-1 shadow-[0_2px_10px_rgba(0,0,0,0.12)]">
              <Sichtknopf onClick={ansicht.kleiner} name={t("editor.kleiner")} disabled={!ansicht.kannKleiner}>
                <Kurztext kurz="−">{t("editor.kleiner")}</Kurztext>
              </Sichtknopf>
              <Sichtknopf onClick={ansicht.groesser} name={t("editor.groesser")} disabled={!ansicht.kannGroesser}>
                <Kurztext kurz="+">{t("editor.groesser")}</Kurztext>
              </Sichtknopf>
              <Sichtknopf onClick={ansicht.ganzZeigen}>{t("editor.allesZeigen")}</Sichtknopf>
              <div className="contents max-sm:hidden">{ansichtSchalter}</div>
            </div>
          </div>
        </Arbeitsflaeche>

        {/* --- Die Bedienung ----------------------------------------------

            Breit ist die Spalte eine eigene, in sich rollende Säule neben der
            Leinwand – dafür `min-h-0`, sonst würde sie das Fenster sprengen.

            Schmal liegt sie unter der Leinwand, und dort galt dasselbe
            `min-h-0`: in einer Flexspalte mit begrenzter Höhe schrumpfte sie
            damit auf sechsunddreißig Punkte zusammen. Die Regler waren
            gezeichnet, aber abgeschnitten – man kam schlicht nicht an sie
            heran. Schmal darf sie deshalb nicht schrumpfen: sie bekommt ihre
            volle Höhe, und gerollt wird im Rahmen darum. */}
        <aside className="flex shrink-0 flex-col border-t border-linie bg-white lg:min-h-0 lg:shrink lg:border-t-0 lg:border-l">
          <div className="grid grid-cols-3 gap-1.5 border-b border-linie px-4 py-1.5 sm:hidden">
            {ansichtSchalter}
          </div>
          {vorschau ? (
            /* Solange ein Stück eingesetzt wird, verdrängt es alles andere –
               es gibt dann genau eine Sache zu tun. */
            <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              <Abschnitt titel={t("editor.stueckEinsetzen")} hinweis={t("editor.stueckSchieben")}>
                {/* Größe: zwei Knöpfe und darunter, was dabei herauskommt.
                    Die Zentimeter stehen dabei, weil bei einem Motiv genau
                    das die Frage ist – ob es auf den Stoff passt.

                    Ein Kreuz aus vier Knöpfen zum feldweisen Rücken stand
                    hier einmal darüber. Verschoben wird mit dem Finger, das
                    kann jede – die neun Kästchen haben nur Platz gekostet
                    und den Blick vom Muster weggezogen. */}
                <div className="grid grid-cols-2 gap-2">
                  <Knopf
                    art="neben"
                    klein
                    onClick={() => vorschauSkalieren(-1)}
                    disabled={!kannStueckKleiner}
                  >
                    {t("editor.stueckKleiner")}
                  </Knopf>
                  <Knopf
                    art="neben"
                    klein
                    onClick={() => vorschauSkalieren(1)}
                    disabled={!kannStueckGroesser}
                  >
                    {t("editor.stueckGroesser")}
                  </Knopf>
                </div>
                {vorschauStueck ? (
                  <p aria-live="polite" className="mt-2 text-[1rem] text-gedaempft">
                    {t("editor.stueckMasse", {
                      breite: String(vorschauStueck.w),
                      hoehe: String(vorschauStueck.h),
                      cmBreite: cmText(
                        sticheInCm(vorschauStueck.w, einstellungen.stoffzaehlung),
                        landeskennung,
                      ),
                      cmHoehe: cmText(
                        sticheInCm(vorschauStueck.h, einstellungen.stoffzaehlung),
                        landeskennung,
                      ),
                    })}
                  </p>
                ) : null}

                {/* Zwei Drehknöpfe nebeneinander: 45° für alles, was schräg
                    stehen soll (eine Raute, ein gekipptes Herz), 90° für den
                    geraden Vierteldreh. Der Hinweis darunter steht nur, wenn
                    das Stück wirklich schräg liegt – dann sind die Treppen an
                    den Kanten zu sehen, und die Nutzerin soll wissen, dass
                    das kein Fehler ist, sondern das Raster. */}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Knopf art="neben" klein onClick={() => vorschauDrehen(45)}>
                    {t("editor.achteldrehung")}
                  </Knopf>
                  <Knopf art="neben" klein onClick={() => vorschauDrehen(90)}>
                    {t("editor.vierteldrehung")}
                  </Knopf>
                  <Knopf art="neben" klein onClick={() => vorschauSpiegeln("waagerecht")}>
                    {t("editor.spiegelnWaagerecht")}
                  </Knopf>
                  <Knopf art="neben" klein onClick={() => vorschauSpiegeln("senkrecht")}>
                    {t("editor.spiegelnSenkrecht")}
                  </Knopf>
                </div>
                {vorschau.winkel % 90 !== 0 ? (
                  <p className="mt-2 text-[1rem] text-gedaempft">
                    {t("editor.schraegHinweis", { winkel: String(vorschau.winkel) })}
                  </p>
                ) : null}
              </Abschnitt>

              <Abschnitt>
                <div className="flex flex-wrap gap-3">
                  <Knopf art="haupt" onClick={vorschauFestschreiben}>
                    {t("editor.hierEinsetzen")}
                  </Knopf>
                  <Knopf
                    art="neben"
                    onClick={() => {
                      setVorschau(null);
                      alleWeg();
                    }}
                  >
                    {t("allgemein.abbrechen")}
                  </Knopf>
                </div>
              </Abschnitt>
            </div>
          ) : (
            <>
              {/*
                Ganz oben steht, womit gerade gearbeitet wird und was ein Tipp
                ins Muster bewirkt – und zwar über den Reitern, damit es auch
                dann noch dasteht, wenn man in der Garnliste blättert. Das war
                die Frage, auf die die alte Oberfläche keine Antwort gab:
                „Was soll ich hier eigentlich tun?"
              */}
              <div className="shrink-0 border-b border-linie">
                <button
                  type="button"
                  onClick={() => setHinweisOffen((offen) => !offen)}
                  aria-expanded={hinweisOffen}
                  aria-controls="werkzeugerklaerung"
                  className="flex min-h-[56px] w-full items-center gap-3 px-5 py-2 text-left hover:bg-hinweis"
                >
                  {/* Zwei Zeilen fest: die Werkzeugnamen sind verschieden
                      lang, „Gleiche Fläche auswählen" bricht in der schmalen
                      Spalte um, „Malen" nicht. Ohne festen Platz rückten
                      Reiterzeile und Winkel bei jedem Werkzeugwechsel eine
                      Zeile auf und ab. */}
                  <h2 className="flex min-h-[2.6rem] min-w-0 flex-1 items-center text-[1.15rem] font-bold leading-tight">
                    {t(werkzeugJetzt.titel)}
                  </h2>
                  {/* Ein Winkel statt eines Wortes: er zeigt, wohin es geht,
                      und kostet keine Zeile. Als Schriftzeichen („⌄") sprang
                      er beim Drehen, weil ein Glyph nicht in der Mitte seines
                      Kastens sitzt – gedreht wurde um einen Punkt, der neben
                      dem Zeichen lag. Als Zeichnung in einem festen Quadrat
                      dreht er sich um seine eigene Mitte und bleibt stehen,
                      wo er steht. */}
                  <span
                    aria-hidden
                    className={`grid h-6 w-6 shrink-0 place-items-center text-gedaempft transition-transform duration-200 ${
                      hinweisOffen ? "rotate-180" : ""
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M5 9l7 7 7-7" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    {hinweisOffen ? t("editor.hinweisZuklappen") : t("editor.hinweisAufklappen")}
                  </span>
                </button>
                {hinweisOffen ? (
                  <p id="werkzeugerklaerung" className="px-5 pb-3 text-[1rem] text-gedaempft">
                    {t(werkzeugJetzt.erklaerung)}
                  </p>
                ) : null}
              </div>

              {/* Ein eingesetztes Motiv bleibt ein Motiv: angetippt, steht hier,
                  was sich damit tun lässt. Über den Reitern und nicht in
                  „Ändern": eingesetzt wird aus „Gemerkt", und wer dort das
                  Motiv antippte, sah sonst nur den Rahmen und keinen Knopf. */}
              {platzierungJetzt ? (
                <div className="shrink-0 border-b border-linie">
                  <Abschnitt
                    titel={
                      platzierungJetzt.name
                        ? t("editor.motivAngefasstMitNamen", { name: platzierungJetzt.name })
                        : t("editor.motivAngefasstTitel")
                    }
                    hinweis={t("editor.motivAngefasstHinweis")}
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <Knopf
                        art="haupt"
                        klein
                        onClick={() => platzierungAufnehmen(platzierungJetzt)}
                      >
                        {t("editor.motivAnfassen")}
                      </Knopf>
                      <Knopf art="neben" klein onClick={platzierungEntfernen}>
                        {t("editor.motivWegnehmen")}
                      </Knopf>
                      {/* Der Knopf steht immer da und sagt selbst, warum er
                          gerade nichts zu tun hat. */}
                      <Knopf
                        art="neben"
                        klein
                        className="col-span-2"
                        onClick={platzierungNachVorn}
                        disabled={!motivVerdeckt}
                      >
                        {motivVerdeckt
                          ? t("editor.motivNachVorn")
                          : t("editor.motivSchonVorn")}
                      </Knopf>
                    </div>
                  </Abschnitt>
                </div>
              ) : null}

              <Bereichswahl
                bereiche={[
                  { schluessel: "bearbeiten", titel: t("bereich.bearbeiten") },
                  { schluessel: "garne", titel: t("bereich.garne") },
                  { schluessel: "muster", titel: t("bereich.muster") },
                  { schluessel: "gemerkt", titel: t("bereich.gemerkt") },
                ]}
                gewaehlt={bereich}
                onWaehlen={setBereich}
              >
                {bereich === "bearbeiten" ? (
                  <>
                    {werkzeug === "schieben" ? (
                      <Abschnitt titel={t("ansicht.titel")}>
                        <ul className="flex list-none flex-col gap-2 text-[1rem]">
                          <li>{t("ansicht.mausrad")}</li>
                          <li>{t("ansicht.ziehen")}</li>
                          <li>{t("ansicht.zweiFinger")}</li>
                          <li>{t("ansicht.leertaste")}</li>
                        </ul>
                      </Abschnitt>
                    ) : null}

                    {maltMitFarbe(werkzeug) ? (
                      <Abschnitt titel={t("editor.malfarbe")} hinweis={t("editor.malfarbeHinweis")}>
                        <Farbstreifen
                          palette={paletteJetzt}
                          gewaehlt={farbeSicher}
                          onWaehlen={setFarbe}
                        />
                        {farbeJetzt ? (
                          <p className="mt-3 text-[1rem]">
                            {t("editor.gewaehlteFarbe", {
                              garn: farbeJetzt.garn
                                ? `${farbeJetzt.garn.marke} ${farbeJetzt.garn.code} – ${garnname(
                                    farbeJetzt.garn.name,
                                    farbeJetzt.garn.hex,
                                    t,
                                  )}`
                                : t("legende.eigeneFarbe"),
                            })}
                          </p>
                        ) : null}
                        {/* Auch diese beiden stehen immer da und sind ohne
                            Auswahl nur grau – wie die Knöpfe im Abschnitt
                            darunter. Tauchten sie erst mit der Auswahl auf,
                            rückte alles darunter im selben Augenblick ein
                            Stück tiefer. */}
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <Knopf art="neben" klein onClick={auswahlFaerben} disabled={!hatAuswahl}>
                            {t("editor.auswahlFaerben")}
                          </Knopf>
                          <Knopf art="neben" klein onClick={auswahlAufheben} disabled={!hatAuswahl}>
                            {t("editor.auswahlAufheben")}
                          </Knopf>
                        </div>
                      </Abschnitt>
                    ) : null}

                    {waehltAus(werkzeug) ? (
                      <>
                      {werkzeug === "motiv" && platzierungen.length > 0 && !platzierungJetzt ? (
                        <p className="mb-3 border-l-[6px] border-linie bg-hinweis px-4 py-3 text-[1rem]">
                          {t("editor.motivTippHinweis")}
                        </p>
                      ) : null}
                      <Auswahlbereich
                        werkzeug={werkzeug}
                        auswahl={auswahl}
                        felderImMuster={muster.breite * muster.hoehe}
                        aehnlichkeit={aehnlichkeit}
                        hatTipps={tipps.length > 0}
                        onAehnlichkeit={aehnlichkeitAendern}
                        onNurDasSticken={nurAuswahlBehalten}
                        onWeglassen={auswahlWeglassen}
                        onFaerben={auswahlFaerben}
                        onKopieren={auswahlKopieren}
                        onAlsMotivMerken={() => {
                          setMotivName("");
                          setMotivNameOffen(true);
                        }}
                        onKiMotiv={() => setKiOffen(true)}
                        onKiBild={() => setKiBildOffen(true)}
                        onAufheben={auswahlAufheben}
                      />
                      </>
                    ) : null}

                    {/* Sobald etwas freigestellt ist, muss der Weg zurück
                        sichtbar sein – und zwar nicht nur über „Rückgängig",
                        das nach ein paar weiteren Schritten nicht mehr
                        hinreicht. */}
                    {etwasWeggelassen ? (
                      <Abschnitt
                        titel={t("editor.freieFelderTitel")}
                        hinweis={t("editor.freieFelder", { anzahl: zahl(freieStellen) })}
                      >
                        <Knopf art="neben" onClick={wiederAllesSticken} className="w-full">
                          {t("editor.wiederAllesSticken")}
                        </Knopf>
                      </Abschnitt>
                    ) : null}

                    {zwischenablage ? (
                      <Abschnitt
                        titel={t("editor.kopiert")}
                        hinweis={t("editor.kopiertHinweis", {
                          w: String(zwischenablage.w),
                          h: String(zwischenablage.h),
                        })}
                      >
                        <Knopf
                          art="neben"
                          onClick={() => einfuegenStarten(zwischenablage)}
                          className="w-full"
                        >
                          {t("editor.kopieEinfuegen")}
                        </Knopf>
                      </Abschnitt>
                    ) : null}
                  </>
                ) : null}

                {bereich === "garne" ? (
                  <Abschnitt
                    titel={t("editor.ihreGarne", { anzahl: String(paletteJetzt.length) })}
                    hinweis={t("editor.farbeHinweis")}
                  >
                    {/* Hier stehen die Farben, die im Muster wirklich
                        vorkommen – und die gerade gewählte, auch wenn mit ihr
                        noch kein Stich gemacht ist. Was leer geworden ist,
                        fällt von selbst heraus. */}
                    <Legende
                      palette={paletteJetzt}
                      gewaehlt={farbeSicher}
                      onWaehlen={setFarbe}
                      stoffzaehlung={einstellungen.stoffzaehlung}
                    />

                    {/* Eine Farbe, die es im Muster noch nicht gibt. Auf der
                        leeren Kanwa ist das der erste Schritt überhaupt. */}
                    {alleGarne.length > 0 ? (
                      <Knopf
                        art={paletteJetzt.length === 0 ? "haupt" : "neben"}
                        klein
                        className="mt-3 w-full"
                        onClick={() => setFarbeDazuOffen(true)}
                      >
                        {t("editor.farbeDazunehmen")}
                      </Knopf>
                    ) : null}

                    {/* Der Weg, die Liste kürzer zu machen: zwei ähnliche Töne
                        zusammenlegen. Die leeren Farben fallen von selbst
                        heraus. */}
                    {farbeJetzt && paletteJetzt.length > 1 ? (
                      <Knopf
                        art="neben"
                        klein
                        className="mt-3 w-full"
                        onClick={() => setFarbeErsetzen(farbeSicher)}
                      >
                        {t("editor.farbeErsetzen")}
                      </Knopf>
                    ) : null}

                    {/* Ein Knopf statt eines je Zeile: gewechselt wird das Garn
                        der Farbe, die gerade gewählt ist. Er sagt auch gleich,
                        um welche das geht. */}
                    {alleGarne.length > 0 && farbeJetzt ? (
                      <Knopf
                        art="neben"
                        klein
                        className="mt-3 w-full"
                        onClick={() => setGarnwechsel(farbeSicher)}
                      >
                        {t("legende.anderesGarnFuer", {
                          garn: farbeJetzt.garn
                            ? `${farbeJetzt.garn.marke} ${farbeJetzt.garn.code}`
                            : t("legende.eigeneFarbe"),
                        })}
                      </Knopf>
                    ) : null}
                    {freieStellen > 0 ? (
                      <p className="mt-3 text-[1rem] text-gedaempft">
                        {t("editor.freieFelder", { anzahl: zahl(freieStellen) })}
                      </p>
                    ) : null}
                    {/* Was und wie viel gekauft werden muss, steht damit schon
                        hier und nicht erst auf dem Ausdruck. */}
                    <p className="mt-3 border-t border-linie pt-3 text-[1rem] text-gedaempft">
                      {t("editor.garnbedarf", {
                        meter: meterText(
                          paletteJetzt.reduce(
                            (summe, e) =>
                              summe + garnlaengeMeter(e.stiche, einstellungen.stoffzaehlung),
                            0,
                          ),
                          landeskennung,
                        ),
                      })}
                    </p>
                  </Abschnitt>
                ) : null}

                {bereich === "muster" ? (
                  <>
                    <Abschnitt titel={t("kibild.abschnitt")} hinweis={t("kibild.abschnittText")}>
                      <Knopf
                        art="neben"
                        klein
                        className="w-full"
                        onClick={() => setKiBildOffen(true)}
                      >
                        {t(hatAuswahl ? "kibild.hierOeffnen" : "kibild.oeffnen")}
                      </Knopf>
                    </Abschnitt>
                    {/* Die Maße standen früher oben in der Kopfzeile und haben
                        dort nur Platz gekostet: sie ändern sich beim Arbeiten
                        nicht. Hier stehen sie bei allem anderen, was das
                        Muster als Ganzes betrifft. */}
                    <Abschnitt titel={t("editor.groesseTitel")}>
                      <p className="text-[1.05rem]">{masse}</p>
                    </Abschnitt>
                    {/* Der Regler rechnet das Muster aus dem Foto neu. Hinter
                        einer leeren Kanwa steht keines – dort gibt es nichts
                        zu glätten, und ein Regler, der nichts tut, wäre eine
                        Falle. */}
                    {bild ? (
                      <Abschnitt titel={t("glaettung.frage")}>
                        <Glaettungsregler
                          staerke={einstellungen.glaettungsstaerke}
                          laeuft={laeuft}
                          onAendern={glaettungSetzen}
                        />
                      </Abschnitt>
                    ) : (
                      <Abschnitt titel={t("editor.ohneFotoTitel")}>
                        <p className="text-[1.05rem] text-gedaempft">{t("editor.ohneFotoText")}</p>
                      </Abschnitt>
                    )}
                  </>
                ) : null}

                {bereich === "gemerkt" ? (
                  <>
                    <Abschnitt titel={t("staende.titel")}>
                      <Staendeleiste
                        musterId={musterId}
                        aktuelleVersion={versionId}
                        neuLaden={standZaehler}
                        onWiederherstellen={standWiederherstellen}
                        onMerken={standGemerkt}
                        onVergleichen={musterId ? () => setVergleichOffen(true) : undefined}
                      />
                    </Abschnitt>
                    <Abschnitt titel={t("motive.titel")}>
                      <Knopf
                        art="neben"
                        klein
                        className="mb-4 w-full"
                        onClick={() => setKiOffen(true)}
                      >
                        {t("ki.oeffnen")}
                      </Knopf>
                      <Motivliste
                        motive={motive}
                        laedt={motiveLaufen}
                        onEinsetzen={motivEinsetzen}
                        onLoeschen={setMotivZumLoeschen}
                      />
                    </Abschnitt>
                  </>
                ) : null}
              </Bereichswahl>
            </>
          )}
        </aside>
      </div>
      <Vergleich
        musterId={musterId}
        offen={vergleichOffen}
        startStandId={versionId}
        onSchliessen={() => setVergleichOffen(false)}
        onWiederherstellen={standWiederherstellen}
        onGeloescht={versionVergessen}
      />

      {/* Eine Farbe durch eine andere **aus diesem Muster** ersetzen. Die
          Auswahl ist deshalb die Legende selbst und nicht der Garnkatalog:
          gesucht wird ja der Ton, der schon da ist und den anderen
          mitnehmen kann. */}
      <Dialog
        offen={farbeErsetzen !== null}
        titel={t("editor.farbeErsetzenTitel", {
          garn: (() => {
            const alt = muster.palette.find((e) => e.index === farbeErsetzen);
            return alt?.garn ? `${alt.garn.marke} ${alt.garn.code}` : t("legende.eigeneFarbe");
          })(),
        })}
        text={t("editor.farbeErsetzenText")}
        bestaetigenText={t("allgemein.abbrechen")}
        nurSchliessen
        onBestaetigen={() => setFarbeErsetzen(null)}
        onAbbrechen={() => setFarbeErsetzen(null)}
      >
        {paletteJetzt.filter((e) => e.index !== farbeErsetzen).length === 0 ? (
          <Hinweis>{t("editor.keineAndereFarbe")}</Hinweis>
        ) : (
          <div className="max-h-[52vh] overflow-y-auto pr-1">
            <Legende
              palette={paletteJetzt.filter((e) => e.index !== farbeErsetzen)}
              onWaehlen={farbeZusammenlegen}
              stoffzaehlung={einstellungen.stoffzaehlung}
            />
          </div>
        )}
      </Dialog>

      <Dialog
        offen={farbeDazuOffen}
        titel={t("editor.farbeDazuTitel")}
        text={t("editor.farbeDazuText")}
        bestaetigenText={t("allgemein.fensterSchliessen")}
        nurSchliessen
        onBestaetigen={() => setFarbeDazuOffen(false)}
        onAbbrechen={() => setFarbeDazuOffen(false)}
      >
        <Garnwahl
          garne={alleGarne}
          markiert={(g) => muster.palette.some((e) => e.garn?.id === g.id)}
          markierungText={t("editor.schonInDerListe")}
          onWaehlen={farbeDazunehmen}
        />
      </Dialog>

      <Dialog
        offen={garnwechsel !== null}
        titel={t("editor.anderesGarnTitel")}
        text={t("editor.anderesGarnText")}
        bestaetigenText={t("allgemein.fensterSchliessen")}
        nurSchliessen
        onBestaetigen={() => setGarnwechsel(null)}
        onAbbrechen={() => setGarnwechsel(null)}
      >
        <Garnwahl
          garne={alleGarne}
          markiert={(g) => muster.palette.find((e) => e.index === garnwechsel)?.garn?.id === g.id}
          markierungText={t("garne.jetztGewaehlt")}
          onWaehlen={garnSetzen}
          hoehe="max-h-[40vh]"
        />
      </Dialog>

      {kiVorlage ? (
        <KiBild
          offen={kiBildOffen}
          vorlage={kiVorlage}
          auswahl={auswahl}
          garne={garne.length > 0 ? garne : alleGarne}
          onFertig={kiBildUebernehmen}
          onSchliessen={() => setKiBildOffen(false)}
        />
      ) : null}

      <KiMotiv
        offen={kiOffen}
        ziel={kiZiel}
        palette={paletteJetzt}
        garne={garne.length > 0 ? garne : alleGarne}
        onFertig={(stueck, name) => mitFarbenEinsetzen(stueck, name, kiZiel)}
        onSchliessen={() => setKiOffen(false)}
      />

      <Dialog
        offen={motivNameOffen}
        titel={t("editor.motivMerkenTitel")}
        text={t("editor.motivMerkenText")}
        bestaetigenText={t("editor.motivMerken")}
        onBestaetigen={motivMerken}
        onAbbrechen={() => setMotivNameOffen(false)}
      >
        <label htmlFor="motivname" className="mb-2 block text-[1.1rem] font-semibold">
          {t("editor.motivName")}
        </label>
        <input
          id="motivname"
          value={motivName}
          onChange={(e) => setMotivName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void motivMerken();
          }}
          placeholder={t("editor.motivNamePlatzhalter")}
          className="min-h-[60px] w-full rounded-xl border-2 border-tinte bg-white px-4 text-[1.15rem]"
        />
      </Dialog>

      <Dialog
        offen={motivZumLoeschen !== null}
        titel={t("editor.motivLoeschenTitel")}
        text={motivZumLoeschen ? t("editor.motivLoeschenText", { name: motivZumLoeschen.name }) : ""}
        bestaetigenText={t("allgemein.jaLoeschen")}
        bestaetigenArt="gefahr"
        abbrechenText={t("allgemein.behalten")}
        onBestaetigen={motivWirklichLoeschen}
        onAbbrechen={() => setMotivZumLoeschen(null)}
      />
    </Seite>
  );
}

/** Der gebogene Pfeil nach links, wie ihn jeder vom Zurücknehmen kennt. */
function Bogenpfeil() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="34"
      height="34"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <path d="M8.5 4.5 3.5 9.5l5 5" />
      <path d="M3.5 9.5h10.5a5.5 5.5 0 0 1 0 11H9" />
    </svg>
  );
}

/**
 * Ein Knopf der schwebenden Ansichtsleiste.
 *
 * Flacher als die Knöpfe der Bedienspalte (36 statt 56 Punkte), weil er auf
 * dem Muster liegt und davon so wenig wie möglich zudecken soll. Beschriftet
 * ist er trotzdem mit ganzen Wörtern – ein Lupensymbol allein wäre geraten.
 */
function Sichtknopf({
  onClick,
  name,
  disabled,
  gedrueckt,
  children,
}: {
  onClick: () => void;
  /** Für Vorleseprogramme, wenn nur ein Zeichen auf dem Knopf steht. */
  name?: string;
  disabled?: boolean;
  gedrueckt?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={name}
      aria-pressed={gedrueckt}
      className={`min-h-[36px] max-sm:min-h-[44px] max-sm:min-w-[44px] rounded-md border px-2 text-[0.75rem] leading-tight font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
        gedrueckt
          ? "border-hauptaktion bg-gewaehlt text-hauptaktion hover:bg-gewaehlt-tief"
          : "border-linie bg-white hover:bg-hinweis"
      }`}
    >
      {children}
    </button>
  );
}


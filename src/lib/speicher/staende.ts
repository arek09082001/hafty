"use client";

/**
 * Gespeicherte Stände – die Zeitreise durch ein Muster.
 * ---------------------------------------------------------------------------
 *
 * Jedes Mal, wenn ein Muster neu erzeugt wird, entsteht ein Schnappschuss:
 * Raster, Palette, ein kleines Vorschaubild und der Zeitpunkt. Die Nutzerin
 * kann Wochen später zu jedem davon zurück.
 *
 * Geschrieben wird immer zuerst in den Browser (IndexedDB): das geht ohne
 * Verbindung und dauert Millisekunden. Jeder neue Stand wird zusätzlich für
 * die Sicherung in der Ferne vorgemerkt (siehe abgleichliste.ts); ob es sie
 * gibt, entscheidet allein die Einrichtung – ohne sie bleibt alles wie
 * bisher auf dem Gerät.
 *
 * Aufgeräumt wird nach der Regel: die letzten 20 automatischen Stände
 * bleiben, gemerkte nie löschen, und ein Stand, an dem ein anderer als
 * Elternteil hängt, bleibt ebenfalls stehen – sonst risse der Baum
 * auseinander.
 */

import { hexNachRgb } from "@/lib/farbe/lab";
import { masseLesen, rasterPacken, rasterEntpacken } from "./rle";
import { browserdatenbank, entpacken, packen, LADEN_STAENDE } from "./browserspeicher";
import { vormerken } from "./abgleichliste";
import { paletteNachzaehlen } from "@/lib/muster/raster";
import type { Einstellungen, PalettenEintrag } from "@/lib/muster/typen";
import type { Platzierung } from "@/lib/muster/platzierung";
import { LANDESKENNUNG } from "@/lib/sprache/SprachProvider";
import type { Textschluessel } from "@/lib/sprache/texte";

/** So viele automatische Stände bleiben erhalten. Gemerkte nie löschen. */
const AUTOMATISCH_BEHALTEN = 20;

export type Stand = {
  id: string;
  musterId: string;
  elternId: string | null;
  /** Warum dieser Stand entstanden ist – als Textschlüssel. */
  beschriftung: Textschluessel;
  gemerkt: boolean;
  angelegtAm: string;
  farben: number;
  /**
   * Die Maße in Stichen. Stände aus der Zeit vor dem Vergleichen kennen sie
   * nicht – sie stecken dort nur im gepackten Raster. Dann bleibt hier
   * `null`, und die Maße stehen erst da, wenn der Stand geöffnet wird.
   */
  breite: number | null;
  hoehe: number | null;
  vorschauUrl: string | null;
  palette: PalettenEintrag[];
  einstellungen: Einstellungen | null;
};

export type StandInhalt = {
  breite: number;
  hoehe: number;
  basis: Uint16Array;
  bearbeitung: Int16Array;
  palette: PalettenEintrag[];
  /** Wo eingesetzte Motive liegen – bei älteren Ständen leer. */
  platzierungen: Platzierung[];
};

/** So liegt ein Stand in der Datenbank. */
export type Standsatz = {
  id: string;
  musterId: string;
  elternId: string | null;
  beschriftung: Textschluessel;
  gemerkt: boolean;
  angelegtAm: string;
  palette: PalettenEintrag[];
  /** Raster als RLE, danach zusammengedrückt. */
  raster: Uint8Array;
  vorschau: Blob | null;
  einstellungen: Einstellungen;
  /** Die Maße in Stichen, damit sie in der Liste stehen können. */
  breite?: number;
  hoehe?: number;
  /**
   * Wo in diesem Stand eingesetzte Motive liegen.
   *
   * Ohne sie wäre ein Motiv nach dem Wiederherstellen nur noch eine Handvoll
   * gefärbter Felder und ließe sich nicht mehr anfassen. Ältere Stände kennen
   * die Angabe nicht – dann ist sie einfach leer.
   */
  platzierungen?: Platzierung[];
};

/**
 * Ein Vorschaubild des Musters (höchstens 480 Bildpunkte an der langen
 * Kante). Es war lange halb so groß – das reichte für die Leiste, aber die
 * Kachelübersicht zeigt es inzwischen über vierhundert Punkte breit.
 */
export async function vorschauBauen(
  breite: number,
  hoehe: number,
  raster: Uint16Array,
  palette: PalettenEintrag[],
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;

  const klein = document.createElement("canvas");
  klein.width = breite;
  klein.height = hoehe;
  const kleinStift = klein.getContext("2d");
  if (!kleinStift) return null;

  const bild = kleinStift.createImageData(breite, hoehe);
  // Über die Nummer und nicht über die Stelle in der Liste: seit sich Farben
  // dazunehmen und zusammenlegen lassen, ist beides nicht mehr dasselbe.
  const farben: Array<[number, number, number] | undefined> = [];
  for (const p of palette) farben[p.index] = hexNachRgb(p.hex);
  for (let i = 0; i < raster.length; i++) {
    const farbe = farben[raster[i]] ?? [255, 255, 255];
    bild.data[i * 4] = farbe[0];
    bild.data[i * 4 + 1] = farbe[1];
    bild.data[i * 4 + 2] = farbe[2];
    bild.data[i * 4 + 3] = 255;
  }
  kleinStift.putImageData(bild, 0, 0);

  const faktor = Math.min(1, 480 / Math.max(breite, hoehe));
  const gross = document.createElement("canvas");
  gross.width = Math.max(1, Math.round(breite * faktor));
  gross.height = Math.max(1, Math.round(hoehe * faktor));
  const grossStift = gross.getContext("2d");
  if (!grossStift) return null;
  grossStift.imageSmoothingEnabled = false;
  grossStift.drawImage(klein, 0, 0, gross.width, gross.height);

  return new Promise((aufloesen) => gross.toBlob((b) => aufloesen(b), "image/png"));
}

/** Legt einen Stand an. Gibt es das Muster noch nicht, bekommt es hier seine Kennung. */
export async function standSichern(argumente: {
  musterId: string | null;
  elternId: string | null;
  name: string;
  beschriftung: Textschluessel;
  gemerkt: boolean;
  breite: number;
  hoehe: number;
  basis: Uint16Array;
  bearbeitung: Int16Array;
  raster: Uint16Array;
  palette: PalettenEintrag[];
  einstellungen: Einstellungen;
  quellbild: Blob | null;
  platzierungen?: Platzierung[];
}): Promise<{ musterId: string; standId: string } | null> {
  try {
    const db = await browserdatenbank();
    const musterId = argumente.musterId ?? crypto.randomUUID();
    const standId = crypto.randomUUID();

    const satz: Standsatz = {
      id: standId,
      musterId,
      elternId: argumente.elternId,
      beschriftung: argumente.beschriftung,
      gemerkt: argumente.gemerkt,
      angelegtAm: new Date().toISOString(),
      // Frisch gezählt, damit die Übersicht sagen kann, wie viele Farben
      // wirklich gestickt werden.
      palette: paletteNachzaehlen(argumente.palette, argumente.raster),
      raster: await packen(
        rasterPacken({
          breite: argumente.breite,
          hoehe: argumente.hoehe,
          basis: argumente.basis,
          bearbeitung: argumente.bearbeitung,
        }),
      ),
      vorschau: await vorschauBauen(
        argumente.breite,
        argumente.hoehe,
        argumente.raster,
        argumente.palette,
      ),
      einstellungen: argumente.einstellungen,
      breite: argumente.breite,
      hoehe: argumente.hoehe,
      platzierungen: argumente.platzierungen ?? [],
    };

    await db.put(LADEN_STAENDE, satz);
    // Für die Sicherung in der Ferne vormerken. Ob und wann sie stattfindet,
    // entscheidet lib/ferne – hier wird nur notiert, dass es sie noch nicht
    // gegeben hat.
    await vormerken("stand", standId);
    return { musterId, standId };
  } catch {
    return null;
  }
}

/** Alle Stände eines Musters, der neueste zuerst. */
export async function staendeLaden(musterId: string): Promise<Stand[]> {
  const db = await browserdatenbank();
  const saetze = (await db.getAllFromIndex(LADEN_STAENDE, "musterId", musterId)) as Standsatz[];
  const sortiert = saetze.sort((a, b) => b.angelegtAm.localeCompare(a.angelegtAm));
  return Promise.all(sortiert.map(masseNachtragen)).then((liste) => liste.map(alsStand));
}

/**
 * Stände von vor dem Vergleichen kennen ihre Maße nicht – sie stecken dort
 * nur im gepackten Raster. Ohne sie stünde in der Übersicht „0 × 0 Stiche".
 *
 * Geholt wird der Kopf der Rasterdatei (14 Byte), und das Ergebnis wandert
 * gleich in den Satz zurück: beim nächsten Mal steht es einfach da.
 */
async function masseNachtragen(satz: Standsatz): Promise<Standsatz> {
  if (satz.breite && satz.hoehe) return satz;
  try {
    const masse = masseLesen(await entpacken(satz.raster));
    if (!masse || masse.breite <= 0 || masse.hoehe <= 0) return satz;
    const ergaenzt = { ...satz, breite: masse.breite, hoehe: masse.hoehe };
    const db = await browserdatenbank();
    await db.put(LADEN_STAENDE, ergaenzt);
    return ergaenzt;
  } catch {
    // Klappt es nicht, fehlt eben die Angabe – der Stand selbst ist heil.
    return satz;
  }
}

/**
 * Aus einem abgelegten Satz das, was Listen und Leisten davon zeigen.
 *
 * Die Adresse des Vorschaubildes gilt nur, solange die Seite offen ist –
 * das genügt, sie wird ausschließlich fürs Anzeigen gebraucht.
 */
function alsStand(s: Standsatz): Stand {
  return {
    id: s.id,
    musterId: s.musterId,
    elternId: s.elternId,
    beschriftung: s.beschriftung,
    gemerkt: s.gemerkt,
    angelegtAm: s.angelegtAm,
    // Farben ohne einen einzigen Stich zählen nicht mit – im Editor stehen
    // sie auch nicht in der Liste.
    farben: s.palette.filter((e) => e.stiche > 0).length || s.palette.length,
    breite: s.breite ?? null,
    hoehe: s.hoehe ?? null,
    vorschauUrl: s.vorschau ? URL.createObjectURL(s.vorschau) : null,
    palette: s.palette,
    einstellungen: s.einstellungen ?? null,
  };
}

/** Nur die neuesten Stände eines Musters – für die Startseite. */
export async function staendeKurz(musterId: string, hoechstens: number): Promise<Stand[]> {
  try {
    const db = await browserdatenbank();
    const saetze = (await db.getAllFromIndex(LADEN_STAENDE, "musterId", musterId)) as Standsatz[];
    const neueste = saetze
      .sort((a, b) => b.angelegtAm.localeCompare(a.angelegtAm))
      .slice(0, hoechstens);
    return (await Promise.all(neueste.map(masseNachtragen))).map(alsStand);
  } catch {
    return [];
  }
}

/** Wie viele Stände es zu einem Muster gibt. */
export async function staendeZaehlen(musterId: string): Promise<number> {
  try {
    const db = await browserdatenbank();
    return await db.countFromIndex(LADEN_STAENDE, "musterId", musterId);
  } catch {
    return 0;
  }
}

/** Einen abgelegten Satz unverändert holen bzw. schreiben – für den Abgleich. */
export async function standSatzHolen(id: string): Promise<Standsatz | null> {
  try {
    const db = await browserdatenbank();
    return ((await db.get(LADEN_STAENDE, id)) as Standsatz | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function standSatzSchreiben(satz: Standsatz): Promise<void> {
  const db = await browserdatenbank();
  await db.put(LADEN_STAENDE, satz);
}

/** Den Inhalt eines Standes holen. */
export async function standHolen(stand: Stand): Promise<StandInhalt | null> {
  try {
    const db = await browserdatenbank();
    const satz = (await db.get(LADEN_STAENDE, stand.id)) as Standsatz | undefined;
    if (!satz) return null;
    const entpackt = rasterEntpacken(await entpacken(satz.raster));
    return { ...entpackt, palette: satz.palette, platzierungen: satz.platzierungen ?? [] };
  } catch {
    return null;
  }
}

/** „Diesen Stand merken" – der Schnappschuss wird dauerhaft geschützt. */
export async function standMerken(standId: string, gemerkt: boolean): Promise<boolean> {
  try {
    const db = await browserdatenbank();
    const satz = (await db.get(LADEN_STAENDE, standId)) as Standsatz | undefined;
    if (!satz) return false;
    await db.put(LADEN_STAENDE, { ...satz, gemerkt });
    await vormerken("stand", standId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Eine einzelne Version löschen.
 *
 * Hängt ein jüngerer Stand als Kind daran, bekommt er den Elternteil des
 * gelöschten – sonst risse der Baum an dieser Stelle auseinander und die
 * Herkunft der jüngeren Fassung wäre verloren.
 *
 * Der letzte Stand eines Musters lässt sich nicht löschen: ein Projekt ohne
 * jede Version stünde auf der Startseite und ließe sich nicht mehr öffnen.
 * Wer es ganz loswerden will, löscht dort das Projekt.
 */
export async function standLoeschen(standId: string): Promise<boolean> {
  try {
    const db = await browserdatenbank();
    const satz = (await db.get(LADEN_STAENDE, standId)) as Standsatz | undefined;
    if (!satz) return false;

    const geschwister = (await db.getAllFromIndex(
      LADEN_STAENDE,
      "musterId",
      satz.musterId,
    )) as Standsatz[];
    if (geschwister.length <= 1) return false;

    for (const kind of geschwister) {
      if (kind.elternId !== standId) continue;
      await db.put(LADEN_STAENDE, { ...kind, elternId: satz.elternId });
      await vormerken("stand", kind.id);
    }

    await db.delete(LADEN_STAENDE, standId);
    await vormerken("standLoeschung", `${satz.musterId}/${standId}`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Aufräumen: die letzten 20 automatischen Stände bleiben, gemerkte Stände
 * werden nie gelöscht. Auch ein Stand, an dem ein anderer als Elternteil
 * hängt, bleibt stehen – sonst risse der Baum auseinander.
 */
export async function aufraeumen(musterId: string): Promise<void> {
  try {
    const db = await browserdatenbank();
    const saetze = (await db.getAllFromIndex(LADEN_STAENDE, "musterId", musterId)) as Standsatz[];
    const eltern = new Set(saetze.map((s) => s.elternId).filter(Boolean) as string[]);

    const wegwerfbar = saetze
      .filter((s) => !s.gemerkt && !eltern.has(s.id))
      .sort((a, b) => b.angelegtAm.localeCompare(a.angelegtAm));

    for (const s of wegwerfbar.slice(AUTOMATISCH_BEHALTEN)) {
      await db.delete(LADEN_STAENDE, s.id);
    }
  } catch {
    // Aufräumen ist Kür. Klappt es nicht, bleibt eben ein Stand mehr liegen.
  }
}

/** Zeitpunkt eines Standes in der eingestellten Sprache. */
export function zeitpunktText(
  iso: string,
  t: (schluessel: Textschluessel, werte?: Record<string, string>) => string,
): string {
  const kennung = LANDESKENNUNG;
  const zeit = new Date(iso);
  const uhr = zeit.toLocaleTimeString(kennung, { hour: "2-digit", minute: "2-digit" });

  const heute = new Date();
  const gleicherTag = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (gleicherTag(zeit, heute)) return t("staende.heute", { uhr });

  const gestern = new Date(heute);
  gestern.setDate(heute.getDate() - 1);
  if (gleicherTag(zeit, gestern)) return t("staende.gestern", { uhr });

  return t("staende.datum", {
    datum: zeit.toLocaleDateString(kennung, { day: "numeric", month: "long" }),
    uhr,
  });
}

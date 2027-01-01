"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Knopf, Kurztext } from "./Knopf";
import { useMeldungen } from "./Meldungen";
import { useSprache } from "@/lib/sprache/SprachProvider";
import { fotoBereitlegen, fotoFehler } from "@/lib/foto";

/** „neu=1": Schritt 1 räumt das bisherige Bild weg und holt das neue Foto ab. */
const ZIEL = "/schritt/bild?neu=1";

/**
 * „Neues Foto" – ein Tipp, und die Galerie des Handys ist offen.
 *
 * Vorher führte dieser Knopf auf eine Seite, auf der ein zweiter Knopf
 * dasselbe noch einmal anbot. Jetzt steht nach dem Aussuchen sofort das Bild
 * da. Wer die Galerie ohne Auswahl schließt, bleibt, wo er war.
 */
export function FotoKnopf({
  gross = false,
  kurz = false,
}: {
  gross?: boolean;
  /** Auf dem Handy knapper beschriftet, wenn daneben noch ein Knopf steht. */
  kurz?: boolean;
}) {
  const { t } = useSprache();
  const { melden } = useMeldungen();
  const router = useRouter();
  const feld = useRef<HTMLInputElement>(null);
  const [laedt, setLaedt] = useState(false);

  // Damit die nächste Seite schon da ist, wenn das Foto gewählt ist.
  useEffect(() => router.prefetch(ZIEL), [router]);

  async function gewaehlt(e: React.ChangeEvent<HTMLInputElement>) {
    const datei = e.target.files?.[0];
    e.target.value = "";
    if (!datei) return;
    const fehler = fotoFehler(datei);
    if (fehler) {
      melden(t(fehler), "fehler");
      return;
    }
    setLaedt(true);
    await fotoBereitlegen({ name: datei.name, blob: datei });
    router.push(ZIEL);
  }

  return (
    <>
      <input
        ref={feld}
        type="file"
        accept="image/*"
        onChange={gewaehlt}
        className="hidden"
        aria-label={t("start.neuesBild")}
      />
      <Knopf art="haupt" gross={gross} disabled={laedt} onClick={() => feld.current?.click()}>
        {laedt ? (
          t("bild.wirdGeoeffnet")
        ) : kurz ? (
          <Kurztext kurz={t("start.neuesBildKurz")}>{t("start.neuesBild")}</Kurztext>
        ) : (
          t("start.neuesBild")
        )}
      </Knopf>
    </>
  );
}

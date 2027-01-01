"use client";

import Link from "next/link";
import { Sicherungszeichen } from "./Sicherungszeichen";
import { useSprache } from "@/lib/sprache/SprachProvider";

/**
 * Schmale Kopfzeile: Name der App und der Weg zum Garnvorrat. Bewusst
 * unauffällig – die Hauptaktion sitzt immer unten auf der Seite.
 *
 * Es gibt keine Anmeldung und damit auch nichts abzumelden.
 */
export function Kopfzeile() {
  const { t } = useSprache();

  return (
    <header className="shrink-0 border-b-2 border-linie bg-white">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-1 px-3 py-1 sm:px-4 sm:py-2">
        <Link href="/" className="flex min-h-[48px] items-center text-[0.9rem] font-bold sm:text-[1.05rem]">
          {t("kopf.appName")}
        </Link>
        <div className="flex items-center gap-1 sm:gap-3">
          <Sicherungszeichen klein />
          <Link
            href="/wzory"
            className="flex min-h-[56px] items-center rounded-xl px-1 text-[0.85rem] font-semibold whitespace-nowrap sm:px-4 sm:text-[1rem] underline hover:bg-hinweis"
          >
            {t("kopf.verwalten")}
          </Link>
          <Link
            href="/garne"
            className="flex min-h-[56px] items-center rounded-xl px-1 text-[0.85rem] font-semibold whitespace-nowrap sm:px-4 sm:text-[1rem] underline hover:bg-hinweis"
          >
            {t("kopf.meineGarne")}
          </Link>
        </div>
      </div>
    </header>
  );
}

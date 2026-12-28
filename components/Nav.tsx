"use client";
import { LangSwitch, useT } from "@/components/Lang";
import Link from "next/link";
export function Nav({ at, leads = 0 }: { at: "tree" | "map" | "documents"; leads?: number }) {
  const t = useT();
  const cls = (on: boolean) => `flex min-h-11 items-center rounded-full px-4 font-semibold ${on ? "bg-paper text-ink" : "text-paper"}`;
  return (
    <div className="flex items-center gap-2">
    <nav aria-label={t("Main")} className="flex gap-1 rounded-full bg-pine-deep p-1">
      <Link href="/" className={cls(at === "tree")} aria-current={at === "tree" ? "page" : undefined}>{t("Tree")}</Link>
      <Link href="/map" className={cls(at === "map")} aria-current={at === "map" ? "page" : undefined}>{t("Map")}</Link>
      <Link href="/documents" className={cls(at === "documents")} aria-current={at === "documents" ? "page" : undefined}>
        {t("Documents")}{leads > 0 && <span className="ml-2 rounded-full bg-coral px-2 text-sm text-ink" aria-label={t("{n} for you to look at", { n: leads })}>{leads}</span>}
      </Link>
    </nav>
    <LangSwitch className="bg-pine-deep text-paper" />
    </div>
  );
}

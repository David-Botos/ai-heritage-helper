"use client";
import { useT } from "@/components/Lang";
import { mark } from "@/lib/i18n";
import type { Claim, Grade } from "@/lib/types";

export const GRADE_TEXT: Record<Grade, string> = {
  proven: mark("Proven by independent records"), probable: mark("Probable"), possible: mark("Possible, needs checking"),
  unresolved: mark("Unresolved"), disproven: mark("Disproven"),
};

export function WhyWeThinkSo({ claim, dark = false, from }: { claim: Claim | null; dark?: boolean; from?: string }) {
  const t = useT();
  const quiet = dark ? "text-leaf" : "text-fern";
  if (!claim) return <p className={`text-sm ${quiet}`}>{t("No evidence recorded yet.")}</p>;
  return (
    <details className="text-sm">
      <summary className={`flex min-h-11 cursor-pointer items-center underline decoration-1 underline-offset-4 ${quiet}`}>{t(GRADE_TEXT[claim.grade])} · {t("why?")}</summary>
      <div className="space-y-2 pb-3"><Reasons claim={claim} from={from} /></div>
    </details>
  );
}

/** The reasoning, and the documents it rests on. */
export function Reasons({ claim, from }: { claim: Claim; from?: string }) {
  const t = useT();
  return (
    <>
      {claim.rationale && <p>{claim.rationale}</p>}
      {claim.claim_evidence?.map((e, i) => e.document && (
        <p key={i}>{e.stance === "contradicts" ? t("Contradicted by") : t("From")}{" "}
          <a className="font-semibold underline underline-offset-4" href={`/documents/${e.document.id}${from ? `?from=${from}` : ""}`}>{e.document.title}</a>
          {e.quote && <span className="font-read italic"> “{e.quote}”</span>}</p>
      ))}
    </>
  );
}

"use client";
import { useT } from "@/components/Lang";
import { useState } from "react";
import type { Editing } from "@/lib/types";
import { Chips } from "./Fields";
import { Suggest } from "./Suggest";

type Who = { id: string; name: string };
export type KinRelation = "parent" | "sibling" | "partner" | "child";

/** What else has to be known to link someone: which parents they share, who the other parent is, or whether they married. */
export function useKin(parents: Who[], partners: Who[]) {
  const [couple, setCouple] = useState<"marriage" | "divorced" | "partner">("marriage");
  /** The one parent they share, if it’s only one. */
  const [half, setHalf] = useState<string | null>(null), shared = half ? [half] : parents.map((p) => p.id);
  const [other, setOther] = useState(partners.length === 1 ? partners[0].id : "none");
  return {
    parents, partners, couple, setCouple, half, setHalf, shared, other, setOther,
    /** The part of the save that depends on the relation. */
    links: (relation: KinRelation) => ({ others: relation === "sibling" ? shared : relation === "child" && other !== "none" ? [other] : [], kind: relation === "partner" ? couple : null }),
  };
}

export function KinQuestions({ relation, kin }: { relation: KinRelation; kin: ReturnType<typeof useKin> }) {
  const t = useT(), { parents, partners, couple, setCouple, half, setHalf, other, setOther } = kin;
  return <>
    {relation === "partner" && <Chips label={t("Are they…")} options={[["marriage", t("Married")], ["divorced", t("Divorced")], ["partner", t("Not married")]] as const} value={couple} set={setCouple} />}
    {relation === "sibling" && parents.length > 0 && <Chips label={t("Do they have the same father and mother?")} options={[["all", parents.length > 1 ? t("Yes, both the same") : t("Yes, or not sure")], ...parents.map((p) => [p.id, t("No, only {name}", { name: p.name })] as const)]} value={half ?? "all"} set={(v) => setHalf(v === "all" ? null : v)} />}
    {relation === "child" && partners.length > 0 && <Chips label={t("Who’s the other parent?")} options={[...partners.map((p) => [p.id, p.name] as const), ["none", t("Someone else, or not sure")] as const]} value={other} set={setOther} />}
  </>;
}

export type OtherParent = { which: "father" | "mother" | null; id: string | null; name: string };
export const NOBODY: OtherParent = { which: null, id: null, name: "" };
/** A father or mother, whose name may not be known. */
export function WhichParent({ label, value, set, people }: { label: string; value: OtherParent; set: (v: OtherParent) => void; people: Editing["people"] }) {
  const t = useT();
  return <>
    <Chips label={label} options={[["father", t("A father")], ["mother", t("A mother")]] as const} value={value.which} set={(which) => set({ ...value, which })} />
    {value.which && <Suggest label={t("What are they called?")} hint={t("Leave it empty if nobody knows the name")} title={t("Already in the tree. Is it one of them?")} value={value.name} picked={value.id} options={people} onType={(name) => set({ ...value, id: null, name })} onPick={(p) => set({ ...value, id: p.id, name: p.name })} />}
  </>;
}

import { getT } from "@/lib/lang";
/** Shows the moment a link is tapped, while the page itself is fetched. */
export default async function Loading() {
  const t = await getT();
  return <main data-loading className="grid h-dvh place-items-center p-6"><p role="status" className="text-xl font-semibold text-leaf motion-safe:animate-pulse">{t("Opening…")}</p></main>;
}

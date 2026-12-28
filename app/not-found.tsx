import { getT } from "@/lib/lang";
import Link from "next/link";

export default async function NotFound() {
  const t = await getT();
  const link = "inline-flex min-h-12 items-center rounded-full border-2 border-leaf px-5 font-semibold";
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6">
      <h1 className="text-3xl font-bold">{t("This isn’t here")}</h1>
      <p>{t("It may have just been undone, or the link may be old.")}</p>
      <div className="flex flex-wrap gap-2"><Link href="/" className={link}>{t("Tree")}</Link><Link href="/documents" className={link}>{t("Documents")}</Link></div>
    </main>
  );
}

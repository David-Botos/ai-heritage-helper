import type { Metadata, Viewport } from "next";
import { Familjen_Grotesk, Literata } from "next/font/google";
import { LangProvider } from "@/components/Lang";
import { getLang, getT, wordsFor } from "@/lib/lang";
import "./globals.css";

// Only the first is fetched up front. The browser gets rarer letters and the reading font when a page uses them.
const ui = Familjen_Grotesk({ subsets: ["latin"], variable: "--font-ui" });
const doc = Literata({ subsets: ["latin"], variable: "--font-doc", preload: false });
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Family tree"), description: t("A private family archive."), robots: { index: false, follow: false } };
}
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0f3a2e" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return <html lang={lang} className={`${ui.variable} ${doc.variable}`}><body><LangProvider lang={lang} words={wordsFor(lang)}>{children}</LangProvider></body></html>;
}

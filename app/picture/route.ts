import { NextResponse, type NextRequest } from "next/server";
import { thumbPath } from "@/lib/scan";
import { serverClient } from "@/lib/supabase-server";

const HOUR = 3600;

/**
 * A lasting address for a private picture: `?face=` a portrait, or `?page=` the light copy of a scan.
 * It sends the browser on to a signed link and lets it remember which one, so a picture seen today isn't downloaded again.
 * Storage signs links for family members only, so everyone else gets a 404.
 */
export async function GET(request: NextRequest) {
  const face = request.nextUrl.searchParams.get("face"), page = request.nextUrl.searchParams.get("page");
  const db = await serverClient();
  const sign = async (bucket: string, path: string) => (await db.storage.from(bucket).createSignedUrl(path, 12 * HOUR)).data?.signedUrl;
  // A scan without a light copy is shown in full.
  const url = face ? await sign("derivatives", face) : page ? (await sign("derivatives", thumbPath(page))) ?? (await sign("originals", page)) : null;
  if (!url) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  // Forgotten well before the signed link runs out.
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": `private, max-age=${8 * HOUR}` } });
}

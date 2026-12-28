import { NextResponse, type NextRequest } from "next/server";
import { serverClient } from "@/lib/supabase-server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const ok = code && !(await (await serverClient()).auth.exchangeCodeForSession(code)).error;
  return NextResponse.redirect(new URL(ok ? "/" : "/login", request.nextUrl.origin));
}

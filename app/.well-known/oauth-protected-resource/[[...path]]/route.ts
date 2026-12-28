import { SUPABASE_URL } from "@/lib/env";

/** Tells Claude where to sign in for /mcp. Holds nothing private. */
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path?.join("/");
  if (path && path !== "mcp") return new Response(null, { status: 404 });
  return Response.json({ resource: `${new URL(request.url).origin}/mcp`, authorization_servers: [`${SUPABASE_URL}/auth/v1`], scopes_supported: ["email"], bearer_methods_supported: ["header"] });
}

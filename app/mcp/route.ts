import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { connector, whoIs } from "@/lib/connector";

export const maxDuration = 60;
const say = (status: number, error: string, headers = {}) => Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: error } }, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Where a family member's Claude talks to the tree. See lib/connector.ts for what it can do. */
export async function POST(request: Request) {
  try {
    const guest = await whoIs(/^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1]);
    // This is how Claude finds out where to sign in.
    if (!guest) return say(401, "Sign in to the family tree.", { "WWW-Authenticate": `Bearer resource_metadata="${new URL(request.url).origin}/.well-known/oauth-protected-resource/mcp"` });
    if (guest === "no") return say(403, "Only family who can edit the tree can connect Claude to it.");
    // Nothing is remembered between requests, so any copy of the app can answer.
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await connector(guest).connect(transport);
    return await transport.handleRequest(request);
  } catch (e) {
    console.error(e);
    return say(500, "Something went wrong.");
  }
}
const no = () => say(405, "Send a POST.", { Allow: "POST" });
export { no as GET, no as DELETE };

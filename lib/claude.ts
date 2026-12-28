/** Where Claude picks up a sign-in. Nothing else may connect, however it describes itself. */
const CLAUDE = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
export const isClaude = (address: string) => { try { const u = new URL(address); return CLAUDE.includes(u.origin + u.pathname) && !u.username; } catch { return false; } };

import { SUPABASE_KEY, SUPABASE_URL } from "./env";
/** Fetched on first use: the tree doesn't need it to start. */
export const browserClient = async () => (await import("@supabase/ssr")).createBrowserClient(SUPABASE_URL, SUPABASE_KEY);

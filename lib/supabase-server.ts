import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SUPABASE_KEY, SUPABASE_URL } from "./env";

export async function serverClient() {
  const jar = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (all) => {
        // Server Components can't set cookies; proxy.ts refreshes them instead.
        try { all.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch {}
      },
    },
  });
}

/** Who is signed in, looked up once per page. `member` is null for a stranger. */
export const currentMember = cache(async () => {
  const db = await serverClient();
  const { data } = await db.auth.getClaims();
  if (!data) return { db, userId: null, member: null };
  const { data: member } = await db.from("members").select("role, person_id, language").eq("user_id", data.claims.sub).maybeSingle();
  return { db, userId: data.claims.sub, member };
});

/** Signed-in, invited family member, or a redirect. The database enforces the same rule. */
export async function requireMember() {
  const { db, userId, member } = await currentMember();
  if (!userId) redirect("/login");
  if (!member) redirect("/not-invited");
  // Not linked to anyone in the tree yet: start with the owner.
  const personId = (member.person_id ?? (await db.rpc("default_start")).data) as string | null;
  return { db, canEdit: member.role !== "viewer", isOwner: member.role === "owner", personId, userId };
}

"use server";
import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/supabase-server";

/** Every time Claude connects it counts as a new app, so all of them go. */
export async function disconnect(): Promise<boolean> {
  const { db } = await requireMember();
  const { data, error } = await db.auth.oauth.listGrants();
  if (error) return false;
  const done = await Promise.all(data.map((g) => db.auth.oauth.revokeGrant({ clientId: g.client.id })));
  revalidatePath("/claude");
  return done.every((d) => !d.error);
}

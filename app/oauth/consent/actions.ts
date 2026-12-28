"use server";
import { redirect } from "next/navigation";
import { isClaude } from "@/lib/claude";
import { requireMember } from "@/lib/supabase-server";

export async function decide(form: FormData) {
  const id = String(form.get("id")), { db, canEdit } = await requireMember(), only = { skipBrowserRedirect: true };
  // Looked up again, because the page could have been changed on the way.
  const { data: asking } = await db.auth.oauth.getAuthorizationDetails(id);
  const to = asking && ("redirect_url" in asking ? asking.redirect_url : asking.redirect_uri);
  const { data } = !to || !isClaude(to) || !canEdit ? { data: null } : form.get("answer") === "yes" ? await db.auth.oauth.approveAuthorization(id, only) : await db.auth.oauth.denyAuthorization(id, only);
  redirect(data && isClaude(data.redirect_url) ? data.redirect_url : "/oauth/consent");
}

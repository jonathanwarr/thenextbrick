import { redirect } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";

/**
 * Whether the signed-in viewer (if any) is an admin. Never redirects, so it
 * suits public routes that only unlock extra behavior for admins.
 */
export async function viewerIsAdmin(): Promise<boolean> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();
  if (!user) return false;
  const { data: profile } = await authClient
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();
  return Boolean(profile?.is_admin);
}

/**
 * Gate for admin server actions: redirects non-admins to the login page and
 * hands back a service client (bypasses RLS) plus the admin's user id.
 *
 * Lives outside the "use server" action files on purpose: every export of
 * such a file becomes a callable endpoint, and this helper must not be one.
 */
export async function requireAdmin() {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await authClient
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();
  if (!profile?.is_admin) redirect("/login?error=not-admin");
  return { supabase: createServiceClient(), userId: user.id };
}

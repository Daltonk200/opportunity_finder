import Shell from "@/components/Shell";
import { session } from "@/lib/session";

/** The menu lives here, outside the pages, so it stays in place when the page changes. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, profiles, profile } = await session();
  return <Shell profile={profile && { id: profile.id, name: profile.name }} profiles={profiles.map((p) => ({ id: p.id, name: p.name }))} email={user.email ?? ""}>{children}</Shell>;
}

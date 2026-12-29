export type SiteProblem = { code: string; title: string; fix: string; detail?: string };
export type Site = {
  id: number; url: string; host: string | null; name: string | null; status: "checking" | "active" | "refused" | "removed"; step: string | null;
  problem: SiteProblem | null; is_default: boolean; added_by: string | null; added_by_name: string | null; last_ok_at: string | null; last_error: string | null; created_at: string; updated_at: string;
};
export type SiteRow = Site & { posts: number; newest: string | null; mine: boolean };
export const SITE_COLUMNS = "id,url,host,name,status,step,problem,is_default,added_by,added_by_name,last_ok_at,last_error,created_at,updated_at";

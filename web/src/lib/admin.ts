import type { Opportunity } from "./match";
import type { SiteProblem } from "./sites";

/** Only "open" lets anything through, and the database decides it (supabase/migrations/…_admin.sql). */
export type AdminState = { open: boolean; waiting: number } | null;
export type AdminSite = {
  id: number; url: string; host: string; name: string | null; status: "checking" | "active" | "refused" | "removed"; step: string | null; problem: SiteProblem | null; is_default: boolean; approved: boolean;
  added_by: string | null; added_by_name: string | null; last_ok_at: string | null; last_error: string | null; created_at: string; posts: number; collectable: boolean;
};
export type Person = { id: string; email: string; joined: string; last_seen: string | null; profiles: number; tickets: number; sites: number; blocked: boolean; admin: boolean };
export type Run = { id: number; status: string; started_at: string; read_count: number; failed_count: number; cost_usd: number; errors: { title: string; fix: string }[] };
export type Health = {
  open_posts: number; waiting: number; new_day: number; new_week: number; cost: number; members_cost: number; last_sites: string | null; runs: Run[]; db_mb: number;
  timer: { on: boolean; every: string } | null; answer: { code: number | null; error: string | null; at: string } | null;
};
export type LogRow = { id: number; at: string; action: string; target: string };
export type AdminPost = Opportunity & { hidden: boolean; fixed: Record<string, unknown> | null };
export const POST_COLUMNS = "id,source,url,title,posted_at,summary,special,type,deadline,deadline_status,deadlines,min_age,max_age,nationality,residence,min_degree,enrolled_in,fields,applicant_type,women_only,min_experience,languages,funding,paid,app_fee,ielts_required,mode,host_country,title_years,also_on,ai_status,hidden,fixed";

export const ACTIONS: Record<string, string> = {
  fix_post: "Corrected a post", unfix_post: "Undid the corrections of a post", hide_post: "Hid a post", show_post: "Brought back a post", check_site: "Sent a site for a new check",
  dismiss_site: "Set aside a refused site", use_site: "Started using a site", stop_site: "Stopped using a site", block_person: "Blocked a person", unblock_person: "Unblocked a person",
  update_now: "Started an update", delete_ticket: "Deleted a ticket",
};

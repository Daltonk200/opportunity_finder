// Run with: npm run test:match
import assert from "node:assert/strict";
import { test } from "node:test";
import { match, type Opportunity, type Profile } from "./match";

const TODAY = "2026-12-10";

const opp = (o: Partial<Opportunity>): Opportunity => ({
  id: 1, source: "ofa", url: "u", title: "T", posted_at: "2026-12-01", summary: null, type: "fellowship",
  deadline: "2027-01-15", deadline_status: "date", deadlines: ["2027-01-15"], min_age: null, max_age: null,
  nationality: { mode: "all", include: [], exclude: [] }, residence: null, min_degree: null, enrolled_in: [],
  fields: ["any"], applicant_type: "individual", women_only: false, min_experience: null, languages: ["en"],
  funding: "full", paid: null, app_fee: false, ielts_required: null, mode: "in_person", host_country: null,
  title_years: [2027], also_on: [], ai_status: "done", ...o,
});

const me: Profile = {
  id: "p", name: "Me", nationalities: ["CM"], residence: "CM", birth_year: 2000, gender: "male",
  highest_degree: "high_school", enrolled_in: null, fields: ["tech"], languages: ["en", "fr"],
  experience_years: 1, has_organization: false, has_startup: false,
};

test("open to everyone -> qualify", () => {
  assert.equal(match(opp({}), me, TODAY).verdict, "yes");
});

test("country groups: Africa, Commonwealth, excluded", () => {
  assert.equal(match(opp({ nationality: { mode: "restricted", include: ["AFRICA"], exclude: [] } }), me, TODAY).verdict, "yes");
  assert.equal(match(opp({ nationality: { mode: "restricted", include: ["COMMONWEALTH"], exclude: [] } }), me, TODAY).verdict, "yes");
  assert.equal(match(opp({ nationality: { mode: "restricted", include: ["NG"], exclude: [] } }), me, TODAY).verdict, "no");
  assert.equal(match(opp({ nationality: { mode: "all", include: [], exclude: ["CM"] } }), me, TODAY).verdict, "no");
});

test("unknown nationality -> check", () => {
  assert.equal(match(opp({ nationality: null }), me, TODAY).verdict, "check");
});

test("an unread post is a check; clear country rules still exclude it", () => {
  assert.equal(match(opp({ ai_status: "pending", fields: null }), me, TODAY).verdict, "check");
  assert.equal(match(opp({ ai_status: "pending", min_degree: "phd" }), me, TODAY).verdict, "check");
  assert.equal(match(opp({ ai_status: "pending", nationality: { mode: "restricted", include: ["NG"], exclude: [] } }), me, TODAY).verdict, "no");
});

test("degree and enrolment", () => {
  assert.equal(match(opp({ min_degree: "bachelor" }), me, TODAY).verdict, "no");
  assert.equal(match(opp({ min_degree: "bachelor" }), { ...me, highest_degree: "masters" }, TODAY).verdict, "yes");
  assert.equal(match(opp({ enrolled_in: ["undergraduate"] }), me, TODAY).verdict, "no");
  assert.equal(match(opp({ enrolled_in: ["undergraduate"] }), { ...me, enrolled_in: "undergraduate" }, TODAY).verdict, "yes");
});

test("age: clear fail, clear pass, boundary is a check", () => {
  assert.equal(match(opp({ max_age: 24 }), me, TODAY).verdict, "no");        // 26-27 in 2027
  assert.equal(match(opp({ max_age: 35 }), me, TODAY).verdict, "yes");
  assert.equal(match(opp({ max_age: 26 }), me, TODAY).verdict, "check");     // 26 or 27 depending on birthday
  assert.equal(match(opp({ min_age: 15, max_age: 18 }), { ...me, birth_year: 2010 }, TODAY).verdict, "yes");
});

test("field, women-only, organisations, language", () => {
  assert.equal(match(opp({ fields: ["medicine_health"] }), me, TODAY).verdict, "no");
  assert.equal(match(opp({ fields: ["medicine_health", "tech"] }), me, TODAY).verdict, "yes");
  assert.equal(match(opp({ women_only: true }), me, TODAY).verdict, "no");
  assert.equal(match(opp({ women_only: true }), { ...me, gender: null }, TODAY).verdict, "check");
  assert.equal(match(opp({ applicant_type: "organization" }), me, TODAY).verdict, "no");
  assert.equal(match(opp({ languages: ["fr"] }), me, TODAY).verdict, "yes");
  assert.equal(match(opp({ languages: ["es"] }), me, TODAY).verdict, "no");
});

test("expired and stale posts are hidden", () => {
  assert.equal(match(opp({ deadline: "2026-12-01", deadlines: ["2026-12-01"] }), me, TODAY).hidden, "deadline passed");
  assert.equal(match(opp({ deadline: null, deadlines: [], deadline_status: "unknown", title_years: [2025] }), me, TODAY).hidden, "old post");
  const later = match(opp({ deadline: "2026-12-01", deadlines: ["2026-12-01", "2027-03-01"] }), me, TODAY);
  assert.equal(later.hidden, null);
  assert.equal(later.nextDeadline, "2027-03-01");
});

test("days left", () => {
  assert.equal(match(opp({ deadline: "2026-12-17", deadlines: ["2026-12-17"] }), me, TODAY).daysLeft, 7);
});

test("a special condition is shown and asks for a check, never a silent yes", () => {
  const r = match(opp({ special: "Must be a practising STEM teacher" }), me, TODAY);
  assert.equal(r.verdict, "check");
  assert.deepEqual(r.unknowns, ["Must be a practising STEM teacher"]);
});

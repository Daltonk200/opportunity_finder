from datetime import date, datetime, timezone

from collector import rules as R
from collector.dedupe import is_duplicate
from collector.merge import ai_skip_reason, merge, nationality_allows
from collector.textutil import compact_for_ai, html_to_text

POSTED = date(2026, 11, 10)


def test_deadline_formats():
    for s, want in [
        ("Application Deadline: 20 January 2027", "2027-01-20"),
        ("Deadline: 1st February 2027 Financial Benefits", "2027-02-01"),
        ("The application deadline is 8 January 2027 at 5:00 p.m.", "2027-01-08"),
        ("Deadline: December 20, 2026, at 11:59 p.m.", "2026-12-20"),
        ("Applications close on 30 November", "2026-11-30"),
        ("28 February 2027 - Full scholarship deadline for EU and non-EU applicants.", "2027-02-28"),
    ]:
        assert R.extract_deadline(s, POSTED)["deadline"] == want, s


def test_deadline_rolling_and_unknown():
    assert R.extract_deadline("Application Deadline: Unspecified", POSTED)["deadline_status"] == "rolling"
    assert R.extract_deadline("Apply on the official website.", POSTED)["deadline_status"] == "unknown"


def test_old_cycle_dates_ignored():
    # a deadline from last year's cycle is not this year's deadline
    assert R.extract_deadline("Last year's deadline: 5 January 2025", POSTED)["deadline_status"] == "unknown"


def test_multiple_deadlines_kept():
    t = "Deadline: 15 December 2026\nSecond round deadline: 1 March 2027"
    d = R.extract_deadline(t, POSTED)
    assert d["deadline"] == "2026-12-15"
    assert d["deadlines"] == ["2026-12-15", "2027-03-01"]


def test_age():
    assert R.extract_age("Applicants aged 18–35 years can apply") == (18, 35)
    assert R.extract_age("between the ages of 21 and 30") == (21, 30)
    assert R.extract_age("Applicants must be under 35 years of age") == (None, 35)
    assert R.extract_age("Be aged 35 or under") == (None, 35)
    assert R.extract_age("Applicants 18 years old or younger must have an adult support them") == (None, None)


def test_nationality():
    assert R.extract_nationality("Programme 2026 for young Nigerian graduates", "")["include"] == ["NG"]
    assert R.extract_nationality("X Fellowship 2027", "## Eligibility\nOpen to all nationalities.")["mode"] == "all"
    # "except" needs the AI
    assert R.extract_nationality("X", "## Eligibility\nOpen to all countries except Nigeria and Ghana.") is None
    nat = R.extract_nationality("X", "## Eligibility\nMust be U.S. citizens or permanent residents.")
    assert nat["include"] == ["US"]
    nat = R.extract_nationality("X", "## Eligibility\nApplicants must be citizens of an African country.")
    assert nat["include"] == ["AFRICA"]


def test_nationality_allows_groups():
    assert nationality_allows({"mode": "restricted", "include": ["AFRICA"], "exclude": []}, "CM")
    assert nationality_allows({"mode": "restricted", "include": ["COMMONWEALTH"], "exclude": []}, "CM")
    assert not nationality_allows({"mode": "restricted", "include": ["NG"], "exclude": []}, "CM")
    assert not nationality_allows({"mode": "all", "include": [], "exclude": ["CM"]}, "CM")


def test_type():
    assert R.extract_type("European Youth Summit 2027 in Spain | Fully Funded Conference", []) == "conference"
    assert R.extract_type("Study in Spain Without IELTS on Scholarship", []) == "guide"
    assert R.extract_type("Hurford Youth Fellowship 2027 in USA (Fully Funded)", ["Scholarships"]) == "fellowship"


def test_funding_and_fee():
    f = R.extract_funding("CERN Summer Student Program 2027 (Fully Funded)", "There is no application fee")
    assert f["funding"] == "full" and f["app_fee"] is False
    f = R.extract_funding("Summit", "An application fee of $25 is required")
    assert f["app_fee"] is True


def test_duplicates():
    assert is_duplicate("Hurford Youth Fellowship 2027 in USA (Fully Funded)",
                        "The Hurford Youth Fellows Program 2027 for emerging youth Leaders (Fully Funded to Washington D.C., United States)",
                        "2026-11-30", "2026-11-30")
    assert is_duplicate("ICANN89 Policy Forum 2027 in Canada (Fully Funded)",
                        "The Internet Corporation for Assigned Names and Numbers (ICANN89) Policy Forum Fellowship Program 2027 (Fully Funded to Canada)",
                        "2026-12-01", "2026-12-01")
    assert not is_duplicate("Chevening Scholarship 2027 in UK", "Commonwealth Shared Scholarships 2027 in UK", None, None)
    assert is_duplicate("CERN Summer Student Programme 2027 in Switzerland: Earn CHF 94 Daily",
                        "CERN Summer Student Program 2027 in Switzerland (Fully Funded)", "2027-01-27", "2027-01-27")
    for a, b in [
        ("RESCO Erasmus Mundus Scholarship 2027 (Fully Funded)", "Erasmus Mundus EMLE Scholarship 2027/29 (Fully Funded)"),
        ("Fully Funded PhD at Stockholm School of Economics 2027", "KTH Scholarship in Sweden 2027 (Study in Sweden)"),
        ("The OpenAI Foundation Fellowship 2027 for Artificial Intelligence (AI) Engineers",
         "Changemakers for Responsible Tech & AI 2027: Shape Artificial Intelligence"),
        ("SVRI-Kering Foundation Early Career Research Fellowships 2027", "2027 SCAR INSTANT Fellowship: $5,000 for Early-Career researchers"),
    ]:
        assert not is_duplicate(a, b, "2027-01-15", "2027-01-15"), a
    # only one shared name: the (real) deadlines tell them apart
    assert not is_duplicate("Rockefeller Foundation Big Bets Fellowship 2027 in the United States",
                            "Rockefeller University USA Summer Fellowship 2027 (Fully Funded)", "2027-01-08", "2027-02-01")


def test_skip_ai_for_expired_and_foreign_only():
    today = date(2026, 12, 10)
    assert ai_skip_reason({"type": "guide"}, today) == "guide"
    assert ai_skip_reason({"type": "scholarship", "deadlines": ["2026-12-01"]}, today) == "expired"
    nat = {"mode": "restricted", "include": ["NG"], "exclude": [], "sure": True}
    assert ai_skip_reason({"type": "job", "nationality": nat}, today).startswith("not open")
    assert ai_skip_reason({"type": "job", "deadlines": ["2027-01-01"]}, today) is None


def test_merge_prefers_rule_deadline_and_ai_semantics():
    rr = R.extract("Some Fellowship 2027", "Deadline: 10 January 2027\n## Eligibility\nOpen to all nationalities.",
                   [], datetime(2026, 12, 1, tzinfo=timezone.utc))
    ai = {"deadline": "2027-01-11", "fields": ["tech"], "education": {"min_degree": "bachelor", "enrolled_in": []},
          "nationality": {"mode": "restricted", "include": ["NG"], "exclude": []}}
    m = merge(rr, ai)
    assert m["deadline"] == "2027-01-10"
    assert m["nationality"]["mode"] == "all"     # the rule was sure, so it wins
    assert m["fields"] == ["tech"] and m["min_degree"] == "bachelor"


def test_text_and_compact():
    t = html_to_text("<p>Intro text.</p><h2>Eligibility Criteria</h2><ul><li>Open to Africans</li></ul>"
                     "<h2>FAQ</h2><p>Repeated stuff</p>")
    assert "## Eligibility Criteria" in t
    c = compact_for_ai("Title", t)
    assert "Open to Africans" in c and "Repeated stuff" not in c


def test_recent_graduates_in_a_list_is_not_a_degree_requirement():
    e = R.extract_education("## Who can apply\nHigh school leavers\nRecent graduates\nCareer changers")
    assert not e or e["min_degree"] is None
    assert R.extract_education("## Eligibility\nMust have completed a Bachelor's degree.")["min_degree"] == "bachelor"

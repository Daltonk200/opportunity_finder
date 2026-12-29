export type Mood = "checking" | "gold" | "stones" | "locked" | "asleep" | "lost";

const SPARK = "M0-9C1-2.5 2.5-1 9 0 2.5 1 1 2.5 0 9-1 2.5-2.5 1-9 0-2.5-1-1-2.5 0-9Z";
const NUGGET = <g strokeLinejoin="round" strokeWidth="2.5"><path d="M-21 6-13-14 6-18 21-4 16 15-6 19Z" fill="var(--gold)" stroke="var(--gold)" /><path d="M-13-14 6-18 1-3Z" fill="var(--gold-light)" stroke="var(--gold-light)" /><path d="M1-3 21-4 16 15-6 19Z" fill="var(--gold-deep)" stroke="var(--gold-deep)" /></g>;
const STONE = (s: number) => <g transform={`scale(${s})`}><path d="M-19 9-15-8 0-14 16-7 19 9Z" fill="var(--line-strong)" stroke="var(--ink-2)" strokeWidth="3" strokeLinejoin="round" /><path d="M-8-3 1-6M4 3l7-1" stroke="var(--ink-2)" strokeWidth="3" strokeLinecap="round" /></g>;
const CARD = (x: number) => <g transform={`translate(${x} 138)`} stroke="var(--line-strong)" strokeWidth="3" strokeLinecap="round"><rect x="-21" y="-13" width="42" height="27" rx="4" fill="var(--bg)" /><path d="M-12-4h24M-12 5h14" /></g>;

/** The magnifying glass of the logo at work: it looks for gold in the site somebody added. */
export function SiteScene({ mood, className = "" }: { mood: Mood; className?: string }) {
  const closed = mood === "asleep";
  return (
    <svg aria-hidden viewBox="0 0 260 170" fill="none" data-mood={mood} className={`scene ${className}`}>
      <path d="M18 154h224" stroke="var(--line-strong)" strokeWidth="3" strokeLinecap="round" />
      {mood === "checking" && <>{CARD(56)}{CARD(130)}{CARD(204)}</>}
      {mood === "lost" && <g className="s-ask" transform="translate(186 44)"><path d="M-9-7c0-15 20-15 20 0 0 10-10 10-10 19M1 24v.1" stroke="var(--amber)" strokeWidth="6" strokeLinecap="round" /></g>}
      {mood === "asleep" && [0, 1, 2].map((i) => <path key={i} className="s-zzz" style={{ animationDelay: `${i * 0.7}s` }} d={`M${172 + i * 17} ${62 - i * 17}h${10 + i * 2}l-${10 + i * 2} ${12 + i * 2}h${10 + i * 2}`} stroke="var(--ink-2)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />)}
      {mood === "locked" && (
        <g transform="translate(182 154)">
          <g className="s-chest">
            <path d="M-42-46c0-16 10-22 20-22h44c10 0 20 6 20 22Z" fill="var(--gold-deep)" /><rect x="-42" y="-46" width="84" height="44" rx="4" fill="var(--gold)" />
            <path d="M-42-46h84M-24-67v65M24-67v65" stroke="var(--on-gold)" strokeWidth="3" opacity=".55" />
          </g>
          <g className="s-lock"><path d="M-9-34v-9a9 9 0 0 1 18 0v9" stroke="var(--ink-2)" strokeWidth="5" /><rect x="-14" y="-35" width="28" height="23" rx="5" fill="var(--ink)" /><path d="M0-27v7" stroke="var(--bg)" strokeWidth="4.5" strokeLinecap="round" /></g>
        </g>
      )}
      {mood === "stones" && <>
        <g transform="translate(70 144)"><g className="s-toss">{STONE(0.8)}</g></g><g transform="translate(192 143)"><g className="s-toss" style={{ animationDelay: ".35s" }}>{STONE(1)}</g></g><g transform="translate(222 147)"><g className="s-toss" style={{ animationDelay: ".7s" }}>{STONE(0.6)}</g></g></>}
      {mood === "gold" && <g transform="translate(190 132)">
        <g className="s-nugget">{NUGGET}</g>
        {[[-34, -26, 1, 0], [30, -34, 1.3, 0.25], [2, -48, 0.8, 0.5]].map(([x, y, s, d]) => <g key={x} transform={`translate(${x} ${y}) scale(${s})`}><path className="s-spark" style={{ animationDelay: `${0.5 + d}s` }} d={SPARK} fill="var(--gold)" /></g>)}
      </g>}
      <g transform={mood === "checking" || mood === "stones" ? "translate(130 74)" : "translate(96 80)"}>
        <g className="s-glass">
          <path d="M25 25 46 46" stroke="var(--ink)" strokeWidth="13" strokeLinecap="round" />
          <circle r="33" fill="var(--bg)" stroke="var(--accent)" strokeWidth="9" />
          <path d="M-21-9A23 23 0 0 1-9-21" stroke="var(--accent-soft)" strokeWidth="5" strokeLinecap="round" />
          <g className="s-eyes" fill="var(--ink)" stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round">
            {closed ? <path d="M-14-1q5 4 9 0M5-1q5 4 9 0" fill="none" /> : <><ellipse cx="-9" cy="-3" rx="2.6" ry="3.6" stroke="none" /><ellipse cx="9" cy="-3" rx="2.6" ry="3.6" stroke="none" /></>}
          </g>
          <path stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" d={{ gold: "M-9 8q9 10 18 0", checking: "M-4 11h8", stones: "M-8 13q8-6 16 0", locked: "M-7 12q7-5 14 0", asleep: "M-3 12h6", lost: "M-5 12q4-4 10-1" }[mood]} />
        </g>
      </g>
    </svg>
  );
}

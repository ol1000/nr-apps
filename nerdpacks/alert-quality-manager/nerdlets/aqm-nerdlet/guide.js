import React from 'react';

// The in-app instructions panel. Plain content only: no data, no queries.

const Sec = ({ title, children }) => <section className="gsec"><h3>{title}</h3>{children}</section>;

const PLAYBOOK = [
  ['Chatty', 'Opens over and over, hour after hour.', 'Raise the threshold, or lengthen "for at least" so short spikes stop counting. Check "What if it waited longer" in the drawer for how many alerts that removes. If a single entity causes most of it, fix or exclude that entity instead.'],
  ['Flapping', 'Most incidents close within 5 minutes.', 'The condition trips and recovers before anyone can act. Lengthen the duration, widen the aggregation window, or use a sliding window with a smoother aggregate. Page only on what survives the longer wait.'],
  ['Never recovers', 'Incidents end by time limit, not recovery.', 'Usually the threshold sits inside normal behaviour, so it never clears. Move the threshold outside the normal range, or switch to a baseline condition. If the problem is real and lasting, fix the cause.'],
  ['Signal loss', 'Incidents close because data stopped.', 'The thing being watched went quiet. Decide per case: set a loss-of-signal rule that opens a deliberate alert, fill gaps for sparse data, or delete the condition if the entity is gone.'],
  ['Muted', 'Most incidents are muted.', 'People are silencing it instead of fixing it. Either fix the cause or remove it and the mute rule together. A permanent mute is a decision nobody has written down.'],
  ['Healthy', 'No quality problem found.', 'Leave it alone. If it matters but never fires, check the Cleanup tab to confirm it still watches something real.']
];

const Guide = ({ onClose }) => (
  <div className="drawerwrap" role="dialog" aria-label="Instructions">
    <div className="scrim" onClick={onClose} />
    <aside className="drawer guide">
      <div className="dhead">
        <div><h2 className="dtitle">How to use Alert Quality Manager v2</h2><div className="muted small">What each part does, and how to turn the numbers into better alerts.</div></div>
        <button className="btn" onClick={onClose} aria-label="Close instructions">Close</button>
      </div>

      <Sec title="What this app is for">
        <p>It reads your incident and issue history and shows where your alerting wastes people's attention. Fewer, better alerts means people trust them and act on them. The aim is not zero alerts. It is that every alert that does fire is worth getting out of bed for.</p>
        <p>It never changes your alert conditions. You make changes in New Relic, then record them here so the app can show whether they worked.</p>
      </Sec>

      <Sec title="The routine: do this every week or two">
        <ol>
          <li><strong>Pick the account and a window.</strong> Last 7 days is a good default. Use 30 days for a steadier picture, or 24 hours to check a recent change. "Critical only" ignores warning-level incidents.</li>
          <li><strong>Read the Overview.</strong> The health score and the banners at the top tell you what is wrong overall. The "Fix these first" list tells you where to start.</li>
          <li><strong>Open the top condition.</strong> Click it. Read "What to do", then the what-if table, and make one change in New Relic.</li>
          <li><strong>Record it.</strong> In "Your decision", choose Tuned, add a note on what you changed, and Save. The app stores today's alert rate as the baseline.</li>
          <li><strong>Come back later.</strong> A week on, the Tuning impact card on the Overview shows how many fewer alerts a day you now get. If a condition did not drop, the drawer says so.</li>
          <li><strong>Repeat</strong> with the next condition. Fixing the top five or six usually removes most of the volume.</li>
        </ol>
        <p className="muted small">Change one thing at a time. If you change three settings together you won't know which one helped.</p>
      </Sec>

      <Sec title="The four tabs">
        <dl>
          <dt>Overview</dt><dd>The health score (0 to 100, with a letter grade), six key numbers compared with the previous period, a chart of alerts over time, your tuning impact, and "Fix these first". Start here.</dd>
          <dt>Conditions</dt><dd>Every condition that fired in the window, as a sortable table. Filter by verdict, policy or search text. Click any row to open its drawer. Export CSV gives you the table for a spreadsheet or a ticket.</dd>
          <dt>Engagement</dt><dd>Per policy: how many issues were created, how many anyone acknowledged, how fast, and how many were force-closed. "Never touched" shows which policies people ignore.</dd>
          <dt>Cleanup</dt><dd>Disabled conditions that clutter your policies, and enabled conditions that have not fired in 90 days. Covers NRQL conditions only. It reads the whole condition list, so it loads when you open the tab.</dd>
        </dl>
      </Sec>

      <Sec title="The six key numbers">
        <dl>
          <dt>Alert events</dt><dd>How many incidents opened. Think of it as the size of your task queue. It should fall as you tune.</dd>
          <dt>Accumulated minutes</dt><dd>Total time incidents were open. Falls when alerts are fixed, but also when long incidents are force-closed, so read it with the next number.</dd>
          <dt>Mean time to close</dt><dd>Average incident length. A very long average with many force-closed incidents is the time limit talking, not real outages.</dd>
          <dt>Closed in under 5 minutes</dt><dd>The flapping measure. High means alerts that fix themselves before anyone can act.</dd>
          <dt>Acknowledged</dt><dd>Share of issues someone acknowledged. If it is zero, check that your paging tool sends acknowledgements back to New Relic. Until it does, engagement can't be measured.</dd>
          <dt>Mean time to investigate</dt><dd>Time from an issue opening to its first acknowledgement. Shorter means people trust and see the alerts.</dd>
        </dl>
        <p className="muted small">Green and red arrows compare against the period before, so "good" means moving in the right direction, not that the number is low.</p>
      </Sec>

      <Sec title="The health score">
        <p>Out of 100, from five parts: Flapping 25, Force-closed 20, Engagement 20, Chatty conditions 20, Long-running 15. Each bar shows points earned against points available. The line underneath names the biggest drag, which is the quickest way to gain points. Hover the (i) next to each part for its exact thresholds.</p>
        <p className="muted small">Use it to track direction over weeks. Don't chase an A: some noise is accepted on purpose.</p>
      </Sec>

      <Sec title="Verdicts and what to do about each">
        <p>Each condition gets a verdict, and can carry more than one. Chatty ranks first. Noise points rank conditions by estimated wasted alerts, so the top of the list is where one change removes the most.</p>
        <table className="mini playbook">
          <thead><tr><th className="left">Verdict</th><th className="left">Means</th><th className="left">Usual fix</th></tr></thead>
          <tbody>{PLAYBOOK.map(([a, b, c]) => <tr key={a}><td className="left strong">{a}</td><td className="left">{b}</td><td className="left">{c}</td></tr>)}</tbody>
        </table>
      </Sec>

      <Sec title="Inside a condition's drawer">
        <dl>
          <dt>What to do</dt><dd>Suggestions built from that condition's real threshold, duration and history. Treat them as a starting point. Check what the condition protects before loosening it.</dd>
          <dt>What if it waited longer?</dt><dd>Replays the closed incidents: if the condition had to be breaching for N more minutes before opening, how many alerts would never have opened. The row marked "suggested" removes most of the noise for the smallest delay. The price is hearing about a real problem that much later.</dd>
          <dt>Alert events over time</dt><dd>A sudden jump often lines up with a deploy or settings change.</dd>
          <dt>Where it fires</dt><dd>The entities behind most incidents. If one dominates, fix or exclude it rather than loosening the whole condition.</dd>
          <dt>How it closes</dt><dd>Recovered is healthy. Force-closed, signal loss and "condition changed" deserve a look.</dd>
          <dt>Settings it has run with</dt><dd>Each threshold and duration the condition has fired with. If a new one appears after your review, the app tells you the settings changed and prompts you to mark it Tuned. It only sees edits to conditions that fired afterwards. Critical and warning thresholds appear as separate rows.</dd>
        </dl>
      </Sec>

      <Sec title="The tuning log">
        <dl>
          <dt>Investigating</dt><dd>You are looking at it. Nothing is recorded except your note.</dd>
          <dt>Tuned</dt><dd>You changed it. Today's alert rate is saved as the baseline, and the Overview later shows the drop.</dd>
          <dt>Accepted as is</dt><dd>It is noisy by design, or the noise is worth it. It is hidden from the worklist when "Hide accepted" is ticked, so the list stays about decisions you still owe.</dd>
        </dl>
        <p className="muted small">Decisions are stored in New Relic account storage, so everyone using the app on the account sees them. If storage is unavailable they are kept in this browser only.</p>
      </Sec>

      <Sec title="Other things to know">
        <ul>
          <li><strong>Copy summary</strong> makes a short text report (score, key numbers, the top fixes) for a ticket, email or Slack.</li>
          <li><strong>Cost:</strong> the app queries NRDB, and query cost depends on the time window. The footer shows what this session has used. Shorter windows cost less.</li>
          <li><strong>Hover (i)</strong> on any heading, column or number for a plain-English explanation.</li>
          <li><strong>Small samples mislead.</strong> A condition with a handful of incidents can look flapping by chance, so the app needs at least 5 closes before it flags one.</li>
          <li><strong>Data limits:</strong> the app only knows what NrAiIncident and NrAiIssue record. It can't see why a threshold was chosen, so use the suggestions with your knowledge of the service.</li>
        </ul>
      </Sec>
    </aside>
  </div>
);

export default Guide;

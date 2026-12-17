'use strict';
// NRQL builders. Everything reads NrAiIncident (one condition breach) and NrAiIssue (what responders see).
// Cost note: New Relic bills by events scanned, so the window is the lever. A WHERE does not make a query cheaper.
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const incPrio = p => (p === 'critical' ? " AND priority = 'critical'" : '');
const issPrio = p => (p === 'critical' ? " AND priority = 'CRITICAL'" : '');

/** range is either 'SINCE x' or the window's previous-period clause 'SINCE a UNTIL b'. */
const span = (win, which) => (which === 'prev' ? win.prev : `SINCE ${win.since}`);

function incidentTotals(win, prio, which) {
  return `SELECT filter(count(*), WHERE event = 'open') AS opens,
    filter(count(*), WHERE event = 'close') AS closes,
    filter(count(*), WHERE event = 'close' AND durationSeconds <= 300) AS short,
    filter(count(*), WHERE event = 'close' AND durationSeconds > 86400) AS long,
    filter(count(*), WHERE event = 'close' AND closeCause = 'EXPIRED') AS expired,
    filter(count(*), WHERE event = 'close' AND closeCause = 'LOSS_OF_SIGNAL') AS los,
    filter(sum(durationSeconds), WHERE event = 'close') AS secs
    FROM NrAiIncident WHERE event IN ('open', 'close')${incPrio(prio)} ${span(win, which)}`;
}

function issueTotals(win, prio, which) {
  return `SELECT filter(count(*), WHERE event = 'create') AS created,
    filter(count(*), WHERE event = 'acknowledge') AS acked,
    filter(average(acknowledgeTime - activateTime), WHERE event = 'acknowledge') / 60000 AS mtti
    FROM NrAiIssue WHERE event IN ('create', 'acknowledge')${issPrio(prio)} ${span(win, which)}`;
}

function trend(win, prio) {
  return `SELECT filter(count(*), WHERE event = 'open') AS opens,
    filter(count(*), WHERE event = 'close' AND durationSeconds <= 300) AS flapped
    FROM NrAiIncident WHERE event IN ('open', 'close')${incPrio(prio)} SINCE ${win.since} TIMESERIES ${win.bucket}`;
}

/** One row per condition that fired in the window, with its latest configuration. */
function conditions(win, prio) {
  return `SELECT filter(count(*), WHERE event = 'open') AS opens,
    filter(count(*), WHERE event = 'close') AS closes,
    filter(count(*), WHERE event = 'close' AND durationSeconds <= 300) AS short,
    filter(count(*), WHERE event = 'close' AND durationSeconds > 86400) AS long,
    filter(count(*), WHERE event = 'close' AND closeCause = 'EXPIRED') AS expired,
    filter(count(*), WHERE event = 'close' AND closeCause = 'LOSS_OF_SIGNAL') AS los,
    filter(count(*), WHERE event = 'open' AND priority = 'critical') AS crit,
    filter(count(*), WHERE event = 'open' AND muted = 'true') AS muted,
    filter(sum(durationSeconds), WHERE event = 'close') AS secs,
    uniqueCount(entity.guid) AS entities,
    latest(conditionName) AS name, latest(policyName) AS policy, latest(policyId) AS policyId,
    latest(incidentLink) AS link, latest(type) AS type, latest(operator) AS operator, latest(threshold) AS threshold,
    latest(thresholdDuration) AS thresholdDuration, latest(thresholdOccurrences) AS occurrences,
    latest(violationTimeLimitSeconds) AS limitSecs, latest(nrqlQuery) AS query
    FROM NrAiIncident WHERE event IN ('open', 'close')${incPrio(prio)}
    FACET conditionId SINCE ${win.since} LIMIT MAX`;
}

/** Hours in which a condition opened 3+ times (docs: "noisy" = 3+ per hour for 3+ hours). */
function chattyHours(win, prio) {
  return `FROM (SELECT count(*) AS c FROM NrAiIncident WHERE event = 'open'${incPrio(prio)}
    FACET conditionId, dateOf(timestamp), hourOf(timestamp) LIMIT MAX)
    SELECT filter(count(*), WHERE c >= 3) AS chattyHours FACET conditionId SINCE ${win.since} LIMIT MAX`;
}

function engagement(win, prio) {
  return `SELECT filter(count(*), WHERE event = 'create') AS created,
    filter(count(*), WHERE event = 'acknowledge') AS acked,
    filter(average(acknowledgeTime - activateTime), WHERE event = 'acknowledge') / 60000 AS mtti,
    filter(count(*), WHERE event = 'close') AS closed,
    filter(count(*), WHERE event = 'close' AND closeCause IN ('EXPIRED', 'closeTtl')) AS forced,
    filter(average(durationSeconds), WHERE event = 'close') / 60 AS avgMins
    FROM NrAiIssue WHERE event IN ('create', 'acknowledge', 'close')${issPrio(prio)}
    FACET policyNames SINCE ${win.since} LIMIT MAX`;
}

// ---- Single-condition drill-down -------------------------------------------------------------------------
// conditionId is a number in NRDB; comparing it with a quoted string matches nothing.
const one = id => (/^\d+$/.test(String(id)) ? `conditionId = ${id}` : `conditionId = '${esc(id)}'`);

function condDurations(win, id) {
  return `SELECT durationSeconds FROM NrAiIncident WHERE event = 'close' AND ${one(id)} SINCE ${win.since} LIMIT 2000`;
}
function condTrend(win, id) {
  return `SELECT filter(count(*), WHERE event = 'open') AS opens FROM NrAiIncident WHERE ${one(id)} SINCE ${win.since} TIMESERIES ${win.bucket}`;
}
function condEntities(win, id) {
  return `SELECT filter(count(*), WHERE event = 'open') AS opens, filter(average(durationSeconds), WHERE event = 'close') / 60 AS avgMins
    FROM NrAiIncident WHERE ${one(id)} FACET entity.name SINCE ${win.since} LIMIT 8`;
}
function condCauses(win, id) {
  return `SELECT count(*) FROM NrAiIncident WHERE event = 'close' AND ${one(id)} FACET closeCause SINCE ${win.since} LIMIT 10`;
}
/** Each distinct settings combination the condition has run with, and when it was first/last seen: reveals edits. */
function condConfigs(id) {
  return `SELECT min(timestamp) AS first, max(timestamp) AS last, count(*) AS n FROM NrAiIncident WHERE ${one(id)}
    FACET threshold, operator, thresholdDuration, aggregationDuration, thresholdOccurrences SINCE 60 days ago LIMIT 20`;
}
/** Opens since a timestamp (ms): used to show the effect of a tuning change. */
function condSince(id, sinceMs) {
  return `SELECT filter(count(*), WHERE event = 'open') AS opens FROM NrAiIncident WHERE ${one(id)} SINCE ${Math.floor(sinceMs / 1000)}`;
}

// ---- Cleanup ---------------------------------------------------------------------------------------------
function firedConditions(since) {
  return `SELECT count(*) AS n FROM NrAiIncident WHERE event = 'open' FACET conditionId SINCE ${since} LIMIT MAX`;
}

const NG_CONDITIONS = `query($id: Int!, $cursor: String) { actor { account(id: $id) { alerts {
  nrqlConditionsSearch(cursor: $cursor) { nextCursor nrqlConditions { id name enabled policyId type } } } } } }`;
const NG_POLICIES = `query($id: Int!, $cursor: String) { actor { account(id: $id) { alerts {
  policiesSearch(cursor: $cursor) { nextCursor policies { id name } } } } } }`;

module.exports = {
  incidentTotals, issueTotals, trend, conditions, chattyHours, engagement,
  condDurations, condTrend, condConfigs, condEntities, condCauses, condSince, firedConditions, NG_CONDITIONS, NG_POLICIES
};

// Shared helpers for the static snooker stats site.
const PAGES = [
  ["index.html", "Overview"],
  ["season.html", "Seasons"],
  ["leaderboard.html", "Players"],
  ["records.html", "Records"],
  ["notable.html", "Frames"],
  ["tournaments.html", "Tournaments"],
  ["events.html", "Events"],
  ["insights.html", "Insights"],
  ["predictions.html", "Predictions"],
  ["rankings.html", "Rankings"],
  ["tour.html", "Tour"],
];

function header() {
  const here = location.pathname.split("/").pop() || "index.html";
  const nav = PAGES.map(([href, label]) =>
    `<a href="${href}" class="${href === here ? "on" : ""}">${label}</a>`).join("");
  document.body.insertAdjacentHTML("afterbegin",
    `<header><div class="in"><a class="brand" href="index.html">Snooker stats</a><nav>${nav}</nav></div></header>`);
  document.body.insertAdjacentHTML("beforeend",
    `<footer>Built from legacy WST/EBSA score logs and the wst.tv feed.</footer>`);
}

// The data files are asked for by their nightly build (live.json's `base`, always fetched fresh): GitHub Pages lets the
// browser keep a file 10 minutes, and the last build's files with the new live.json don't add up (21 Dec 2026: the
// Championship League "0 matches" just after a nightly, its matches gone from live.json into the files).
const cache = {};
async function load(path) {
  if (!cache[path]) cache[path] = liveData().then(live => fetch(live && live.base ? `${path}?b=${encodeURIComponent(live.base)}` : path)).then(r => {
    if (!r.ok) throw new Error(path + ": " + r.status);
    return r.json();
  });
  return cache[path];
}

// Live scores between nightly builds (live_site.py, every 10 minutes: data/live.json): the WST matches in play and those
// finished since the build, by tournament file. Fetched past the browser's cache; null where there is none.
let LIVE;
function liveData() {
  if (LIVE === undefined) LIVE = fetch(`data/live.json?m=${Math.floor(Date.now() / 60000)}`, {cache: "no-store"})
    .then(r => r.ok ? r.json() : null).catch(() => null);
  return LIVE;
}
// A tournament file with live.json merged in: the matches finished since the build join `matches` (provisional,
// `prov`), each taking its empty box's place; a match in play goes on its box in `todo` (`live`: the score so far).
async function loadT(file) {
  const live = await liveData();
  const L = live && live.t && live.t[file];
  // an event's first day: the nightly has no file of it yet, live.json's matches are all there is
  const t = await load(`data/t/${file}.json`).catch(e => {
    if (!L) throw e;
    return (cache["live:" + file] ||= {id: L.id || file, name: L.name, matches: [], todo: [], liveOnly: 1, ...(L.team && {team: 1})});
  });
  if (!L || t.liveAt) return t;
  t.liveAt = live.built;
  const have = new Set(t.matches.map(m => m.id));
  const todo = [...(L.todo || t.todo || [])];  // (qbsf.qa's schedule as of now: a knockout drawn since the nightly)
  // a live row's empty box: by WST's fixture number, else by its two players (snookerscores' draws); its feeders put
  // in the live row's order of the players
  const pair = p => p.map(x => playerKey(x || "")).sort().join("|");
  const box = m => {
    const i = m.fx && m.fx[0] != null ? todo.findIndex(x => x.fx[0] === m.fx[0])
      : todo.findIndex(x => x.p && x.p.every(Boolean) && pair(x.p) === pair(m.p));
    if (i < 0) return [-1, m.fx || [null, null, null]];
    const x = todo[i], swapped = x.p && x.p[1] && playerKey(x.p[1]) === playerKey(m.p[0]);
    return [i, m.fx && m.fx[0] != null ? m.fx : swapped ? [x.fx[0], x.fx[2], x.fx[1]] : x.fx];
  };
  for (const m of L.done) {
    if (have.has(m.id)) continue;
    const [i, fx] = box(m);
    if (i >= 0) todo.splice(i, 1);
    t.matches.push(fx[0] != null ? {...m, fx} : m);
  }
  t.inPlay = L.play.filter(m => m.row).map(m => ({...m.row, live: m}));  // their pages (match.html): not in `matches`, which count
  for (const m of L.play) {
    if (have.has(m.id)) continue;
    const [i, fx] = box(m);
    const row = {...(i >= 0 ? todo[i] : {round: m.round, date: m.date, start: m.start, bo: m.bo}), fx, p: m.p, st: m.st, live: m};
    if (i >= 0) todo[i] = row; else todo.push(row);
  }
  t.todo = todo;
  return t;
}
const pct = v => v == null ? "" : v < 1 ? "<1%" : v > 99 ? ">99%" : v + "%";
// A match in play (live.json's `play`), in words: "2–6, session break", "4–6, 45–12 in frame 11"
const SESSION = {MID_SESSION_INTERVAL: "session break", FRAME_HAS_ENDED: "between frames"};
const liveText = m => `${m.f[0]}–${m.f[1]}` + (m.cur ? `, ${m.cur[0]}–${m.cur[1]} in frame ${m.f[0] + m.f[1] + 1}` :
  m.st === "Suspended" ? ", " + (SESSION[m.sm] || "suspended") : SESSION[m.sm] ? ", " + SESSION[m.sm] : "");
// A score in play, linked to the match's page where the frames so far are held (WST's: `row`)
const liveLink = (tid, m, text) => m.row ? matchLink(tid, m.row.id, text) : text;
// The match of a page's ?m=: in the tournament file, finished since the nightly (live.json), or in play
const findMatch = (t, id) => t.matches.find(x => String(x.id) === id) || (t.inPlay || []).find(x => String(x.id) === id);
// The events live.json has matches of (Tournaments, Events): {file: "3 in play" | "in progress"}
const liveEvents = live => Object.fromEntries(Object.entries((live && live.t) || {}).map(([file, L]) =>
  [file, L.play.length ? `${L.play.length} in play` : "in progress"]));
// A match's start in the viewer's own time zone, from UTC ("2026-12-21T11:00:00"): "Mon, 21 Dec, 11:00"
const localTime = start => new Date(start.slice(0, 16) + "Z").toLocaleString(undefined, {weekday: "short", day: "numeric",
  month: "short", hour: "2-digit", minute: "2-digit"});
// A match's times (the build's times.view): at / end in UTC ("2026-12-20T19:04"), sch: at is only the scheduled start
const SCHED = "Scheduled start (UTC), not when it began; of a match of several sessions, its last one's";
const span = (a, b) => { const m = Math.round((new Date(b + "Z") - new Date(a + "Z")) / 6e4); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
const utcTime = iso => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString("en-GB", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC"}) + " UTC";
};
// Under each page's title: when the nightly build was made (stats, ratings, rankings: once a day), and on the pages
// showing live.json's matches (`liveNote(built)`) when those were.
async function asOf() {
  const h = document.querySelector("main h1");
  const t = await load("data/totals.json").catch(() => null);
  if (!h || !t || !t.built) return;
  h.insertAdjacentHTML("afterend", `<p class="asof muted small" title="Results, stats, ratings and rankings are rebuilt once a day">` +
    `Updated ${esc(utcTime(t.built))} (nightly)<span class="asof-live"></span></p>`);
}
const ASOF = asOf();
async function liveNote(built) {
  await ASOF;
  const el = document.querySelector(".asof-live");
  if (el && built) el.innerHTML = ` · live scores ${esc(utcTime(built))}, ` +
    `<span title="Matches in play and finished since the nightly build, from the live scoring feed: their stats and the ratings come with the next nightly build">provisional</span>`;
}

const qs = k => new URLSearchParams(location.search).get(k);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";
const num = v => v == null ? "" : (typeof v === "number" ? v.toLocaleString("en-GB") : v);
const mmss = s => s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const season = s => s ? `${s - 1}/${String(s).slice(2)}` : "unknown";
// a walkover's score ("w/o"), or (wo 2) a match won with no score known, "W–L" from the first player's side
const woText = (wo, firstWon) => wo === 2 ? (firstWon ? "W–L" : "L–W") : "w/o";
const playerLink = n => `<a href="player.html?p=${encodeURIComponent(slug(n))}">${esc(n)}</a>`;
// one side of a match: a team event's teams have no pages (their players: its Teams view)
const sideLink = (t, n) => t && t.team ? esc(n) : playerLink(n);
const matchLink = (tid, mid, text, frame) =>
  `<a href="match.html?t=${encodeURIComponent(slug(tid))}&m=${encodeURIComponent(mid)}${frame ? "&fr=" + frame : ""}">${text}</a>`;

// Shot rows of a frame (`f.sh`): [player, kind, ball, points, clock, shot_time, inferred];
// kind is frame_start, shot (potted nothing: a miss or safety), pot or foul.
const BALL = {Red: "#c62828", Yellow: "#f9d71c", Green: "#2e7d32", Brown: "#6d4c41", Blue: "#1565c0", Pink: "#f48fb1", Black: "#212121"};
const isLive = f => f.sh.some(s => s[1] === "shot");  // live captures have every shot, other sources pots and fouls only
// Indexes of the rows in `f.sh` that are a further red of the shot before: a red straight after a red by the same player,
// entered within seconds (checked on video). Live captures only: other sources have no shot times. The rows stay as they are.
const SAME_SHOT_SECONDS = 3;
function sameShotReds(f) {
  const out = new Set();
  if (!isLive(f)) return out;
  f.sh.forEach((s, i) => {
    const a = f.sh[i - 1];
    if (a && s[1] === "pot" && s[2] === "Red" && a[1] === "pot" && a[2] === "Red" && a[0] === s[0] && !s[6] && !a[6]
        && a[5] > 0 && s[5] > 0 && s[5] < SAME_SHOT_SECONDS) out.add(i);
  });
  return out;
}
function ball(s) {
  const name = s[2] || `${s[3]} points, ball unknown`;
  return `<span class="ball${s[6] ? " guess" : ""}" style="background:${BALL[s[2]] || "#999"}" title="${esc(name)}${s[6] ? " (inferred)" : ""}"></span>`;
}
// The shot rows of each visit in `f.v` (null where they can't be lined up).
function visitShots(f) {
  const pots = f.sh.filter(s => s[1] === "pot" || s[1] === "foul");
  let i = 0;
  return f.v.map(([pl, pts, foul]) => {
    if (foul) return pots[i] && pots[i][1] === "foul" ? [pots[i++]] : null;
    const out = [];
    let sum = 0;
    while (sum < pts && pots[i] && pots[i][1] === "pot" && pots[i][0] === pl) { out.push(pots[i]); sum += pots[i++][3] || 0; }
    return sum === pts ? out : null;
  });
}

// A frame's `rb`: 1 the balls show a respotted black, 2 the visits look like one (stats.respotted_black).
const RESPOT_HELP = "Level after the final black, so the black went back on the table: the next pot or foul settled the frame.";

// Data we hold for a match or tournament (`dl`; a tournament: its best match): 3 every shot (misses and safeties too),
// 2 breaks and the order the balls went in, 1 breaks (every scoring visit), 0 frame scores or the result only.
const DL = ["scores", "breaks", "potting sequence", "every shot"];
// A player's name compared loosely: case, accents, word order aside, and the letters that don't decompose folded as
// names.ascii_fold does (Michał / Michal Kotiuk: "ł" kept no "l" and broke the 2026/27 Q Tour Event Four draw).
const LETTERS = {"ł": "l", "ø": "o", "đ": "d", "ß": "ss", "æ": "ae", "ı": "i", "þ": "th", "ð": "d"};
const playerKey = p => p.toLowerCase().replace(/[łøđßæıþð]/g, c => LETTERS[c]).normalize("NFD").replace(/[^a-z ]/g, "")
  .split(/\s+/).filter(Boolean).sort().join(" ");
const dlClass = dl => dl ? `d${dl}` : "";
const dlKey = () => '<p class="muted small dlkey">Highlighted: <span class="d1">breaks</span> ' +
  '<span class="d2">breaks + potting sequence</span> <span class="d3">every shot (misses and safeties too)</span>; ' +
  'plain rows have frame scores or the result only.</p>';

// Sortable table. cols: [{k, label, fmt?, l?, html?}]; opts.rowClass(row) gives a row its class.
function table(el, cols, rows, opts = {}) {
  let sortKey = opts.sort ?? null, asc = !!opts.asc;
  const limit = opts.limit ?? 500;
  function render() {
    let data = rows.slice();
    if (sortKey) {
      data.sort((a, b) => {
        const x = a[sortKey], y = b[sortKey];
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        const c = typeof x === "string" ? x.localeCompare(y) : x - y;
        return asc ? c : -c;
      });
    }
    const head = cols.map(c => `<th data-k="${c.k}" class="${c.l ? "l" : ""} ${c.k === sortKey ? "sorted" + (asc ? " asc" : "") : ""}" title="${esc(c.title || "")}">${c.label}</th>`).join("");
    const body = data.slice(0, limit).map((r, i) => `<tr class="${opts.rowClass ? opts.rowClass(r) : ""}">` + cols.map(c => {
      const v = c.k === "#" ? i + 1 : r[c.k];
      const out = c.html ? c.html(r, v) : esc(c.fmt ? c.fmt(v, r) : num(v));
      return `<td class="${c.l ? "l" : ""}">${out}</td>`;
    }).join("") + "</tr>").join("");
    el.innerHTML = `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>` +
      (data.length > limit ? `<p class="muted small">Showing ${limit} of ${data.length}</p>` : "");
    el.querySelectorAll("th").forEach(th => th.onclick = () => {
      const k = th.dataset.k;
      if (k === "#") return;
      if (sortKey === k) asc = !asc; else { sortKey = k; asc = false; }
      render();
    });
  }
  render();
}

// A season (2027: "2026/27") or a calendar year ("y2026"), as the Seasons, Players and Records pages name them (`p=`)
const periodName = p => p === "all" ? "All time" : p[0] === "y" ? p.slice(1) : season(+p);
// The options of a period selector: all time (where there is one), the seasons, the calendar years, the latest first
const periodOptions = (rows, all) => (all ? '<option value="all">All time</option>' : "") +
  [["Seasons", r => r.p[0] !== "y"], ["Calendar years", r => r.p[0] === "y"]].map(([label, f]) =>
    `<optgroup label="${label}">${rows.filter(f).map(r => `<option value="${r.p}">${periodName(r.p)}</option>`).join("")}</optgroup>`).join("");

// The player tables of the Players page and of a season's or year's Players tab: the views, their columns and first sort
const VIEWS = {
  breaks: [["avg_break", "Avg break", "Average scoring visit"], ["breaks", "Breaks"], ["b50", "50+"], ["b100", "100+"],
           ["high_break", "Highest"], ["ast", "Avg shot time", "Seconds; wst.tv feed and snookerscores sheets only"]],
  results: [["matches", "Matches"], ["won", "Won"], ["win_pct", "Match %"], ["frames", "Frames"], ["frame_pct", "Frame %"],
            ["first_frame_pct", "1st frame %"], ["deciders", "Deciders"], ["decider_pct", "Decider %"]],
  pressure: [["close", "Close frames", "Margin under 30"], ["close_pct", "Close won %"],
             ["lead50", "Led by 50+"], ["lead50_lost_pct", "Lost from 50+ ahead %"],
             ["behind50", "Trailed by 50+"], ["behind50_won_pct", "Won from 50+ behind %"], ["snooker_wins", "Won needing snookers"]],
  pace: [["frame_time", "Avg frame time", "Average length of frames the player played"], ["ast", "Avg shot time"],
         ["pot_rate", "Pot rate %", "Official, wst.tv feed only"], ["fouls_per_frame", "Foul pts given/frame"]],
  potting: [["with_red", "Colours with reds", "Colours potted straight after a red; frames with every ball on record only"],
            ["black_pct", "Black %", "Shares shown from 200 colours"], ["pink_pct", "Pink %"], ["blue_pct", "Blue %"],
            ["avg_colour", "Avg colour", "Average value of the colour taken with a red"],
            ["first_black_pct", "1st colour black %", "Black as the first colour of a break; shown from 50 breaks"]],
  breakoff: [["broke", "Frames broken off", "Who broke off: old WST live scoring (2016-23), live captures, Sportradar, snookerscores sheets"],
             ["broke_won_pct", "Won breaking off %"], ["faced", "Opponent broke off"], ["faced_won_pct", "Won when opponent broke %"],
             ["break_off_edge", "Difference", "Won breaking off % minus won when the opponent broke %; from 100 frames each"]],
};
const DEFAULT_SORT = {breaks: "avg_break", results: "frame_pct", pressure: "behind50_won_pct", pace: "frame_time", potting: "avg_colour", breakoff: "broke_won_pct"};
const VIEW_NAMES = {breaks: "Breaks", results: "Results", pressure: "Pressure", pace: "Pace & fouls", potting: "Potting", breakoff: "Break-off"};
const viewOptions = Object.entries(VIEW_NAMES).map(([k, label]) => `<option value="${k}">${esc(label)}</option>`).join("");
function statTable(el, rows, view, sortBy) {
  const cols = [{k: "#", label: "#"}, {k: "player", label: "Player", l: true, html: r => playerLink(r.player)},
    ...VIEWS[view].map(([k, label, title]) => ({k, label, title, fmt: k === "frame_time" ? mmss : undefined,
      // the 100+ count opens the player's list of centuries
      html: k === "b100" ? r => r.b100 ? `<a href="player.html?p=${encodeURIComponent(slug(r.player))}#centuries">${r.b100}</a>` : "0" : undefined}))];
  if (view !== "results") cols.splice(2, 0, {k: "matches", label: "Matches"});
  table(el, cols, rows, {sort: sortBy || DEFAULT_SORT[view], asc: view === "pace"});
}

// The events with matches to come (data/predictions.json, predict.py): {file: {name, rows, next}}, those with results since
// the nightly build as live.json has them
async function predictions() {
  const [all, live] = await Promise.all([load("data/predictions.json").catch(() => ({})), liveData()]);
  return Object.fromEntries(Object.entries(all).map(([file, e]) => [file, {...e, file, ...(live && live.pred && live.pred[file])}]));
}
const chance = c => c >= 0.9995 ? "100%" : c >= 0.995 ? ">99%" : c >= 0.1 ? Math.round(100 * c) + "%" : c >= 0.001 ? (100 * c).toFixed(1) + "%" : "<0.1%";
// Each player's chance of winning the event and of reaching its rounds; n: the first n players only
function chanceTable(el, e, n) {
  // the rounds up to the one everybody left is in, or enters in: it says nothing
  // (nor one that most start in: a handful of qualifying matches before the Last 128, their chances with the matches)
  const starts = (r, d) => d >= r[3].length - 1;
  let deep = 1;
  while (e.rows.some(r => (r[3][deep] ?? 1) < 0.9995) && e.rows.filter(r => starts(r, deep)).length <= 0.75 * e.rows.length) deep++;
  const began = e.rows.some(r => r[4] != null);
  const ROUND = ["Wins it", "Final", "Semi-finals", "Quarter-finals"];
  const rows = e.rows.map(([p, r, frames, cs, was]) => ({p, r, few: frames < 100, was, first: cs.length - 1, ...Object.fromEntries(cs.map((c, i) => ["c" + i, c]))}));
  // "in": won their way there; blank: the round they start in
  const cell = (k, d) => r => r[k] == null || d === r.first ? "" : r[k] >= 0.9995 && k !== "c0" ? '<span class="muted">in</span>' : k === "c0"
    ? `<span class="cbar" style="--c:${(100 * r[k] / rows[0].c0).toFixed(1)}%"><b>${chance(r[k])}</b></span>` : chance(r[k]);
  table(el, [
    {k: "#", label: "#"},
    {k: "p", label: "Player", l: true, html: r => playerLink(r.p) + (r.few ? ' <span class="muted" title="Fewer than 100 frames on record: a rough guess">?</span>' : "")},
    {k: "c0", label: ROUND[0], html: cell("c0")},
    ...(began ? [{k: "was", label: "Before it began", title: "The chance of winning the event as it started", html: r => r.was == null ? "" : chance(r.was)}] : []),
    ...Array.from({length: Math.max(0, deep - 1)}, (_, i) => i + 1).map(d => ({k: "c" + d, label: ROUND[d] || `Last ${2 ** d}`, title: "The chance of reaching it", html: cell("c" + d, d)})),
    {k: "r", label: "Rating", fmt: v => v.toFixed(2)},
  ], n ? rows.slice(0, n) : rows, {sort: "c0"});
}

// The Records lists ({key: {title, rows}}), a panel each: the Records page's, a season's or a year's
const TIME_KEYS = new Set(["frame_time", "short_frame_time"]);
const recordValue = (key, v) => TIME_KEYS.has(key) ? mmss(v) : key === "upsets" ? v + "%" : key === "peak_rating" ? "+" + v.toFixed(2) : num(v);
// a row of one match links it; a season's or an event's total has no match (an event links its page)
const recordLink = (x, text) => x.m ? matchLink(x.t, x.m, text, x.f) : x.t ? `<a href="tournament.html?t=${encodeURIComponent(slug(x.t))}">${text}</a>` : text;
function recordPanels(out, recs, n) {
  out.innerHTML = "";
  for (const [key, r] of Object.entries(recs)) {
    if (!r.rows.length) continue;
    const box = document.createElement("div");
    box.className = "panel";
    box.innerHTML = `<h3>${esc(r.title)}</h3><div></div>`;
    out.appendChild(box);
    const rows = r.rows.slice(0, n);
    table(box.lastChild, [
      {k: "#", label: "#"},
      {k: "v", label: "", html: x => recordLink(x, esc(recordValue(key, x.v)))},
      {k: "who", label: "", l: true, html: x => x.pl ? playerLink(x.pl) + (x.o ? ` <span class="muted">beat</span> ${playerLink(x.o)}` : "") : `${playerLink(x.p1)} v ${playerLink(x.p2)}`},
      {k: "d", label: "", l: true, html: x => recordLink(x, `${esc(x.tn)}${x.f ? ", fr " + x.f : ""}`) +
        ` <span class="muted">${[x.s, x.x].filter(Boolean).map(esc).join(", ")}${x.d ? " · " + x.d : ""}</span>`},
    ], rows, {limit: n});
  }
}

header();

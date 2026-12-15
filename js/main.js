import { config } from "./config.js";
import { isStale, loadStandings, phaseAt, pickSource } from "./data.js";
import { filterByHandle, rankBoard } from "./rank.js";
import { formatUpdated } from "./time.js";
import { sprintTotals } from "./totals.js";

const $ = (id) => document.getElementById(id);
const status = $("status");
const staleWarning = $("staleWarning");
const countdown = $("countdown");
const clock = $("clock");
const totals = $("totals");
const tabs = $("tabs");
const searchWrap = $("searchWrap");
const searchInput = $("search");
const tableWrap = $("tableWrap");
const rowsEl = $("rows");
const message = $("message");

const source = pickSource(location.hostname, location.search);
let snapshot = null;
let error = "";
let board = "all";

if (source.mock) {
  $("previewBanner").hidden = false;
}
document.querySelectorAll("[data-home]").forEach((a) => (a.href = config.homeUrl));

function phase() {
  return source.mock ? source.phase : phaseAt(Date.now());
}

function escape(value) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&" + "#39;" };
  return String(value).replace(/[&<>"']/g, (c) => map[c]);
}

function drawClock() {
  const left = Math.max(0, Math.floor((new Date(config.start).getTime() - Date.now()) / 1000));
  const parts = [
    [Math.floor(left / 86400), "days"],
    [Math.floor(left / 3600) % 24, "hours"],
    [Math.floor(left / 60) % 60, "minutes"],
    [left % 60, "seconds"],
  ];
  clock.innerHTML = parts
    .map(([n, unit]) => `<div><b>${String(n).padStart(2, "0")}</b><span>${unit}</span></div>`)
    .join("");
}

function updateCountdownLabel() {
  const left = Math.max(0, Math.floor((new Date(config.start).getTime() - Date.now()) / 1000));

  const days = Math.floor(left / 86400);
  const hours = Math.floor((left % 86400) / 3600);
  const minutes = Math.floor((left % 3600) / 60);

  const formatUnit = (value, unit) => `${value} ${unit}${value === 1 ? "" : "s"}`;

  const parts = [];
  if (days > 0) parts.push(formatUnit(days, "day"));
  if (days > 0 || hours > 0) parts.push(formatUnit(hours, "hour"));
  if (days > 0 || hours > 0 || minutes > 0) parts.push(formatUnit(minutes, "minute"));

  countdown.setAttribute(
    "aria-label",
    parts.length ? `Starts in ${parts.join(", ")}` : "Starts in less than a minute",
  );
}

function showMessage(text) {
  tableWrap.hidden = true;
  message.hidden = false;
  message.textContent = text;
}

// the data has no names, so the first letter of the handle stands in
function initial(handle) {
  return handle.charAt(0).toUpperCase();
}

function row(c) {
  const handle = escape(c.handle);
  const profile = `https://github.com/${encodeURIComponent(c.handle)}`;
  // mock handles aren't real accounts, so no avatars or profile links for them
  const who = source.mock
    ? `<span class="avatar" aria-hidden="true">${escape(initial(c.handle))}</span><span>${handle}</span>`
    : `<img src="${profile}.png?size=64" alt="" loading="lazy"><a href="${profile}">${handle}</a>`;
  return `<tr class="${c.rank === 1 ? "top" : ""}">
    <td class="num rank">${c.rank ?? "–"}</td>
    <td><div class="who">${who}</div></td>
    <td class="num year">${c.year === 1 ? "1st" : "2nd"}</td>
    <td class="num">${c.solved.easy}</td>
    <td class="num">${c.solved.medium}</td>
    <td class="num">${c.solved.hard}</td>
    <td class="num points">${c.points}</td>
  </tr>`;
}

function renderStatus(p) {
  let text = p === "over" ? "Final standings." : "Live.";
  const updated = snapshot?.generatedAt ? formatUpdated(snapshot.generatedAt) : "";
  if (updated) text += ` ${updated}.`;
  if (error) text += " Showing the last copy we loaded.";
  status.textContent = text;
}

function render() {
  const p = phase();
  countdown.hidden = p !== "before";
  totals.hidden = p === "before" || !snapshot;
  tabs.hidden = p === "before";
  searchWrap.hidden = p === "before";

  if (p === "before") {
    status.textContent = "Goes live when the sprint starts on 15 December.";
    staleWarning.hidden = true;
    tableWrap.hidden = true;
    message.hidden = true;
    return;
  }
  if (!snapshot) {
    searchWrap.hidden = true;
    status.textContent = error || "Loading the latest standings…";
    staleWarning.hidden = true;
    showMessage(error ? "Couldn't load the standings." : "Loading…");
    return;
  }

  renderStatus(p);
  staleWarning.hidden = !isStale(snapshot.generatedAt, p);

  const stats = sprintTotals(snapshot);
  totals.querySelectorAll("[data-total]").forEach((el) => {
    el.textContent = stats[el.dataset.total].toLocaleString("en-IN");
  });

  const ranked = rankBoard(snapshot.contributors, board);
  if (!ranked.length) {
    searchWrap.hidden = true;
    showMessage("No one on this board yet.");
    return;
  }

  const query = searchInput.value.trim();
  const rows = filterByHandle(ranked, query);
  if (!rows.length) {
    showMessage(`No contributors matching "${query}".`);
    return;
  }

  message.hidden = true;
  tableWrap.hidden = false;
  rowsEl.innerHTML = rows.map(row).join("");
  rowsEl.querySelectorAll("img").forEach((img) => {
    img.addEventListener(
      "error",
      () => {
        const fallback = document.createElement("span");
        fallback.className = "avatar";
        fallback.setAttribute("aria-hidden", "true");
        fallback.textContent = initial(img.nextElementSibling.textContent);
        img.replaceWith(fallback);
      },
      { once: true },
    );
  });
}

async function refresh() {
  if (phase() === "before") return render();
  try {
    snapshot = await loadStandings(source, phase());
    error = "";
  } catch (e) {
    error =
      e instanceof TypeError ? "Couldn't reach the leaderboard. Check your connection." : e.message;
  }
  render();
}

tabs.querySelectorAll("button").forEach((button) => {
  button.addEventListener("click", () => {
    board = button.dataset.board;
    tabs
      .querySelectorAll("button")
      .forEach((b) => b.setAttribute("aria-selected", String(b === button)));
    render();
  });
});

const isMobile = window.matchMedia("(max-width: 600px)");
const syncSearchPlaceholder = () => {
  searchInput.placeholder = isMobile.matches ? "Search by handle" : "Search by handle (press /)";
};
syncSearchPlaceholder();
isMobile.addEventListener("change", syncSearchPlaceholder);

searchInput.addEventListener("input", () => render());

document.addEventListener("keydown", (e) => {
  const active = document.activeElement;
  const isTyping =
    active &&
    (active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.tagName === "SELECT" ||
      active.isContentEditable);

  if (e.key === "/" && !isTyping && !searchWrap.hidden) {
    e.preventDefault();
    searchInput.focus();
  } else if (e.key === "Escape" && (active === searchInput || searchInput.value)) {
    searchInput.value = "";
    render();
  }
});

let lastPhase = phase();
setInterval(() => {
  if (phase() === "before") drawClock();
  if (phase() !== lastPhase) {
    lastPhase = phase();
    refresh();
  }
}, 1000);

setInterval(() => {
  if (snapshot) staleWarning.hidden = !isStale(snapshot.generatedAt, phase());
  if (snapshot && phase() !== "before") renderStatus(phase());
  if (phase() === "before") {
    updateCountdownLabel();
  }
}, 60_000);

setInterval(() => {
  if (phase() === "live" && !source.mock) refresh();
}, config.refreshMs);

drawClock();

if (phase() === "before") {
  updateCountdownLabel();
}

refresh();

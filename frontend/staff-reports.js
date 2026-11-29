// The Speak Up reports page for staff: what students have told staff about
// something wrong (docs/setup-speak-up.sql). Its own page, apart from the
// suggestion review.
import { sb, el, signIn, watchSession } from "./common.js?v=2";

const $ = (id) => document.getElementById(id);

function gate(message, kind = "info") {
  $("gate").textContent = message;
  $("gate").className = `notice ${kind}`;
  $("gate").hidden = false;
  $("reports-section").hidden = true;
}

// ------------------------------------------------------------------ Speak Up reports

const REPORT_STATUS = { new: "New", in_hand: "Being handled", closed: "Closed" };
const NOTE_PROMPT = {
  new: "Why is it being reopened? (optional)",
  in_hand: "What is being done? (optional)",
  closed: "What was done? (optional)",
};
const NOTE_EXAMPLE = {
  new: "e.g. It has happened again.",
  in_hand: "e.g. Class teacher informed; watching the dining hall at breakfast this week.",
  closed: "e.g. Spoke to the students involved and their parents. No further incidents.",
};

async function loadReports() {
  const section = $("reports-section");
  const { data, error } = await sb.rpc("staff_reports");
  if (error) {
    gate(
      error.message.includes("Staff access required")
        ? "That account is not on the staff list. Ask an administrator to add you."
        : error.message,
      "warn",
    );
    return;
  }
  $("gate").hidden = true;
  section.hidden = false;
  const open = data.filter((r) => r.status !== "closed");
  const urgent = open.filter((r) => r.urgency === "urgent").length;
  $("reports-count").textContent = data.length
    ? `${open.length} open` + (urgent ? ` · ${urgent} urgent` : "") + ` · ${data.length - open.length} closed`
    : "Nothing yet";

  const list = $("reports-list");
  if (!data.length) {
    list.replaceChildren(el("li", "hint", "No reports yet. Students send them from the Speak Up tab on the home page."));
    return;
  }
  list.replaceChildren(...data.map((r) => {
    const li = el("li", `report-item report-${r.status}` + (r.urgency === "urgent" ? " is-urgent" : ""));
    const head = el("div", "report-head");
    if (r.urgency === "urgent") head.append(el("span", "report-tag tag-urgent", "Urgent"));
    head.append(el("span", "report-tag", r.category || "Not sorted yet"));
    if (!r.checked) head.append(el("span", "report-tag", "AI was busy: not checked"));
    head.append(el("span", "report-when mono", new Date(r.created_at).toLocaleString(undefined, {
      day: "numeric", month: "short", hour: "numeric",
    })));
    li.append(head);
    if (r.summary) li.append(el("p", "report-summary", r.summary));
    li.append(el("p", "report-text", r.report));
    if (r.place) {
      const place = el("p", "report-place");
      place.append(el("span", "mono", "Where and when"), el("span", null, r.place));
      li.append(place);
    }
    li.append(el("p", "report-from" + (r.reporter_email ? " is-named" : ""),
      r.reporter_email ? `From ${r.reporter_email}, who asked to be contacted.` : "Anonymous. Nobody can find out who sent it."));

    // What has been done so far: every status change, with its note.
    const done = (r.actions ?? []).filter((x) => x.note || x.status !== "new");
    if (done.length) {
      const log = el("ol", "report-log");
      for (const x of done) {
        const item = el("li");
        item.append(
          el("span", "report-log-head mono", `${REPORT_STATUS[x.status] ?? x.status} · ${new Date(x.at).toLocaleString(undefined, {
            day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
          })}`),
        );
        if (x.note) item.append(el("span", "report-log-note", x.note));
        log.append(item);
      }
      const box = el("div", "report-history");
      box.append(el("p", "report-history-title mono", "What's been done"), log);
      li.append(box);
    }

    // Changing the status opens a short note: what is being done, or what
    // was done. The note is optional; "Add a note" keeps the status.
    const actions = el("div", "report-actions");
    const noteBox = el("form", "report-note-form");
    noteBox.hidden = true;
    const openNote = (status) => {
      noteBox.replaceChildren();
      const label = el("label", "report-note-label", NOTE_PROMPT[status] ?? "Add a note");
      const area = el("textarea", "report-note");
      area.maxLength = 1000;
      area.rows = 3;
      area.placeholder = NOTE_EXAMPLE[status] ?? "";
      label.append(area);
      const save = el("button", "qbtn is-on", status === r.status ? "Save note" : `Save as ${REPORT_STATUS[status]}`);
      save.type = "submit";
      const cancel = el("button", "qbtn", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", () => { noteBox.hidden = true; });
      const row = el("div", "report-actions");
      row.append(save, cancel);
      noteBox.append(label, row);
      noteBox.onsubmit = async (e) => {
        e.preventDefault();
        if (status === r.status && !area.value.trim()) return;
        save.disabled = true;
        const { error: setError } = await sb.rpc("staff_set_report_status", {
          p_id: r.id, p_status: status, p_note: area.value.trim() || null,
        });
        if (setError) {
          alert(setError.message);
          save.disabled = false;
          return;
        }
        await loadReports();
      };
      noteBox.hidden = false;
      area.focus();
    };
    for (const [value, label] of Object.entries(REPORT_STATUS)) {
      const b = el("button", "qbtn" + (r.status === value ? " is-on" : ""), label);
      b.type = "button";
      b.disabled = r.status === value;
      b.addEventListener("click", () => openNote(value));
      actions.append(b);
    }
    const add = el("button", "qbtn report-add-note", "Add a note");
    add.type = "button";
    add.addEventListener("click", () => openNote(r.status));
    actions.append(add);
    li.append(actions, noteBox);
    return li;
  }));
}

const heroSignIns = [...document.querySelectorAll("[data-signin]")];
heroSignIns.forEach((b) => b.addEventListener("click", signIn));

$("reports-refresh").addEventListener("click", async (e) => {
  e.target.disabled = true;
  await loadReports();
  e.target.disabled = false;
});

watchSession(async (session) => {
  heroSignIns.forEach((b) => (b.hidden = !!session));
  if (!session) {
    gate("Sign in with your staff Google account to read reports.");
    return;
  }
  await loadReports();
});

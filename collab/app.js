import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { SUPABASE_URL, SUPABASE_ANON_KEY, FUNCTIONS_URL, REDIRECT_TO } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, detectSessionInUrl: true, autoRefreshToken: true },
});

const $ = (id) => document.getElementById(id);
let catalog = { pages: [], default_page_id: "78" };
let page = null;
let session = null;
let role = null; // 'owner' | 'sister'
let meEmail = "";
let suggestions = [];
let comments = [];

function isOwner() { return role === "owner"; }

function initials(email) {
  const name = (email || "").split("@")[0].replace(/[._-]+/g, " ");
  const parts = name.trim().split(" ");
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || "?").slice(0, 2).toUpperCase();
}

function prettyName(email) {
  if (!email) return "Someone";
  if (isOwnerEmail(email)) return "Teri";
  if (role === "sister" && email.toLowerCase() === meEmail.toLowerCase()) return "You";
  if (email.toLowerCase() !== meEmail.toLowerCase() && !isOwnerEmail(email)) return "Sister";
  return email.split("@")[0];
}

function isOwnerEmail(email) {
  const e = (email || "").toLowerCase();
  return e === "teri.r.huff@gmail.com" || e === "vril.solutions.00@gmail.com";
}

function findPage(id) {
  return catalog.pages.find((p) => p.page_id === String(id) || (p.page_ids || []).includes(String(id))) || catalog.pages[0];
}

function previewSrc(p) {
  // Same-origin path so approved overlays in overlay.js appear after Pages updates.
  return new URL("../" + p.href, window.location.href).href;
}

function showLogin() {
  $("login-view").classList.remove("hidden");
  $("app-view").classList.add("hidden");
}

function showApp() {
  $("login-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
}

async function loadCatalog() {
  const res = await fetch("pages-index.json");
  catalog = await res.json();
  const sel = $("page-select");
  sel.innerHTML = "";
  for (const p of catalog.pages) {
    const opt = document.createElement("option");
    opt.value = p.page_id;
    opt.textContent = `${p.span} · ${p.title}`;
    sel.appendChild(opt);
  }
}

function setPage(id) {
  page = findPage(id);
  $("page-select").value = page.page_id;
  $("preview").src = previewSrc(page);
  render();
}

function fmtWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";
}

function renderHistory() {
  const list = $("history-list");
  const mine = suggestions
    .filter((s) => s.page_id === page.page_id || (page.page_ids || []).includes(s.page_id))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (!mine.length) {
    list.innerHTML = `<p class="history-empty">No edits on this page yet.</p>`;
    return;
  }
  list.innerHTML = mine.map((s) => `
    <div class="hist-item" data-sid="${s.id}">
      <span class="status status-${s.status}">${s.status}</span>
      <div>
        <div class="hist-field">${escapeHtml(s.field_label || "Proposed edit")}</div>
        <div class="hist-meta">${escapeHtml(prettyName(s.author_email))} · ${fmtWhen(s.created_at)}</div>
      </div>
    </div>`).join("");
  list.querySelectorAll(".hist-item").forEach((el) => {
    el.addEventListener("click", () => {
      $("tab-thread").click();
      const target = document.querySelector(`[data-event="${el.dataset.sid}"]`);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  });
}

function renderThread() {
  const box = $("thread");
  const onPage = (row) => row.page_id === page.page_id || (page.page_ids || []).includes(row.page_id);
  const events = [
    ...comments.filter(onPage).map((c) => ({ kind: "comment", at: c.created_at, row: c })),
    ...suggestions.filter(onPage).map((s) => ({ kind: "suggestion", at: s.created_at, row: s })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));

  if (!events.length) {
    box.innerHTML = `<p class="thread-empty">No comments yet. Write a note about this page to start the thread.</p>`;
    return;
  }

  box.innerHTML = events.map((ev) => ev.kind === "comment" ? commentHtml(ev.row) : suggestionHtml(ev.row)).join("");
  box.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => review(btn.dataset.id, btn.dataset.action));
  });
  box.scrollTop = box.scrollHeight;
}

function commentHtml(c) {
  const mine = (c.author_email || "").toLowerCase() === meEmail.toLowerCase();
  const who = c.author_role === "owner" ? "Teri" : prettyName(c.author_email);
  const side = c.author_role === "owner" || mine ? "msg-owner" : "msg-sister";
  return `<div class="msg ${side}">
    <div class="msg-meta"><span>${escapeHtml(who)}</span><span>${fmtWhen(c.created_at)}</span></div>
    <div class="bubble">${escapeHtml(c.body)}</div>
  </div>`;
}

function suggestionHtml(s) {
  const actions = (isOwner() && s.status === "pending")
    ? `<div class="actions">
        <button class="btn btn-approve" type="button" data-action="approve" data-id="${s.id}">Approve edit</button>
        <button class="btn btn-reject" type="button" data-action="reject" data-id="${s.id}">Reject</button>
      </div>
      <p class="approve-hint">Only Teri can approve. Approve commits the change to the public journal as its own git commit, so it can be undone.</p>`
    : `<p class="approve-hint">${statusLine(s)}</p>`;
  return `<div class="thread-event" data-event="${s.id}">
    <div class="msg msg-bot">
      <div class="msg-meta">Proposed edit · ${escapeHtml(prettyName(s.author_email))} · ${fmtWhen(s.created_at)}</div>
    </div>
    <div class="proposal">
      <div class="proposal-top">
        <span class="proposal-kicker">Proposed edit</span>
        <span class="proposal-page">${escapeHtml(s.page_label || "")} · ${escapeHtml(s.field_label || "")}</span>
      </div>
      <div class="diff">
        <div class="diff-block diff-before">
          <div class="diff-label">Before</div>
          <p class="diff-text">${escapeHtml(s.before_text)}</p>
        </div>
        <div class="diff-block diff-after">
          <div class="diff-label">After</div>
          <p class="diff-text">${escapeHtml(s.after_text)}</p>
        </div>
      </div>
      ${s.note ? `<p class="approve-hint" style="padding-top:0">From the note: “${escapeHtml(s.note)}”</p>` : ""}
      ${actions}
    </div>
  </div>`;
}

function statusLine(s) {
  if (s.status === "approved") {
    const sha = s.github_commit_sha ? ` Commit ${s.github_commit_sha.slice(0, 7)}.` : "";
    return `Approved ${fmtWhen(s.decided_at)}.${sha}`;
  }
  if (s.status === "rejected") {
    return `Rejected ${fmtWhen(s.decided_at)}${s.reject_reason ? ": " + s.reject_reason : "."}`;
  }
  return "Pending Teri’s review.";
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function render() {
  if (!page) return;
  const pending = suggestions.filter((s) => s.status === "pending").length;
  $("pending-pill").classList.toggle("hidden", !isOwner() || pending === 0);
  $("pending-count").textContent = String(pending);
  renderHistory();
  renderThread();
}

async function refreshData() {
  const [sRes, cRes] = await Promise.all([
    supabase.from("journal_suggestions").select("*").order("created_at", { ascending: true }),
    supabase.from("journal_comments").select("*").order("created_at", { ascending: true }),
  ]);
  if (sRes.error) console.warn(sRes.error);
  if (cRes.error) console.warn(cRes.error);
  suggestions = sRes.data || [];
  comments = cRes.data || [];
  render();
}

function botProposal(note) {
  const fields = page.fields || [];
  const field = fields[0];
  if (!field) return null;
  const lower = note.toLowerCase();
  // Only auto-propose when the note looks like an edit request about this page's known prompt.
  const hints = ["change", "instead", "opening", "formal", "wording", "means", "could it", "can we", "replace", "edit"];
  if (!hints.some((h) => lower.includes(h))) return null;
  let after = field.before_text;
  // Light, reversible suggestion: if they quote a replacement, use it; otherwise keep the human note as the requested change and leave after blank-safe.
  const quoted = note.match(/[“"]([^”"]+)[”"]/g);
  if (quoted && quoted.length >= 2) {
    const a = quoted[0].replace(/[“”"]/g, "");
    const b = quoted[1].replace(/[“”"]/g, "");
    if (field.before_text.includes(a)) after = field.before_text.replace(a, b);
  } else if (/instead of|not just|rather than|instead/i.test(note) && /quiet morning|house wakes|late-night/i.test(note)) {
    after = field.before_text.replace(
      /Before the gifts and the noise, make a little room to be still\./i,
      "In the quiet morning before the house wakes up, make a little room to be still."
    );
    if (after === field.before_text && /birth of Jesus/i.test(field.before_text)) {
      after = "A day to celebrate the birth of Jesus. In the quiet morning before the house wakes up, let the joy be simple and the gratitude out loud.";
    }
  }
  if (after === field.before_text) {
    // Still open a proposed edit so Teri can review; after_text starts as the current line plus a note marker.
    after = field.before_text;
  }
  return {
    field_label: field.field_label,
    before_text: field.before_text,
    after_text: after,
    region: field.region || { sheet: field.sheet || "l" },
  };
}

async function postNote(body) {
  const text = body.trim();
  if (!text || !page) return;
  const { error } = await supabase.from("journal_comments").insert({
    page_id: page.page_id,
    author_id: session.user.id,
    author_email: meEmail,
    author_role: role,
    body: text,
  });
  if (error) {
    alert("Could not save the comment: " + error.message);
    return;
  }
  const proposal = botProposal(text);
  if (proposal && proposal.after_text && proposal.after_text !== proposal.before_text) {
    const ins = await supabase.from("journal_suggestions").insert({
      created_by: session.user.id,
      author_email: meEmail,
      page_id: page.page_id,
      page_label: page.title,
      field_label: proposal.field_label,
      before_text: proposal.before_text,
      after_text: proposal.after_text,
      note: text,
      region: proposal.region,
      status: "pending",
    });
    if (ins.error) console.warn(ins.error);
  }
  await refreshData();
}

async function review(id, action) {
  if (!isOwner()) return;
  const btn = document.querySelector(`[data-id="${id}"][data-action="${action}"]`);
  if (btn) btn.disabled = true;
  const { data: { session: s } } = await supabase.auth.getSession();
  const res = await fetch(`${FUNCTIONS_URL}/review-suggestion`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${s.access_token}`,
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ id, action }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    alert(json.error || "Could not " + action + " that edit. If this mentions a GitHub token, Teri still needs to add the secret.");
  }
  await refreshData();
  if (action === "approve" && res.ok) {
    // Give Pages a moment, then reload the preview.
    setTimeout(() => { $("preview").src = previewSrc(page) + "?t=" + Date.now(); }, 2500);
  }
}

async function inviteSister(email) {
  const { data: { session: s } } = await supabase.auth.getSession();
  const res = await fetch(`${FUNCTIONS_URL}/invite-collaborator`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${s.access_token}`,
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ email }),
  });
  const json = await res.json().catch(() => ({}));
  $("invite-msg").textContent = res.ok
    ? `Invited ${email}. She can sign in with a magic link on this page.`
    : (json.error || "Invite failed.");
}

async function onSignedIn(s) {
  session = s;
  meEmail = s.user.email || "";
  // Prefer server collaborator role over jwt, in case metadata is stale.
  const { data, error } = await supabase.from("journal_collaborators").select("email, role");
  if (error) {
    showLogin();
    $("login-status").textContent = "This email isn’t invited to the collaborator page.";
    $("login-status").classList.add("error");
    await supabase.auth.signOut();
    return;
  }
  const mine = (data || []).find((r) => (r.email || "").toLowerCase() === meEmail.toLowerCase());
  if (!mine) {
    showLogin();
    $("login-status").textContent = "This email isn’t invited to the collaborator page.";
    $("login-status").classList.add("error");
    await supabase.auth.signOut();
    return;
  }
  role = mine.role;
  $("who-name").textContent = isOwner() ? "Teri" : "Sister";
  $("who-role").textContent = isOwner() ? "Approves edits" : "Sees comments and history";
  $("avatar").textContent = isOwner() ? "TH" : initials(meEmail);
  $("invite-form").classList.toggle("hidden", !isOwner());
  showApp();
  await loadCatalog();
  setPage(catalog.default_page_id || "78");
  await refreshData();
}

async function init() {
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("login-status").classList.remove("error");
    $("login-status").textContent = "Sending the sign-in link…";
    $("login-btn").disabled = true;
    const email = $("email").value.trim();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: REDIRECT_TO, shouldCreateUser: true },
    });
    $("login-btn").disabled = false;
    if (error) {
      $("login-status").classList.add("error");
      $("login-status").textContent = error.message.includes("not invited") || error.status === 500
        ? "This email isn’t invited yet. Teri can send an invite from this page after she signs in."
        : error.message;
      return;
    }
    $("login-status").textContent = "Check your email for a sign-in link. It may take a minute.";
  });

  $("signout").addEventListener("click", async () => {
    await supabase.auth.signOut();
    session = null; role = null;
    showLogin();
  });
  $("page-select").addEventListener("change", (e) => setPage(e.target.value));
  $("prev-page").addEventListener("click", () => {
    const i = catalog.pages.findIndex((p) => p.page_id === page.page_id);
    if (i > 0) setPage(catalog.pages[i - 1].page_id);
  });
  $("next-page").addEventListener("click", () => {
    const i = catalog.pages.findIndex((p) => p.page_id === page.page_id);
    if (i >= 0 && i < catalog.pages.length - 1) setPage(catalog.pages[i + 1].page_id);
  });
  $("composer-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("composer-input");
    const text = input.value;
    input.value = "";
    await postNote(text);
  });
  $("invite-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("invite-email").value.trim();
    if (!email) return;
    await inviteSister(email);
  });
  $("tab-thread").addEventListener("click", () => {
    $("tab-thread").classList.add("on");
    $("tab-history").classList.remove("on");
    $("history-panel").hidden = true;
    $("thread").style.display = "";
  });
  $("tab-history").addEventListener("click", () => {
    $("tab-history").classList.add("on");
    $("tab-thread").classList.remove("on");
    $("history-panel").hidden = false;
    // Show history for this page, keep thread visible below on desktop; on this tab, still show history list clearly.
    renderHistory();
  });

  const { data: { session: s } } = await supabase.auth.getSession();
  if (s) await onSignedIn(s);
  else showLogin();

  supabase.auth.onAuthStateChange((_event, s) => {
    if (s && !session) onSignedIn(s);
  });
}

init();

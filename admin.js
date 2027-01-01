/* Luzzu Admin Dashboard — Users, Audit Logs Report, Archived Accounts & Security Posture
 * All privileged queries and mutations are enforced server-side via Postgres SECURITY DEFINER RPCs
 * gated by public.is_admin(). Non-admin callers are rejected at the database layer (42501).
 */
(() => {
  const EVENT_LABELS = {
    auth_signup: "Sign up",
    auth_signin_email: "Sign in (Email)",
    auth_signin_google: "Sign in (Google)",
    auth_signin_failed: "Failed sign-in",
    auth_signout: "Sign out",
    auth_password_reset_request: "Password reset requested",
    auth_password_updated: "Password updated",
    auth_mfa_enrolled: "2FA (MFA) enabled",
    auth_mfa_verified: "2FA challenge passed",
    auth_mfa_unenrolled: "2FA (MFA) disabled",
    auth_suspended_blocked: "Suspended login blocked",
    profile_created: "Profile created",
    profile_avatar_updated: "Avatar updated",
    score_saved: "Score saved",
    account_self_archived: "User deleted & archived account",
    admin_role_changed: "Admin changed user role",
    admin_user_suspended: "Admin suspended user",
    admin_user_reactivated: "Admin reactivated user",
    admin_user_archived: "Admin archived user",
  };

  const aState = {
    tab: "users",
    loading: false,
    busyAction: "",
    error: "",
    summary: null,
    users: [],
    archives: [],
    logs: [],
    userSearch: "",
    userRole: "all",
    userStatus: "all",
    archiveSearch: "",
    logEvent: "all",
    logSeverity: "all",
    logSearch: "",
    expandedUserId: "",
    expandedUserScores: null,
    expandedArchiveId: "",
    expandedArchiveScores: null,
    confirmModal: null, // { type: 'role'|'status'|'archive', user, nextValue }
    loadedOnce: false,
  };

  function fmtDateTime(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return String(iso);
    }
  }

  function fmtDetails(details) {
    if (!details || typeof details !== "object") return "";
    const entries = Object.entries(details).filter(([, v]) => v !== "" && v != null);
    if (!entries.length) return "";
    return entries.map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ");
  }

  function downloadFile(filename, mime, content) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toCsv(headers, rows) {
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    return [headers.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))].join("\n");
  }

  async function refreshAll() {
    if (!state.account || state.account.role !== "admin") return;
    aState.loading = true;
    aState.error = "";
    render();
    try {
      const client = await cloud();
      if (!client) throw new Error("Supabase is not configured.");
      const [sumRes, usrRes, arcRes, logRes] = await Promise.all([
        client.rpc("admin_dashboard_summary"),
        client.rpc("admin_list_users", {
          p_search: aState.userSearch,
          p_role: aState.userRole,
          p_status: aState.userStatus,
        }),
        client.rpc("admin_list_archives", { p_search: aState.archiveSearch }),
        client.rpc("admin_list_logs", {
          p_event: aState.logEvent,
          p_severity: aState.logSeverity,
          p_search: aState.logSearch,
          p_limit: 250,
        }),
      ]);
      const firstErr = sumRes.error || usrRes.error || arcRes.error || logRes.error;
      if (firstErr) throw firstErr;
      aState.summary = sumRes.data || {};
      aState.users = Array.isArray(usrRes.data) ? usrRes.data : [];
      aState.archives = Array.isArray(arcRes.data) ? arcRes.data : [];
      aState.logs = Array.isArray(logRes.data) ? logRes.data : [];
      aState.loadedOnce = true;
    } catch (err) {
      const msg = String(err?.message || "");
      aState.error = /could not find the function|does not exist/i.test(msg)
        ? "Admin SQL functions are not installed yet. Run the updated supabase/schema.sql in your Supabase SQL Editor first."
        : (msg || "Could not load admin dashboard data.");
    }
    aState.loading = false;
    render();
  }

  async function loadUserScores(userId) {
    if (aState.expandedUserId === userId) {
      aState.expandedUserId = "";
      aState.expandedUserScores = null;
      render();
      return;
    }
    aState.expandedUserId = userId;
    aState.expandedUserScores = null;
    render();
    try {
      const client = await cloud();
      const { data, error } = await client.rpc("admin_user_scores", { p_user_id: userId });
      aState.expandedUserScores = error ? [] : (data || []);
    } catch {
      aState.expandedUserScores = [];
    }
    render();
  }

  async function loadArchiveScores(archiveId, learnerId) {
    if (aState.expandedArchiveId === archiveId) {
      aState.expandedArchiveId = "";
      aState.expandedArchiveScores = null;
      render();
      return;
    }
    aState.expandedArchiveId = archiveId;
    aState.expandedArchiveScores = null;
    render();
    try {
      const client = await cloud();
      const { data, error } = await client.rpc("admin_archived_scores", {
        p_archive_id: archiveId,
        p_learner_id: learnerId,
      });
      aState.expandedArchiveScores = error ? [] : (data || []);
    } catch {
      aState.expandedArchiveScores = [];
    }
    render();
  }

  async function executeAdminAction(form) {
    const modal = aState.confirmModal;
    if (!modal || aState.busyAction) return;
    const reason = form ? String(new FormData(form).get("reason") || "").trim() : "";
    aState.busyAction = modal.type;
    aState.error = "";
    render();
    try {
      const client = await cloud();
      if (!client) throw new Error("Supabase not connected.");
      let res;
      if (modal.type === "role") {
        res = await client.rpc("admin_set_role", {
          p_user_id: modal.user.id,
          p_role: modal.nextValue,
        });
      } else if (modal.type === "status") {
        res = await client.rpc("admin_set_status", {
          p_user_id: modal.user.id,
          p_status: modal.nextValue,
          p_reason: reason,
        });
      } else if (modal.type === "archive") {
        res = await client.rpc("admin_archive_user", {
          p_user_id: modal.user.id,
          p_reason: reason || "archived_by_admin",
        });
      }
      if (res?.error) throw res.error;
      aState.confirmModal = null;
      aState.busyAction = "";
      const labels = {
        role: `Role updated to ${modal.nextValue}`,
        status: modal.nextValue === "suspended" ? "User suspended" : "User reactivated",
        archive: "User archived and removed from active list",
      };
      showToast(labels[modal.type] || "Updated");
      await refreshAll();
      return;
    } catch (err) {
      aState.error = String(err?.message || "Action failed.");
    }
    aState.busyAction = "";
    render();
  }

  function exportUsersCsv() {
    const headers = ["First Name", "Last Name", "Email", "Role", "Status", "2FA Enabled", "Scores", "Avg %", "Created At", "Last Seen"];
    const rows = aState.users.map((u) => [
      u.first_name, u.last_name, u.email, u.role, u.status,
      u.has_mfa ? "Yes" : "No", u.score_count, u.avg_percent ?? "",
      u.created_at || "", u.last_seen_at || "",
    ]);
    downloadFile(`luzzu-users-${new Date().toISOString().slice(0, 10)}.csv`, "text/csv;charset=utf-8", toCsv(headers, rows));
    showToast("Users CSV exported");
  }

  function exportArchivesCsv() {
    const headers = ["Archive ID", "First Name", "Last Name", "Email", "Role", "Scores Archived", "Avg %", "Reason", "Archived By", "Archived At"];
    const rows = aState.archives.map((a) => [
      a.archive_id, a.first_name, a.last_name, a.email, a.role,
      a.scores_count, a.avg_percent ?? "", a.deleted_reason, a.archived_by, a.archived_at,
    ]);
    downloadFile(`luzzu-archive-${new Date().toISOString().slice(0, 10)}.csv`, "text/csv;charset=utf-8", toCsv(headers, rows));
    showToast("Archive CSV exported");
  }

  function exportLogs(format) {
    const date = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      downloadFile(`luzzu-audit-logs-${date}.json`, "application/json", JSON.stringify(aState.logs, null, 2));
      showToast("Audit logs JSON exported");
      return;
    }
    const headers = ["Timestamp", "Severity", "Event", "Actor Email", "Target Email", "Details"];
    const rows = aState.logs.map((l) => [
      l.created_at, l.severity, l.event_type, l.actor_email || "", l.target_email || "", fmtDetails(l.details),
    ]);
    downloadFile(`luzzu-audit-logs-${date}.csv`, "text/csv;charset=utf-8", toCsv(headers, rows));
    showToast("Audit logs CSV exported");
  }

  function confirmModalHtml() {
    const m = aState.confirmModal;
    if (!m) return "";
    const u = m.user;
    const fullName = `${u.first_name} ${u.last_name}`.trim();
    const busy = Boolean(aState.busyAction);
    let title = "Confirm action";
    let body = "";
    let cta = "Confirm";
    let needReason = false;
    let danger = false;

    if (m.type === "role") {
      title = m.nextValue === "admin" ? `Promote ${fullName} to Admin?` : `Demote ${fullName} to Learner?`;
      body = m.nextValue === "admin"
        ? "Admins can manage users, view security audit logs, and inspect archived accounts. Make sure this person enables 2FA."
        : "This user will lose access to the Admin Dashboard and return to a standard learner role.";
      cta = m.nextValue === "admin" ? "Promote to Admin" : "Demote to Learner";
    } else if (m.type === "status") {
      const susp = m.nextValue === "suspended";
      title = susp ? `Suspend ${fullName}?` : `Reactivate ${fullName}?`;
      body = susp
        ? "Suspended users are signed out and blocked from syncing cloud progress until reactivated."
        : "This user will be able to sign in and sync progress again.";
      cta = susp ? "Suspend user" : "Reactivate user";
      needReason = susp;
      danger = susp;
    } else if (m.type === "archive") {
      title = `Archive ${fullName}'s account?`;
      body = "Their profile and all lesson scores will be moved to the private Archive table and removed from the active user list. This action is recorded in the audit log.";
      cta = "Archive account";
      needReason = true;
      danger = true;
    }

    return `
      <div class="signup-modal-backdrop" data-action="admin-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="admin-confirm-title">
        <div class="signup-modal">
          <div class="signup-modal-head">
            <div>
              <p class="kicker">Admin action · Audited</p>
              <h2 id="admin-confirm-title" class="record-title">${esc(title)}</h2>
            </div>
            <button type="button" class="signup-modal-close" data-action="admin-modal-close" aria-label="Close" ${busy ? "disabled" : ""}>${icon("x", 18)}</button>
          </div>
          <p class="signup-modal-lede">${esc(body)}</p>
          <p class="meta" style="margin-bottom:0.85rem;">Account: <strong>${esc(u.email)}</strong></p>
          <form data-action="admin-confirm-submit">
            ${needReason ? `
              <div class="record-field">
                <label class="field-label" for="admin-action-reason">Reason (recorded in audit log)</label>
                <input id="admin-action-reason" name="reason" class="record-input" placeholder="${m.type === "archive" ? "e.g. User requested deletion / spam account" : "e.g. Suspicious activity"}" maxlength="200">
              </div>` : ""}
            ${aState.error ? `<p class="form-note">${esc(aState.error)}</p>` : ""}
            <div class="actions">
              <button type="submit" class="btn ${danger ? "set-danger-btn is-solid" : "btn-primary"}" ${busy ? "disabled" : ""}>
                ${busy ? `<span class="spinner is-sm is-light" aria-hidden="true"></span><span>Working…</span>` : esc(cta)}
              </button>
              <button type="button" class="btn" data-action="admin-modal-close" ${busy ? "disabled" : ""}>Cancel</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  function usersTabHtml() {
    const me = state.account?.id;
    const rows = aState.users.map((u) => {
      const isMe = u.id === me;
      const expanded = aState.expandedUserId === u.id;
      const scoresBlock = expanded
        ? `<div class="admin-expand">
            ${aState.expandedUserScores == null
              ? `<div class="inline-loader"><span class="spinner is-sm" aria-hidden="true"></span><span>Loading scores…</span></div>`
              : aState.expandedUserScores.length
                ? `<div class="admin-score-pills">${aState.expandedUserScores.map((s) => `
                    <span class="admin-score-pill">
                      <strong>L${esc(s.lesson_id)}</strong> ${esc(SECTION_LABEL[s.section] || s.section)} · <strong>${esc(s.percent)}%</strong>
                      <span class="meta">${esc(formatDate(s.completed_at))}</span>
                    </span>`).join("")}</div>`
                : `<p class="meta">No cloud scores recorded yet.</p>`}
          </div>`
        : "";

      return `
        <article class="admin-row-card${u.status === "suspended" ? " is-suspended" : ""}">
          <div class="admin-row-main">
            <div class="admin-row-identity">
              <div class="admin-row-badges">
                <strong class="admin-row-name">${esc(`${u.first_name} ${u.last_name}`.trim())}</strong>
                ${isMe ? `<span class="admin-pill is-me">You</span>` : ""}
                <span class="admin-pill ${u.role === "admin" ? "is-admin" : "is-learner"}">${esc(u.role)}</span>
                <span class="admin-pill ${u.status === "suspended" ? "is-warn" : "is-ok"}">${esc(u.status)}</span>
                ${u.has_mfa ? `<span class="admin-pill is-mfa">${icon("shield", 11)} 2FA</span>` : ""}
              </div>
              <p class="meta admin-row-sub">${esc(u.email)} · Joined ${esc(formatDate(u.created_at))}${u.last_seen_at ? ` · Last active ${esc(fmtDateTime(u.last_seen_at))}` : ""}</p>
            </div>
            <div class="admin-row-metrics">
              <span><strong>${esc(u.score_count)}</strong> attempts</span>
              <span><strong>${u.avg_percent != null ? `${u.avg_percent}%` : "—"}</strong> avg</span>
            </div>
          </div>
          <div class="admin-row-actions">
            <button type="button" class="btn admin-btn-sm" data-action="admin-user-scores" data-uid="${esc(u.id)}">${expanded ? "Hide scores" : "View scores"}</button>
            ${!isMe ? `
              <button type="button" class="btn admin-btn-sm" data-action="admin-ask-role" data-uid="${esc(u.id)}" data-next="${u.role === "admin" ? "learner" : "admin"}">
                ${u.role === "admin" ? "Make Learner" : "Make Admin"}
              </button>
              <button type="button" class="btn admin-btn-sm" data-action="admin-ask-status" data-uid="${esc(u.id)}" data-next="${u.status === "suspended" ? "active" : "suspended"}">
                ${u.status === "suspended" ? "Reactivate" : "Suspend"}
              </button>
              <button type="button" class="btn admin-btn-sm set-danger-btn" data-action="admin-ask-archive" data-uid="${esc(u.id)}">Archive</button>
            ` : ""}
          </div>
          ${scoresBlock}
        </article>`;
    }).join("");

    return `
      <div class="admin-toolbar">
        <div class="admin-filters">
          <input id="admin-user-search" class="record-input admin-search" type="search" value="${esc(aState.userSearch)}" placeholder="Search name or email…" aria-label="Search users">
          <select id="admin-user-role" class="record-input admin-select" aria-label="Filter by role">
            <option value="all"${aState.userRole === "all" ? " selected" : ""}>All roles</option>
            <option value="admin"${aState.userRole === "admin" ? " selected" : ""}>Admins</option>
            <option value="learner"${aState.userRole === "learner" ? " selected" : ""}>Learners</option>
          </select>
          <select id="admin-user-status" class="record-input admin-select" aria-label="Filter by status">
            <option value="all"${aState.userStatus === "all" ? " selected" : ""}>All statuses</option>
            <option value="active"${aState.userStatus === "active" ? " selected" : ""}>Active</option>
            <option value="suspended"${aState.userStatus === "suspended" ? " selected" : ""}>Suspended</option>
          </select>
        </div>
        <div class="admin-toolbar-right">
          <button type="button" class="btn admin-btn-sm" data-action="admin-apply-filters">Apply</button>
          <button type="button" class="btn admin-btn-sm" data-action="admin-export-users">${icon("download", 14)}<span>CSV</span></button>
        </div>
      </div>
      <div class="admin-list">
        ${rows || `<div class="dash-card"><p class="meta">No users match this filter.</p></div>`}
      </div>`;
  }

  function logsTabHtml() {
    const eventOptions = Object.entries(EVENT_LABELS)
      .map(([k, label]) => `<option value="${esc(k)}"${aState.logEvent === k ? " selected" : ""}>${esc(label)}</option>`)
      .join("");

    const rows = aState.logs.map((l) => {
      const sev = l.severity || "info";
      const label = EVENT_LABELS[l.event_type] || l.event_type;
      const details = fmtDetails(l.details);
      const people = l.target_email && l.target_email !== l.actor_email
        ? `${l.actor_email || "System"} → ${l.target_email}`
        : (l.actor_email || l.target_email || "Anonymous");
      return `
        <article class="admin-log-row is-${esc(sev)}">
          <div class="admin-log-top">
            <span class="admin-sev is-${esc(sev)}">${esc(sev.toUpperCase())}</span>
            <strong class="admin-log-event">${esc(label)}</strong>
            <span class="meta admin-log-time">${esc(fmtDateTime(l.created_at))}</span>
          </div>
          <p class="admin-log-actor">${esc(people)}</p>
          ${details ? `<p class="meta admin-log-details">${esc(details)}</p>` : ""}
        </article>`;
    }).join("");

    return `
      <div class="admin-toolbar">
        <div class="admin-filters">
          <input id="admin-log-search" class="record-input admin-search" type="search" value="${esc(aState.logSearch)}" placeholder="Search email, event or details…" aria-label="Search logs">
          <select id="admin-log-event" class="record-input admin-select" aria-label="Filter by event">
            <option value="all"${aState.logEvent === "all" ? " selected" : ""}>All events</option>
            ${eventOptions}
          </select>
          <select id="admin-log-severity" class="record-input admin-select" aria-label="Filter by severity">
            <option value="all"${aState.logSeverity === "all" ? " selected" : ""}>All severities</option>
            <option value="critical"${aState.logSeverity === "critical" ? " selected" : ""}>Critical</option>
            <option value="warn"${aState.logSeverity === "warn" ? " selected" : ""}>Warning</option>
            <option value="info"${aState.logSeverity === "info" ? " selected" : ""}>Info</option>
          </select>
        </div>
        <div class="admin-toolbar-right">
          <button type="button" class="btn admin-btn-sm" data-action="admin-apply-filters">Apply</button>
          <button type="button" class="btn admin-btn-sm" data-action="admin-export-logs-csv">${icon("download", 14)}<span>CSV</span></button>
          <button type="button" class="btn admin-btn-sm" data-action="admin-export-logs-json">${icon("download", 14)}<span>JSON</span></button>
        </div>
      </div>
      <div class="admin-log-list">
        ${rows || `<div class="dash-card"><p class="meta">No audit logs match this filter yet.</p></div>`}
      </div>`;
  }

  function archivesTabHtml() {
    const rows = aState.archives.map((a) => {
      const expanded = aState.expandedArchiveId === a.archive_id;
      const scoresBlock = expanded
        ? `<div class="admin-expand">
            ${aState.expandedArchiveScores == null
              ? `<div class="inline-loader"><span class="spinner is-sm" aria-hidden="true"></span><span>Loading archived scores…</span></div>`
              : aState.expandedArchiveScores.length
                ? `<div class="admin-score-pills">${aState.expandedArchiveScores.map((s) => `
                    <span class="admin-score-pill">
                      <strong>L${esc(s.lesson_id)}</strong> ${esc(SECTION_LABEL[s.section] || s.section)} · <strong>${esc(s.percent)}%</strong>
                      <span class="meta">${esc(formatDate(s.completed_at))}</span>
                    </span>`).join("")}</div>`
                : `<p class="meta">No scores were archived for this user.</p>`}
          </div>`
        : "";
      return `
        <article class="admin-row-card">
          <div class="admin-row-main">
            <div class="admin-row-identity">
              <div class="admin-row-badges">
                <strong class="admin-row-name">${esc(`${a.first_name} ${a.last_name}`.trim())}</strong>
                <span class="admin-pill is-warn">Archived</span>
                <span class="admin-pill is-learner">${esc(a.archived_by === "self" ? "Self-deleted" : `By ${a.archived_by}`)}</span>
              </div>
              <p class="meta admin-row-sub">${esc(a.email)} · Archived ${esc(fmtDateTime(a.archived_at))} · Reason: <strong>${esc(a.deleted_reason)}</strong></p>
            </div>
            <div class="admin-row-metrics">
              <span><strong>${esc(a.scores_count)}</strong> archived scores</span>
              <span><strong>${a.avg_percent != null ? `${a.avg_percent}%` : "—"}</strong> avg</span>
            </div>
          </div>
          <div class="admin-row-actions">
            <button type="button" class="btn admin-btn-sm" data-action="admin-archive-scores" data-aid="${esc(a.archive_id)}" data-uid="${esc(a.id)}">
              ${expanded ? "Hide archived scores" : "Inspect archived scores"}
            </button>
          </div>
          ${scoresBlock}
        </article>`;
    }).join("");

    return `
      <div class="admin-toolbar">
        <div class="admin-filters">
          <input id="admin-archive-search" class="record-input admin-search" type="search" value="${esc(aState.archiveSearch)}" placeholder="Search archived user, email or reason…" aria-label="Search archived accounts">
        </div>
        <div class="admin-toolbar-right">
          <button type="button" class="btn admin-btn-sm" data-action="admin-apply-filters">Search</button>
          <button type="button" class="btn admin-btn-sm" data-action="admin-export-archives">${icon("download", 14)}<span>Export CSV</span></button>
        </div>
      </div>
      <div class="admin-list">
        ${rows || `<div class="dash-card"><p class="meta">No deleted or archived accounts yet. When a user deletes their account from Settings or Progress, their snapshot will appear here safely.</p></div>`}
      </div>`;
  }

  function securityTabHtml() {
    const refMatch = String(state.config?.supabaseUrl || "").match(/https:\/\/([a-z0-9-]+)\.supabase\.co/i);
    const projRef = refMatch ? refMatch[1] : "";
    const dash = (path) => projRef ? `https://supabase.com/dashboard/project/${projRef}/${path}` : "https://supabase.com/dashboard";
    const hasTurnstile = Boolean(String(state.config?.turnstileSiteKey || "").trim());
    const hasMfa = Boolean(state.mfaEnrolled);

    const checks = [
      { ok: true, title: "Row Level Security (RLS) & Server-Side Admin Gate", desc: "Learners, scores, audit_logs, and private archive schema are strictly protected in Postgres; self-promotion to admin is blocked at RLS level." },
      { ok: hasMfa, title: "Your Admin Account 2FA (TOTP MFA)", desc: hasMfa ? "Your admin account is protected with an authenticator app." : "Strongly recommended: enable 2FA in Profile & Settings right away.", href: "#/settings", cta: hasMfa ? "Manage 2FA" : "Enable 2FA" },
      { ok: hasTurnstile, title: "Bot Protection (Cloudflare Turnstile CAPTCHA)", desc: hasTurnstile ? "Turnstile Site Key configured in data/config.json — active on Sign in, Sign up & Password reset." : "Ready in app code! Enable Turnstile in Supabase Attack Protection and add your Site Key to data/config.json.", ext: dash("auth/protection"), cta: "Configure in Supabase" },
      { ok: true, title: "Account Deletion Archive & Immutable Audit Trail", desc: "Self-deleted and admin-archived accounts snapshot to archive.learners & archive.scores while preserving audit_logs." },
      { ok: false, title: "Supabase Dashboard Controls (5-Min Checklist)", desc: "Enable Org MFA, Email Confirmations, Leaked Password Protection, tightened Auth Rate Limits, Security Notification Emails, and run Security Advisor.", ext: dash("advisors/security"), cta: "Open Security Advisor" },
    ];

    return `
      <div class="admin-sec-grid">
        ${checks.map((c) => `
          <article class="dash-card admin-sec-card">
            <div class="admin-sec-head">
              <span class="admin-pill ${c.ok ? "is-ok" : "is-warn"}">${c.ok ? "Active" : "Action recommended"}</span>
              <h3>${esc(c.title)}</h3>
            </div>
            <p class="meta">${esc(c.desc)}</p>
            ${c.href ? `<div class="actions"><a class="btn admin-btn-sm btn-primary" href="${c.href}">${esc(c.cta)}</a></div>` : ""}
            ${c.ext ? `<div class="actions"><a class="btn admin-btn-sm" href="${esc(c.ext)}" target="_blank" rel="noopener">${esc(c.cta)} →</a></div>` : ""}
          </article>`).join("")}
      </div>
      <div class="dash-card admin-sec-links">
        <p class="kicker">Quick Supabase Dashboard Links</p>
        <div class="admin-link-pills">
          <a class="btn admin-btn-sm" href="${esc(dash("auth/providers"))}" target="_blank" rel="noopener">Auth Providers</a>
          <a class="btn admin-btn-sm" href="${esc(dash("auth/protection"))}" target="_blank" rel="noopener">Attack Protection (CAPTCHA &amp; Leaked Passwords)</a>
          <a class="btn admin-btn-sm" href="${esc(dash("auth/rate-limits"))}" target="_blank" rel="noopener">Auth Rate Limits</a>
          <a class="btn admin-btn-sm" href="${esc(dash("auth/mfa"))}" target="_blank" rel="noopener">MFA &amp; Passkeys</a>
          <a class="btn admin-btn-sm" href="${esc(dash("advisors/security"))}" target="_blank" rel="noopener">Security Advisor</a>
        </div>
      </div>`;
  }

  function renderView() {
    if (!cloudConfig()) {
      return shell(`
        <p class="kicker">Admin</p>
        <h1 class="page-title">Cloud not configured</h1>
        <p class="lede">Connect Supabase in data/config.json to use the Admin Dashboard.</p>`);
    }
    if (!state.account) {
      return shell(`
        <div class="dash-card admin-gate">
          <p class="kicker">Admin Dashboard</p>
          <h1 class="page-title">Sign in required</h1>
          <p class="lede">Sign in with an administrator account to manage users, view audit logs, and inspect archived records.</p>
          <div class="actions">
            <button type="button" class="btn btn-primary" data-action="open-signin">${icon("logIn", 15)}<span>Sign in</span></button>
            <a class="btn" href="#/">Back to Dashboard</a>
          </div>
        </div>`);
    }
    if (state.account.role !== "admin") {
      return shell(`
        <div class="dash-card admin-gate">
          <p class="kicker">403 · Restricted</p>
          <h1 class="page-title">Administrator access only</h1>
          <p class="lede">Your account (<strong>${esc(state.account.email)}</strong>) has the standard learner role. Admin roles are enforced in Postgres and can only be granted by an existing admin or via Supabase SQL.</p>
          <div class="actions">
            <a class="btn btn-primary" href="#/">Back to Dashboard</a>
          </div>
        </div>`);
    }

    const s = aState.summary || {};
    const mfaWarning = !state.mfaEnrolled
      ? `<div class="admin-mfa-alert" role="alert">
          <div>
            <strong>Protect your Admin account with 2-Step Verification (MFA)</strong>
            <p class="meta">Supabase strongly recommends MFA for every privileged account to stop credential attacks.</p>
          </div>
          <a class="btn btn-primary admin-btn-sm" href="#/settings">Enable 2FA →</a>
        </div>`
      : "";

    const tabBtn = (id, label, count) => `
      <button type="button" class="admin-tab${aState.tab === id ? " is-active" : ""}" data-action="admin-tab" data-tab="${id}" role="tab" aria-selected="${aState.tab === id ? "true" : "false"}">
        <span>${esc(label)}</span>${count != null ? `<span class="admin-tab-count">${esc(count)}</span>` : ""}
      </button>`;

    let body = "";
    if (aState.loading && !aState.loadedOnce) {
      body = `<div class="app-loader-box"><span class="spinner is-lg" aria-hidden="true"></span><div><p class="kicker">Loading</p><p class="lede" style="margin:0;">Fetching users, logs &amp; archives…</p></div></div>`;
    } else if (aState.tab === "logs") {
      body = logsTabHtml();
    } else if (aState.tab === "archives") {
      body = archivesTabHtml();
    } else if (aState.tab === "security") {
      body = securityTabHtml();
    } else {
      body = usersTabHtml();
    }

    return shell(`
      <div class="page-head">
        <div>
          <p class="kicker">Amministrazzjoni · Admin</p>
          <h1 class="page-title">Admin Dashboard</h1>
        </div>
        <button type="button" class="btn" data-action="admin-refresh" ${aState.loading ? "disabled" : ""}>
          ${aState.loading ? `<span class="spinner is-sm" aria-hidden="true"></span><span>Refreshing…</span>` : `${icon("rotate", 15)}<span>Refresh</span>`}
        </button>
      </div>
      ${mfaWarning}
      ${aState.error ? `<p class="form-note" role="alert" style="margin-bottom:1rem;">${esc(aState.error)}</p>` : ""}

      <section class="admin-kpi-grid" aria-label="Platform metrics">
        <article class="dash-card admin-kpi">
          <span class="kicker">Active Users</span>
          <strong class="admin-kpi-num">${esc(s.active_users ?? "—")}</strong>
          <span class="meta">${esc(s.admin_users ?? 0)} admin · ${esc(s.suspended_users ?? 0)} suspended</span>
        </article>
        <article class="dash-card admin-kpi">
          <span class="kicker">Archived Accounts</span>
          <strong class="admin-kpi-num">${esc(s.archived_users ?? "—")}</strong>
          <span class="meta">Deleted &amp; preserved</span>
        </article>
        <article class="dash-card admin-kpi">
          <span class="kicker">Scores Logged</span>
          <strong class="admin-kpi-num">${esc(s.total_scores ?? "—")}</strong>
          <span class="meta">Avg score ${esc(s.avg_score ?? 0)}%</span>
        </article>
        <article class="dash-card admin-kpi${(s.failed_24h || 0) >= 5 ? " is-alert" : ""}">
          <span class="kicker">Failed Sign-Ins</span>
          <strong class="admin-kpi-num">${esc(s.failed_24h ?? "—")}</strong>
          <span class="meta">Last 24h · ${esc(s.failed_7d ?? 0)} in 7d</span>
        </article>
        <article class="dash-card admin-kpi">
          <span class="kicker">2FA Protected</span>
          <strong class="admin-kpi-num">${esc(s.mfa_users ?? "—")}</strong>
          <span class="meta">Verified MFA accounts</span>
        </article>
        <article class="dash-card admin-kpi">
          <span class="kicker">Audit Logs</span>
          <strong class="admin-kpi-num">${esc(s.total_logs ?? "—")}</strong>
          <span class="meta">Immutable security events</span>
        </article>
      </section>

      <div class="admin-tabs" role="tablist" aria-label="Admin sections">
        ${tabBtn("users", "Users", s.active_users != null ? (s.active_users + (s.suspended_users || 0)) : null)}
        ${tabBtn("logs", "Logs & Report", s.total_logs)}
        ${tabBtn("archives", "Archived Accounts", s.archived_users)}
        ${tabBtn("security", "Security Checklist", null)}
      </div>

      <div class="admin-panel">${body}</div>
      ${confirmModalHtml()}
    `);
  }

  function syncFiltersFromDom() {
    const us = document.getElementById("admin-user-search");
    const ur = document.getElementById("admin-user-role");
    const ust = document.getElementById("admin-user-status");
    const as = document.getElementById("admin-archive-search");
    const ls = document.getElementById("admin-log-search");
    const le = document.getElementById("admin-log-event");
    const lsv = document.getElementById("admin-log-severity");
    if (us) aState.userSearch = us.value.trim();
    if (ur) aState.userRole = ur.value;
    if (ust) aState.userStatus = ust.value;
    if (as) aState.archiveSearch = as.value.trim();
    if (ls) aState.logSearch = ls.value.trim();
    if (le) aState.logEvent = le.value;
    if (lsv) aState.logSeverity = lsv.value;
  }

  function handleAction(action, el, event) {
    if (action === "admin-tab") {
      aState.tab = el.dataset.tab || "users";
      render();
      return true;
    }
    if (action === "admin-refresh" || action === "admin-apply-filters") {
      syncFiltersFromDom();
      void refreshAll();
      return true;
    }
    if (action === "admin-user-scores") {
      const uid = el.dataset.uid;
      if (uid) void loadUserScores(uid);
      return true;
    }
    if (action === "admin-archive-scores") {
      const aid = el.dataset.aid;
      const uid = el.dataset.uid;
      if (aid) void loadArchiveScores(aid, uid);
      return true;
    }
    if (action === "admin-ask-role" || action === "admin-ask-status" || action === "admin-ask-archive") {
      const uid = el.dataset.uid;
      const user = aState.users.find((u) => u.id === uid);
      if (!user) return true;
      aState.error = "";
      aState.confirmModal = {
        type: action === "admin-ask-role" ? "role" : (action === "admin-ask-status" ? "status" : "archive"),
        user,
        nextValue: el.dataset.next || "",
      };
      render();
      return true;
    }
    if (action === "admin-modal-close") {
      if (!aState.busyAction) {
        aState.confirmModal = null;
        aState.error = "";
        render();
      }
      return true;
    }
    if (action === "admin-modal-backdrop") {
      if (event?.target === el && !aState.busyAction) {
        aState.confirmModal = null;
        aState.error = "";
        render();
      }
      return true;
    }
    if (action === "admin-export-users") {
      exportUsersCsv();
      return true;
    }
    if (action === "admin-export-archives") {
      exportArchivesCsv();
      return true;
    }
    if (action === "admin-export-logs-csv") {
      exportLogs("csv");
      return true;
    }
    if (action === "admin-export-logs-json") {
      exportLogs("json");
      return true;
    }
    return false;
  }

  function handleSubmit(form) {
    if (form.dataset.action === "admin-confirm-submit") {
      void executeAdminAction(form);
      return true;
    }
    return false;
  }

  window.LuzzuAdmin = {
    renderView,
    ensureLoaded() {
      if (!aState.loadedOnce && !aState.loading) void refreshAll();
    },
    refresh: refreshAll,
    reset() {
      aState.loadedOnce = false;
      aState.summary = null;
      aState.users = [];
      aState.archives = [];
      aState.logs = [];
      aState.confirmModal = null;
    },
    handleAction,
    handleSubmit,
  };
})();

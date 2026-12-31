/* Luzzu Island Arcade — Duolingo-style Malta Game Engine (scales 1..200 levels) */
(function () {
  const GAME_STORE_KEY = "mh.games.v1";

  const gState = {
    data: null,
    loaded: false,
    session: null, // active stage run
    drag: null,    // active pointer drag state
  };

  function loadGameStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(GAME_STORE_KEY) || "null");
      if (raw && typeof raw === "object") {
        return {
          completed: raw.completed && typeof raw.completed === "object" ? raw.completed : {},
          freePlay: Boolean(raw.freePlay),
        };
      }
    } catch {}
    return { completed: {}, freePlay: false };
  }

  function saveGameStore(store) {
    try { localStorage.setItem(GAME_STORE_KEY, JSON.stringify(store)); } catch {}
  }

  function stageKey(lv, st) {
    return `${lv}:${st}`;
  }

  function isStageUnlocked(lv, st, store) {
    if (store.freePlay) return true;
    if (lv === 1 && st === 1) return true;
    if (st > 1) return Boolean(store.completed[stageKey(lv, st - 1)]);
    return Boolean(store.completed[stageKey(lv - 1, 3)]);
  }

  function nextUnlockedStage(levels, store) {
    for (const lv of levels) {
      for (const st of lv.stages) {
        const k = stageKey(lv.level, st.stage);
        if (!store.completed[k] && isStageUnlocked(lv.level, st.stage, store)) {
          return { level: lv.level, stage: st.stage, title: lv.title, stageTitle: st.title };
        }
      }
    }
    const last = levels[levels.length - 1];
    return last ? { level: last.level, stage: 1, title: last.title, stageTitle: last.stages[0]?.title || "" } : { level: 1, stage: 1, title: "First Greetings", stageTitle: "Say Hello" };
  }

  function shuffleArr(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  async function ensureGamesLoaded() {
    if (gState.loaded && gState.data) return gState.data;
    try {
      const res = await fetch("data/games.json?v=3", { cache: "no-store" });
      if (res.ok) {
        gState.data = await res.json();
        gState.loaded = true;
      }
    } catch {}
    return gState.data;
  }

  function initRoundState(round) {
    if (round.type === "word-bank-en" || round.type === "word-bank-mt") {
      const bank = shuffleArr([...round.answer, ...(round.distractors || [])]).map((word, idx) => ({ id: idx, word }));
      return { bank, pickedIds: [], checked: false, right: false };
    }
    if (round.type === "drag-match") {
      const left = round.pairs.map((p, i) => ({ id: i, mt: p.mt, en: p.en }));
      const right = shuffleArr(left.map((x) => ({ id: x.id, en: x.en })));
      return { left, right, matched: {}, selectedDragId: null, wrongPair: null };
    }
    if (round.type === "diagram-label") {
      const pills = shuffleArr(round.slots.map((s) => ({ id: s.id, mt: s.mt, en: s.en })));
      return { pills, placed: {}, selectedPillId: null, wrongSlotId: null };
    }
    if (round.type === "visual-match") {
      const cards = round.items.map((it, i) => ({ id: i, mt: it.mt, en: it.en, img: it.img }));
      const pills = shuffleArr(cards.map((c) => ({ id: c.id, mt: c.mt })));
      return { cards, pills, placed: {}, selectedPillId: null, wrongCardId: null };
    }
    if (round.type === "sort-bins") {
      const items = shuffleArr(round.items.map((it, i) => ({ ...it, id: i })));
      return { items, idx: 0, feedback: null, done: false };
    }
    return {};
  }

  function startStage(levelNum, stageNum) {
    const levels = gState.data?.levels || [];
    const lv = levels.find((l) => l.level === Number(levelNum));
    const st = lv?.stages?.find((s) => s.stage === Number(stageNum));
    if (!lv || !st) {
      gState.session = null;
      return false;
    }
    const rounds = st.rounds || [];
    gState.session = {
      level: lv.level,
      lesson: lv.lesson,
      levelTitle: lv.title,
      stage: st.stage,
      stageTitle: st.title,
      mascot: lv.mascot || "ganni",
      rounds,
      roundIdx: 0,
      roundState: rounds[0] ? initRoundState(rounds[0]) : {},
      hearts: 5,
      maxHearts: 5,
      xp: 0,
      mistakes: 0,
      status: "playing", // playing | won | lost
      starsEarned: 0,
    };
    return true;
  }

  function starsHtml(count, total = 3) {
    let out = "";
    for (let i = 0; i < total; i++) {
      out += `<span class="game-star${i < count ? " is-lit" : ""}" aria-hidden="true">★</span>`;
    }
    return `<span class="game-stars" aria-label="${count} of ${total} stars">${out}</span>`;
  }

  function heartsHtml(hearts, max = 5) {
    let out = "";
    for (let i = 0; i < max; i++) {
      out += `<span class="game-heart${i < hearts ? " is-full" : ""}" aria-hidden="true">${icon("heart", 16)}</span>`;
    }
    return `<div class="game-hearts" aria-label="${hearts} hearts left">${out}</div>`;
  }

  function loseHeart() {
    const s = gState.session;
    if (!s || s.status !== "playing") return;
    s.hearts = Math.max(0, s.hearts - 1);
    s.mistakes += 1;
    if (s.hearts === 0) {
      s.status = "lost";
    }
  }

  function advanceRound() {
    const s = gState.session;
    if (!s) return;
    if (s.roundIdx + 1 < s.rounds.length) {
      s.roundIdx += 1;
      s.roundState = initRoundState(s.rounds[s.roundIdx]);
      state.resetMainScroll = true;
      render();
      return;
    }
    // Stage won!
    s.status = "won";
    const stars = s.hearts >= 5 ? 3 : s.hearts >= 3 ? 2 : 1;
    s.starsEarned = stars;
    const bonus = 15 + stars * 3;
    s.xp += bonus;
    const store = loadGameStore();
    const k = stageKey(s.level, s.stage);
    store.completed[k] = Math.max(store.completed[k] || 0, stars);
    saveGameStore(store);
    if (typeof awardXp === "function") awardXp(s.xp);
    state.resetMainScroll = true;
    render();
  }

  /* ================= MAP VIEW (#/play) ================= */
  function playMapHtml() {
    const levels = gState.data?.levels || [];
    const store = loadGameStore();
    const totalStages = levels.reduce((sum, l) => sum + l.stages.length, 0);
    const clearedStages = Object.keys(store.completed).length;
    const totalStars = Object.values(store.completed).reduce((a, b) => a + Number(b || 0), 0);
    const maxStars = totalStages * 3;
    const next = nextUnlockedStage(levels, store);

    // Group levels by lesson (2 levels per lesson)
    const chapters = [];
    const byLesson = new Map();
    for (const lv of levels) {
      if (!byLesson.has(lv.lesson)) {
        const meta = (state.index?.lessons || []).find((x) => Number(x.id) === Number(lv.lesson));
        const ch = { lesson: lv.lesson, title: meta?.title || `Lesson ${lv.lesson}`, levels: [] };
        byLesson.set(lv.lesson, ch);
        chapters.push(ch);
      }
      byLesson.get(lv.lesson).levels.push(lv);
    }

    const tones = ["is-crimson", "is-azure", "is-emerald", "is-ochre"];
    const chaptersHtml = chapters.map((ch, ci) => {
      const tone = tones[ci % tones.length];
      const levelNodes = ch.levels.map((lv, li) => {
        const align = (ci * 2 + li) % 2 === 1 ? " is-offset-right" : " is-offset-left";
        const lvStars = lv.stages.reduce((a, st) => a + (store.completed[stageKey(lv.level, st.stage)] || 0), 0);
        const lvCleared = lv.stages.every((st) => Boolean(store.completed[stageKey(lv.level, st.stage)]));
        const lvUnlocked = lv.stages.some((st) => isStageUnlocked(lv.level, st.stage, store));
        const isCurrentLv = lv.level === next.level;

        const stageBtns = lv.stages.map((st) => {
          const k = stageKey(lv.level, st.stage);
          const earned = store.completed[k] || 0;
          const unlocked = isStageUnlocked(lv.level, st.stage, store);
          const isNext = lv.level === next.level && st.stage === next.stage;
          const cls = `game-stage-btn${earned ? " is-done" : ""}${isNext ? " is-next" : ""}${!unlocked ? " is-locked" : ""}`;
          if (!unlocked) {
            return `<span class="${cls}" aria-disabled="true">
              <span class="game-stage-num">Stage ${st.stage}</span>
              <span class="game-stage-name">${esc(st.title)}</span>
              <span class="game-stage-lock">Locked</span>
            </span>`;
          }
          return `<a class="${cls}" href="#/play/${lv.level}/${st.stage}">
            <span class="game-stage-num">Stage ${st.stage}</span>
            <span class="game-stage-name">${esc(st.title)}</span>
            ${earned ? starsHtml(earned) : `<span class="game-stage-go">${isNext ? "Play ▶" : "Start"}</span>`}
          </a>`;
        }).join("");

        return `
          <article class="game-level-card${align}${lvCleared ? " is-done" : ""}${isCurrentLv ? " is-current" : ""}${!lvUnlocked ? " is-locked" : ""}">
            <div class="game-level-head">
              <img class="game-level-avatar" src="assets/mascots/${esc(lv.mascot || "ganni")}.jpg" alt="" loading="lazy">
              <div class="game-level-meta">
                <div class="game-level-badges">
                  <span class="game-lv-num">Level ${lv.level}</span>
                  ${lvCleared ? `<span class="game-lv-done">Completed</span>` : (isCurrentLv ? `<span class="game-lv-cur">Up Next</span>` : "")}
                </div>
                <h3 class="game-level-title">${esc(lv.title)}</h3>
                <p class="meta">${esc(lv.subtitle)}</p>
              </div>
              <div class="game-level-tally">${starsHtml(Math.round(lvStars / 3))}<span class="meta">${lvStars}/9 ★</span></div>
            </div>
            <div class="game-stage-grid">${stageBtns}</div>
          </article>`;
      }).join("");

      return `
        <section class="game-chapter ${tone}">
          <header class="game-chapter-banner">
            <div>
              <span class="game-chapter-kicker">Chapter ${ch.lesson} · Levels ${ch.levels[0].level}–${ch.levels[ch.levels.length - 1].level}</span>
              <h2 class="game-chapter-title">${esc(ch.title)}</h2>
            </div>
            <a class="game-chapter-learn" href="#/lesson/${ch.lesson}/guide">${icon("bookOpen", 14)}<span>Review Lesson</span></a>
          </header>
          <div class="game-path">${levelNodes}</div>
        </section>`;
    }).join("");

    return shell(`
      <div class="game-map-hero">
        <div class="game-map-hero-left">
          <p class="kicker">Il-Logħob · Island Arcade</p>
          <h1 class="page-title">Play &amp; Practice Maltese</h1>
          <p class="lede" style="margin-bottom:0.85rem;">2 levels per lesson · 3 mixed stages per level. Build sentences with characters, drag-and-cancel word pairs, label body diagrams, and match places in Malta.</p>
          <div class="game-map-stats">
            <span class="game-stat-pill"><strong>${clearedStages}/${totalStages}</strong> stages</span>
            <span class="game-stat-pill is-gold"><strong>★ ${totalStars}</strong> / ${maxStars}</span>
            <span class="game-stat-pill"><strong>${levels.length}</strong> levels (scales to 200)</span>
          </div>
          <div class="game-map-actions">
            <a class="btn btn-primary" href="#/play/${next.level}/${next.stage}">
              ${icon("zap", 16)}<span>Continue · Level ${next.level} Stage ${next.stage}</span>
            </a>
            <button type="button" class="game-freeplay-btn${store.freePlay ? " is-on" : ""}" data-action="game-freeplay" aria-pressed="${store.freePlay ? "true" : "false"}">
              ${store.freePlay ? "Free Play: ON (All Unlocked)" : "Unlock All (Free Play)"}
            </button>
          </div>
        </div>
        ${mascotHtml("zuzu", "is-lg")}
      </div>
      <div class="game-chapters">${chaptersHtml}
        <section class="game-chapter is-soon" aria-disabled="true">
          <header class="game-chapter-banner">
            <div>
              <span class="game-chapter-kicker">Chapter ${chapters.length + 1} · Levels ${levels.length + 1}–${levels.length + 2}</span>
              <h2 class="game-chapter-title">Next Lesson Coming Soon</h2>
            </div>
            <span class="game-chapter-soon-pill">Coming soon</span>
          </header>
        </section>
      </div>
    `);
  }

  /* ================= STAGE PLAY VIEW (#/play/:level/:stage) ================= */
  function renderWordBankRound(round, rs) {
    const isToEn = round.type === "word-bank-en";
    const promptCue = isToEn ? "Translate what they said into English" : "Build the Maltese translation";
    const ph = isToEn && state.showPhonetics ? `<span class="game-speech-ph">${esc(toPhonetic(round.say))}</span>` : "";

    const trayPills = rs.pickedIds.map((pid, pos) => {
      const tok = rs.bank.find((b) => b.id === pid);
      return `<button type="button" class="game-tile is-placed" data-action="game-wb-unpick" data-pos="${pos}" ${rs.checked ? "disabled" : ""}>${esc(tok?.word || "")}</button>`;
    }).join("");

    const bankPills = rs.bank.map((tok) => {
      const used = rs.pickedIds.includes(tok.id);
      return `<button type="button" class="game-tile${used ? " is-used" : ""}" data-action="game-wb-pick" data-tid="${tok.id}" ${used || rs.checked ? "disabled" : ""}>${esc(tok.word)}</button>`;
    }).join("");

    const feedback = rs.checked
      ? `<div class="game-feedback ${rs.right ? "is-right" : "is-wrong"}" role="status">
          <div>
            <strong>${rs.right ? "Prosit! Spot on!" : "Not quite!"}</strong>
            ${rs.right ? "" : `<p>Correct answer: <strong lang="${isToEn ? "en" : "mt"}">${esc(round.answer.join(" "))}</strong></p>`}
          </div>
          <button type="button" class="btn btn-primary" data-action="game-next-round">Continue ${icon("arrowRight", 15)}</button>
        </div>`
      : `<div class="game-round-dock">
          <button type="button" class="btn" data-action="game-wb-clear" ${rs.pickedIds.length ? "" : "disabled"}>Clear</button>
          <button type="button" class="btn btn-primary" data-action="game-wb-check" ${rs.pickedIds.length ? "" : "disabled"}>Check</button>
        </div>`;

    return `
      <div class="game-stage-card">
        <p class="kicker">${esc(promptCue)}</p>
        <div class="game-character-row">
          <img class="game-char-img" src="assets/mascots/${esc(round.char || "ganni")}.jpg" alt="">
          <div class="game-speech-bubble">
            <p class="game-speech-text" lang="${isToEn ? "mt" : "en"}">${esc(round.say)}</p>
            ${ph}
          </div>
        </div>
        <div class="game-tray${rs.pickedIds.length ? "" : " is-empty"}" aria-label="Your sentence">
          ${trayPills || `<span class="game-tray-placeholder">Tap the word pills below to build your answer…</span>`}
        </div>
        <div class="game-bank" role="group" aria-label="Word choices">${bankPills}</div>
        ${feedback}
      </div>`;
  }

  function renderDragMatchRound(round, rs) {
    const matchedCount = Object.keys(rs.matched).length;
    const allDone = matchedCount === rs.left.length;

    const leftCards = rs.left.map((item) => {
      const done = Boolean(rs.matched[item.id]);
      const wrong = rs.wrongPair && rs.wrongPair.left === item.id;
      return `
        <button type="button" class="game-match-target${done ? " is-matched" : ""}${wrong ? " is-wrong" : ""}${rs.selectedDragId !== null && !done ? " is-awaiting" : ""}"
                data-drop-kind="match" data-drop-id="${item.id}" data-action="game-match-target" data-tid="${item.id}" ${done ? "disabled" : ""}>
          <span class="game-match-mt" lang="mt">${esc(item.mt)}</span>
          ${done ? `<span class="game-match-check">${esc(item.en)} ${icon("check", 14)}</span>` : `<span class="game-match-slot">Drop English here</span>`}
        </button>`;
    }).join("");

    const rightPills = rs.right.map((item) => {
      const done = Boolean(rs.matched[item.id]);
      const sel = rs.selectedDragId === item.id;
      const wrong = rs.wrongPair && rs.wrongPair.right === item.id;
      return `
        <button type="button" class="game-drag-pill${done ? " is-matched" : ""}${sel ? " is-selected" : ""}${wrong ? " is-wrong" : ""}"
                data-drag-kind="match" data-drag-id="${item.id}" data-drag-label="${esc(item.en)}"
                data-action="game-match-pill" data-pid="${item.id}" ${done ? "disabled" : ""}>
          ${esc(item.en)}
        </button>`;
    }).join("");

    return `
      <div class="game-stage-card">
        <p class="kicker">Drag &amp; Cancel · ${matchedCount}/${rs.left.length} matched</p>
        <h2 class="game-round-title">${esc(round.title || "Drag each English word onto its Maltese match")}</h2>
        <p class="meta" style="margin-bottom:0.85rem;">Drag an English pill onto the matching Maltese card — or tap an English pill then tap its Maltese match.</p>
        <div class="game-match-board">
          <div class="game-match-col">
            <span class="game-col-label">Maltese</span>
            ${leftCards}
          </div>
          <div class="game-match-col">
            <span class="game-col-label">English (drag onto Maltese)</span>
            <div class="game-scatter-wrap">${rightPills}</div>
          </div>
        </div>
        ${allDone ? `
          <div class="game-feedback is-right" role="status">
            <strong>Prosit! Every pair matched and cleared!</strong>
            <button type="button" class="btn btn-primary" data-action="game-next-round">Continue ${icon("arrowRight", 15)}</button>
          </div>` : ""}
      </div>`;
  }

  function renderDiagramLabelRound(round, rs) {
    const placedCount = Object.keys(rs.placed).length;
    const allDone = placedCount === round.slots.length;

    const slotsHtml = round.slots.map((slot) => {
      const done = Boolean(rs.placed[slot.id]);
      const wrong = rs.wrongSlotId === slot.id;
      const sideCls = slot.side === "right" ? "is-right" : "is-left";
      return `
        <button type="button" class="game-diag-slot ${sideCls}${done ? " is-done" : ""}${wrong ? " is-wrong" : ""}${rs.selectedPillId && !done ? " is-awaiting" : ""}"
                style="top:${slot.top}%;"
                data-drop-kind="diagram" data-drop-id="${esc(slot.id)}"
                data-action="game-diag-slot" data-sid="${esc(slot.id)}" ${done ? "disabled" : ""}>
          ${done
            ? `<strong lang="mt">${esc(slot.mt)}</strong><span>${esc(slot.en)}</span>`
            : `<span class="game-diag-hint">${esc(slot.en)}</span>`}
        </button>`;
    }).join("");

    const pillsHtml = rs.pills.map((p) => {
      const done = Boolean(rs.placed[p.id]);
      const sel = rs.selectedPillId === p.id;
      return `
        <button type="button" class="game-drag-pill is-mt${done ? " is-matched" : ""}${sel ? " is-selected" : ""}"
                data-drag-kind="diagram" data-drag-id="${esc(p.id)}" data-drag-label="${esc(p.mt)}"
                data-action="game-diag-pill" data-pid="${esc(p.id)}" ${done ? "disabled" : ""}>
          <span lang="mt">${esc(p.mt)}</span>
        </button>`;
    }).join("");

    return `
      <div class="game-stage-card">
        <p class="kicker">Body Diagram · ${placedCount}/${round.slots.length} labeled</p>
        <h2 class="game-round-title">${esc(round.title)}</h2>
        <p class="meta" style="margin-bottom:0.8rem;">Drag each Maltese label into the right empty box on the body (or tap a pill, then tap its spot).</p>
        <div class="game-diagram-stage">
          <img class="game-diagram-img" src="${esc(round.image)}" alt="Body diagram">
          <div class="game-diagram-slots">${slotsHtml}</div>
        </div>
        <div class="game-pill-dock">${pillsHtml}</div>
        ${allDone ? `
          <div class="game-feedback is-right" role="status">
            <strong>Prosit! Every body part labeled accurately!</strong>
            <button type="button" class="btn btn-primary" data-action="game-next-round">Continue ${icon("arrowRight", 15)}</button>
          </div>` : ""}
      </div>`;
  }

  function renderVisualMatchRound(round, rs) {
    const placedCount = Object.keys(rs.placed).length;
    const allDone = placedCount === rs.cards.length;

    const cardsHtml = rs.cards.map((c) => {
      const done = Boolean(rs.placed[c.id]);
      const wrong = rs.wrongCardId === c.id;
      return `
        <button type="button" class="game-vis-card${done ? " is-done" : ""}${wrong ? " is-wrong" : ""}${rs.selectedPillId !== null && !done ? " is-awaiting" : ""}"
                data-drop-kind="visual" data-drop-id="${c.id}"
                data-action="game-vis-card" data-cid="${c.id}" ${done ? "disabled" : ""}>
          <img class="game-vis-img" src="${esc(c.img)}" alt="${esc(c.en)}" loading="lazy">
          <div class="game-vis-slot">
            ${done
              ? `<strong lang="mt">${esc(c.mt)}</strong><span class="meta">${esc(c.en)}</span>`
              : `<span class="game-vis-placeholder">${esc(c.en)} — Drop Maltese</span>`}
          </div>
        </button>`;
    }).join("");

    const pillsHtml = rs.pills.map((p) => {
      const done = Boolean(rs.placed[p.id]);
      const sel = rs.selectedPillId === p.id;
      return `
        <button type="button" class="game-drag-pill is-mt${done ? " is-matched" : ""}${sel ? " is-selected" : ""}"
                data-drag-kind="visual" data-drag-id="${p.id}" data-drag-label="${esc(p.mt)}"
                data-action="game-vis-pill" data-pid="${p.id}" ${done ? "disabled" : ""}>
          <span lang="mt">${esc(p.mt)}</span>
        </button>`;
    }).join("");

    return `
      <div class="game-stage-card">
        <p class="kicker">Visual Match · ${placedCount}/${rs.cards.length} matched</p>
        <h2 class="game-round-title">${esc(round.title)}</h2>
        <p class="meta" style="margin-bottom:0.8rem;">${esc(round.prompt || "Drag each Maltese label onto the right picture (or tap pill then picture).")}</p>
        <div class="game-vis-grid">${cardsHtml}</div>
        <div class="game-pill-dock">${pillsHtml}</div>
        ${allDone ? `
          <div class="game-feedback is-right" role="status">
            <strong>Prosit! All pictures matched!</strong>
            <button type="button" class="btn btn-primary" data-action="game-next-round">Continue ${icon("arrowRight", 15)}</button>
          </div>` : ""}
      </div>`;
  }

  function renderSortBinsRound(round, rs) {
    const cur = rs.items[rs.idx];
    const done = rs.done || !cur;
    const binsHtml = round.bins.map((label, bi) => `
      <button type="button" class="game-bin-card" data-drop-kind="sort" data-drop-id="${bi}"
              data-action="game-sort-bin" data-bin="${bi}" ${done || rs.feedback ? "disabled" : ""}>
        <span class="game-bin-label">${esc(label)}</span>
        <span class="game-bin-sub">Tap or drop here</span>
      </button>`).join("");

    const fb = rs.feedback
      ? `<div class="game-feedback ${rs.feedback.right ? "is-right" : "is-wrong"}" role="status">
          <div>
            <strong>${rs.feedback.right ? "Correct!" : "Not that bucket!"}</strong>
            <p>${esc(rs.feedback.explain)}</p>
          </div>
          <button type="button" class="btn btn-primary" data-action="game-sort-next">${rs.idx + 1 < rs.items.length ? "Next card" : "Continue"} ${icon("arrowRight", 15)}</button>
        </div>`
      : "";

    return `
      <div class="game-stage-card">
        <p class="kicker">Category Sorter · Card ${Math.min(rs.idx + 1, rs.items.length)} of ${rs.items.length}</p>
        <h2 class="game-round-title">${esc(round.title)}</h2>
        <p class="meta" style="margin-bottom:0.9rem;">${esc(round.prompt)}</p>
        ${!done ? `
          <div class="game-sort-stage">
            <div class="game-sort-token" data-drag-kind="sort" data-drag-id="cur" data-drag-label="${esc(cur.word)}" lang="mt">
              ${esc(cur.word)}
            </div>
          </div>` : ""}
        <div class="game-bin-grid">${binsHtml}</div>
        ${fb}
      </div>`;
  }

  function playStageHtml() {
    const s = gState.session;
    if (!s) return playMapHtml();

    const pct = s.status === "won"
      ? 100
      : Math.round((s.roundIdx / Math.max(1, s.rounds.length)) * 100);

    const hud = `
      <div class="game-hud">
        <a class="game-back-btn" href="#/play">← Map</a>
        <div class="game-hud-mid">
          <div class="game-hud-label">
            <span>Level ${s.level} · Stage ${s.stage}: ${esc(s.stageTitle)}</span>
            <span>+${s.xp} XP</span>
          </div>
          <div class="dash-bar game-hud-bar"><span style="width:${pct}%"></span></div>
        </div>
        ${heartsHtml(s.hearts, s.maxHearts)}
      </div>`;

    if (s.status === "won") {
      const levels = gState.data?.levels || [];
      let nextHref = "#/play";
      let nextLabel = "Back to Island Map";
      if (s.stage < 3) {
        nextHref = `#/play/${s.level}/${s.stage + 1}`;
        nextLabel = `Next · Stage ${s.stage + 1}`;
      } else if (levels.some((l) => l.level === s.level + 1)) {
        nextHref = `#/play/${s.level + 1}/1`;
        nextLabel = `Unlock Level ${s.level + 1}`;
      }
      return shell(`
        ${hud}
        <section class="game-end-card is-win">
          ${mascotHtml(s.mascot, "is-lg")}
          <p class="kicker">Stage Complete!</p>
          <h1 class="page-title">Prosit! Level ${s.level} · Stage ${s.stage} Cleared</h1>
          <div class="game-end-stars">${starsHtml(s.starsEarned)}</div>
          <div class="game-end-stats">
            <span class="game-stat-pill is-gold"><strong>+${s.xp} XP</strong> earned</span>
            <span class="game-stat-pill"><strong>${s.hearts}/${s.maxHearts}</strong> hearts left</span>
          </div>
          <div class="actions" style="justify-content:center;">
            <a class="btn btn-primary" href="${nextHref}">${esc(nextLabel)} ${icon("arrowRight", 15)}</a>
            <a class="btn" href="#/play">Back to Map</a>
          </div>
        </section>
      `);
    }

    if (s.status === "lost") {
      return shell(`
        ${hud}
        <section class="game-end-card is-lost">
          ${mascotHtml("merill", "is-lg")}
          <p class="kicker">Out of Hearts</p>
          <h1 class="page-title">Give Stage ${s.stage} another shot!</h1>
          <p class="lede" style="margin:0 auto 1.1rem;">Mistakes are how Maltese sticks — your hearts are fully refilled and ready.</p>
          <div class="actions" style="justify-content:center;">
            <button type="button" class="btn btn-primary" data-action="game-retry">Try Stage Again</button>
            <a class="btn" href="#/play">Back to Map</a>
          </div>
        </section>
      `);
    }

    const round = s.rounds[s.roundIdx];
    const rs = s.roundState;
    let body = "";
    if (round.type === "word-bank-en" || round.type === "word-bank-mt") body = renderWordBankRound(round, rs);
    else if (round.type === "drag-match") body = renderDragMatchRound(round, rs);
    else if (round.type === "diagram-label") body = renderDiagramLabelRound(round, rs);
    else if (round.type === "visual-match") body = renderVisualMatchRound(round, rs);
    else if (round.type === "sort-bins") body = renderSortBinsRound(round, rs);

    return shell(`${hud}${body}`);
  }

  /* ================= INTERACTION LOGIC ================= */
  function attemptMatch(leftId, rightId) {
    const s = gState.session;
    if (!s || s.status !== "playing") return;
    const rs = s.roundState;
    if (rs.matched[leftId] || rs.matched[rightId]) return;
    if (Number(leftId) === Number(rightId)) {
      rs.matched[leftId] = true;
      rs.selectedDragId = null;
      rs.wrongPair = null;
      s.xp += 2;
      render();
    } else {
      rs.wrongPair = { left: Number(leftId), right: Number(rightId) };
      rs.selectedDragId = null;
      loseHeart();
      render();
      setTimeout(() => {
        if (gState.session?.roundState?.wrongPair) {
          gState.session.roundState.wrongPair = null;
          render();
        }
      }, 520);
    }
  }

  function attemptDiagramDrop(slotId, pillId) {
    const s = gState.session;
    if (!s || s.status !== "playing") return;
    const rs = s.roundState;
    if (rs.placed[slotId] || rs.placed[pillId]) return;
    if (String(slotId) === String(pillId)) {
      rs.placed[slotId] = true;
      rs.selectedPillId = null;
      rs.wrongSlotId = null;
      s.xp += 2;
      render();
    } else {
      rs.wrongSlotId = String(slotId);
      rs.selectedPillId = null;
      loseHeart();
      render();
      setTimeout(() => {
        if (gState.session?.roundState?.wrongSlotId) {
          gState.session.roundState.wrongSlotId = null;
          render();
        }
      }, 520);
    }
  }

  function attemptVisualDrop(cardId, pillId) {
    const s = gState.session;
    if (!s || s.status !== "playing") return;
    const rs = s.roundState;
    if (rs.placed[cardId] || rs.placed[pillId]) return;
    if (Number(cardId) === Number(pillId)) {
      rs.placed[cardId] = true;
      rs.selectedPillId = null;
      rs.wrongCardId = null;
      s.xp += 2;
      render();
    } else {
      rs.wrongCardId = Number(cardId);
      rs.selectedPillId = null;
      loseHeart();
      render();
      setTimeout(() => {
        if (gState.session?.roundState?.wrongCardId != null) {
          gState.session.roundState.wrongCardId = null;
          render();
        }
      }, 520);
    }
  }

  function attemptSortBin(binIdx) {
    const s = gState.session;
    if (!s || s.status !== "playing") return;
    const rs = s.roundState;
    if (rs.feedback || rs.done) return;
    const cur = rs.items[rs.idx];
    if (!cur) return;
    const right = Number(binIdx) === Number(cur.bin);
    if (right) s.xp += 2;
    else loseHeart();
    rs.feedback = { right, explain: cur.explain || "" };
    render();
  }

  function handleAction(action, el) {
    if (action === "game-freeplay") {
      const store = loadGameStore();
      store.freePlay = !store.freePlay;
      saveGameStore(store);
      render();
      return true;
    }
    if (action === "game-retry" && gState.session) {
      startStage(gState.session.level, gState.session.stage);
      state.resetMainScroll = true;
      render();
      return true;
    }
    if (action === "game-next-round") {
      advanceRound();
      return true;
    }

    const s = gState.session;
    if (!s || s.status !== "playing") return false;
    const round = s.rounds[s.roundIdx];
    const rs = s.roundState;

    if (action === "game-wb-pick") {
      const tid = Number(el.dataset.tid);
      if (!rs.checked && !rs.pickedIds.includes(tid)) {
        rs.pickedIds.push(tid);
        render();
      }
      return true;
    }
    if (action === "game-wb-unpick") {
      const pos = Number(el.dataset.pos);
      if (!rs.checked && pos >= 0) {
        rs.pickedIds.splice(pos, 1);
        render();
      }
      return true;
    }
    if (action === "game-wb-clear") {
      if (!rs.checked) {
        rs.pickedIds = [];
        render();
      }
      return true;
    }
    if (action === "game-wb-check") {
      if (rs.checked || !rs.pickedIds.length) return true;
      const built = rs.pickedIds.map((id) => rs.bank.find((b) => b.id === id)?.word || "").join(" ");
      const target = round.answer.join(" ");
      const right = normalize(built) === normalize(target);
      rs.checked = true;
      rs.right = right;
      if (right) s.xp += 5;
      else loseHeart();
      render();
      return true;
    }
    if (action === "game-match-pill") {
      const pid = Number(el.dataset.pid);
      rs.selectedDragId = rs.selectedDragId === pid ? null : pid;
      render();
      return true;
    }
    if (action === "game-match-target") {
      const tid = Number(el.dataset.tid);
      if (rs.selectedDragId !== null) attemptMatch(tid, rs.selectedDragId);
      return true;
    }
    if (action === "game-diag-pill") {
      const pid = el.dataset.pid;
      rs.selectedPillId = rs.selectedPillId === pid ? null : pid;
      render();
      return true;
    }
    if (action === "game-diag-slot") {
      const sid = el.dataset.sid;
      if (rs.selectedPillId) attemptDiagramDrop(sid, rs.selectedPillId);
      return true;
    }
    if (action === "game-vis-pill") {
      const pid = Number(el.dataset.pid);
      rs.selectedPillId = rs.selectedPillId === pid ? null : pid;
      render();
      return true;
    }
    if (action === "game-vis-card") {
      const cid = Number(el.dataset.cid);
      if (rs.selectedPillId !== null) attemptVisualDrop(cid, rs.selectedPillId);
      return true;
    }
    if (action === "game-sort-bin") {
      attemptSortBin(Number(el.dataset.bin));
      return true;
    }
    if (action === "game-sort-next") {
      rs.feedback = null;
      if (rs.idx + 1 < rs.items.length) {
        rs.idx += 1;
        render();
      } else {
        rs.done = true;
        advanceRound();
      }
      return true;
    }
    return false;
  }

  /* ================= UNIFIED MOUSE + TOUCH POINTER DRAG & DROP ================= */
  let suppressNextClick = false;

  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const src = e.target.closest("[data-drag-kind]");
    if (!src || src.disabled || src.classList.contains("is-matched")) return;
    gState.drag = {
      kind: src.dataset.dragKind,
      id: src.dataset.dragId,
      label: src.dataset.dragLabel || src.textContent.trim(),
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      ghost: null,
      hoverEl: null,
      srcEl: src,
    };
  });

  document.addEventListener("pointermove", (e) => {
    const d = gState.drag;
    if (!d) return;
    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
    if (!d.active && dist < 8) return;
    if (!d.active) {
      d.active = true;
      suppressNextClick = true;
      d.srcEl.classList.add("is-dragging");
      const ghost = document.createElement("div");
      ghost.className = "game-drag-ghost";
      ghost.textContent = d.label;
      document.body.appendChild(ghost);
      d.ghost = ghost;
    }
    e.preventDefault();
    d.ghost.style.left = `${e.clientX}px`;
    d.ghost.style.top = `${e.clientY}px`;

    d.ghost.style.display = "none";
    const under = document.elementFromPoint(e.clientX, e.clientY);
    d.ghost.style.display = "";
    const drop = under?.closest(`[data-drop-kind="${d.kind}"]`);
    if (d.hoverEl && d.hoverEl !== drop) d.hoverEl.classList.remove("is-drop-hover");
    if (drop && !drop.disabled) {
      drop.classList.add("is-drop-hover");
      d.hoverEl = drop;
    } else {
      d.hoverEl = null;
    }
  }, { passive: false });

  function finishDrag() {
    const d = gState.drag;
    if (!d) return;
    gState.drag = null;
    if (d.srcEl) d.srcEl.classList.remove("is-dragging");
    if (d.ghost) d.ghost.remove();
    const target = d.hoverEl;
    if (target) target.classList.remove("is-drop-hover");
    if (d.active) {
      setTimeout(() => { suppressNextClick = false; }, 60);
      if (target && !target.disabled) {
        const dropId = target.dataset.dropId;
        if (d.kind === "match") attemptMatch(dropId, d.id);
        else if (d.kind === "diagram") attemptDiagramDrop(dropId, d.id);
        else if (d.kind === "visual") attemptVisualDrop(dropId, d.id);
        else if (d.kind === "sort") attemptSortBin(dropId);
      }
    }
  }

  document.addEventListener("pointerup", finishDrag);
  document.addEventListener("pointercancel", finishDrag);

  document.addEventListener("click", (e) => {
    if (suppressNextClick && e.target.closest("[data-drag-kind]")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      suppressNextClick = false;
    }
  }, true);

  window.LuzzuGames = {
    ensureLoaded: ensureGamesLoaded,
    startStage,
    renderView() {
      if (state.route?.level && state.route?.stage) return playStageHtml();
      return playMapHtml();
    },
    handleAction,
    scopeKey() {
      if (!state.route?.level || !state.route?.stage) return "play:map";
      const s = gState.session;
      return s
        ? `play:${s.level}:${s.stage}:${s.status}:${s.roundIdx}`
        : `play:${state.route.level}:${state.route.stage}`;
    },
    summary() {
      const store = loadGameStore();
      const levels = gState.data?.levels || [];
      const totalLevels = levels.length || 22;
      const totalStages = levels.reduce((s, l) => s + l.stages.length, 0) || 66;
      const cleared = Object.keys(store.completed).length;
      const next = nextUnlockedStage(levels, store);
      return { cleared, totalLevels, totalStages, next };
    },
  };
})();

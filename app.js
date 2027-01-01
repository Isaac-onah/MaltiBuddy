/* Maltese class practice. Text only. Scores stay in this browser unless a person saves a record. */

const STORAGE_KEY = "mh.progress.v2";

const SECTIONS = [
  { id: "guide", label: "Learn" },
  { id: "cards", label: "Cards" },
  { id: "mcq", label: "Choices" },
  { id: "blanks", label: "Blanks" },
  { id: "reading", label: "Reading" },
  { id: "translate", label: "Translation" },
  { id: "revision", label: "Revision" },
];

const SECTION_LABEL = {
  guide: "Learn",
  cards: "Cards",
  mcq: "Choices",
  blanks: "Blanks",
  reading: "Reading",
  translate: "Translation",
  revision: "Revision",
};

const NOTES = {
  guide: "",
  cards: "Turn the card, then mark it.",
  mcq: "Choose one, then check it.",
  blanks: "Capitals do not matter. ħ and ġ still do.",
  reading: "Read, then answer.",
  translate: "Type the other language. ħ and ġ still count.",
  revision: "From earlier lessons.",
};

const state = {
  loading: true,
  bootError: "",
  loadingLesson: false,
  lessonError: "",
  index: null,
  reference: null,
  glossary: {},
  readingEn: {},
  learnStep: 0,
  learnMode: "steps",
  warmupPicked: {},
  learnXpToast: false,
  signupOpen: false,
  signupDismissed: false,
  authMode: "signin",
  authBusy: "",
  authSigningOut: false,
  authMessage: null,
  authDraft: { firstName: "", lastName: "", email: "", gdpr: false },
  authProviders: null,
  isRecoverySession: false,
  mfaEnrolled: false,
  mfaFactorId: "",
  mfaBusy: "",
  mfaError: "",
  mfaEnrollData: null,
  mfaChallengeFactorId: "",
  turnstileToken: "",
  showPassword: false,
  pendingOAuthUser: null,
  avatarPickerOpen: false,
  avatarUploading: false,
  avatarError: "",
  toast: "",
  loadingText: "Loading lessons…",
  lastAnimScope: "",
  config: { leaderboardUrl: "", supabaseUrl: "", supabaseAnonKey: "" },
  account: null,
  remoteScores: null,
  deleteState: "idle",
  route: { view: "home" },
  routeKey: "",
  lesson: null,
  section: "cards",
  faceFirst: "mt",
  direction: "to-mt",
  deck: [],
  cardIndex: 0,
  flipped: false,
  quiz: null,
  showPhonetics: (() => { try { return localStorage.getItem("ilmalti.phonetics") === "1"; } catch { return false; } })(),
  preview: { index: 0, flipped: false, completed: false, dismissed: false },
};

const MALTESE_SOUNDS = {
  "għ": { sound: "Silent (lengthens vowel)", cue: "Silent", examples: ["għada (tomorrow)", "tiegħi (my)"] },
  "ħ": { sound: "Breathy 'h' (like 'hat')", cue: "Sharp", examples: ["ħobż (bread)", "ħafna (many)"] },
  "ċ": { sound: "'ch' as in 'church'", cue: "Sharp", examples: ["ċaw (bye)", "ċavetta (key)"] },
  "ġ": { sound: "'j' as in 'jam'", cue: "Soft", examples: ["ġobon (cheese)", "ġdid (new)"] },
  "ż": { sound: "'z' as in 'zoo'", cue: "Soft", examples: ["żewġ (two)", "żmien (time)"] },
  "q": { sound: "Glottal stop (like 'uh-oh')", cue: "Sharp", examples: ["qalb (heart)", "qamar (moon)"] },
  "x": { sound: "'sh' as in 'shoe'", cue: "Soft", examples: ["xemx (sun)", "xita (rain)"] },
};

function extractTrickyLetters(text) {
  const lower = String(text || "").toLowerCase();
  const found = [];
  const order = ["għ", "ħ", "ċ", "ġ", "ż", "q", "x"];
  for (const key of order) {
    if (lower.includes(key)) found.push(key);
  }
  return found;
}

function highlightMalteseChars(text) {
  const raw = String(text || "");
  return raw.replace(/(għ|ħ|ċ|ġ|ż|q|x)/gi, (match) => `<span class="mt-char">${esc(match)}</span>`);
}

const PREVIEW_CARDS = [
  { mt: "Bonġu", en: "Good morning", note: "Used until around noon." },
  { mt: "Kif int?", en: "How are you?", note: "Friendly, everyday greeting." },
  { mt: "Grazzi ħafna", en: "Thank you very much", note: "ħ sounds like a breathy h." },
];

const lessonCache = new Map();
let routeToken = 0;

function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalize(value) {
  return String(value)
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function matches(input, accepted) {
  const given = normalize(input);
  if (!given) return false;
  return accepted.some((item) => normalize(item) === given);
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function starsFor(percent) {
  if (percent >= 100) return 3;
  if (percent >= 80) return 2;
  if (percent >= 60) return 1;
  return 0;
}

function splitTitle(title, id) {
  const match = String(title || "").match(/^Lesson\s+\d+\s*:\s*(.+)$/i);
  return {
    kicker: `Lesson ${id}`,
    heading: match ? match[1] : title || `Lesson ${id}`,
  };
}

function learningLabel(count) {
  return count === 1 ? "1 word still learning" : `${count} words still learning`;
}

function formatDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function loadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { nickname: "", lessons: {} };
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return { nickname: "", lessons: {} };
    if (!data.lessons || typeof data.lessons !== "object") data.lessons = {};
    if (typeof data.nickname !== "string") data.nickname = "";
    return data;
  } catch {
    return { nickname: "", lessons: {} };
  }
}

function writeStore(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* This browser is not storing scores. */
  }
}

function lessonEntry(store, lessonId) {
  const id = String(lessonId);
  if (!store.lessons[id]) {
    store.lessons[id] = { weak: [], sections: {} };
  }
  if (!Array.isArray(store.lessons[id].weak)) store.lessons[id].weak = [];
  if (!store.lessons[id].sections) store.lessons[id].sections = {};
  return store.lessons[id];
}

function hasProgress(entry) {
  if (!entry) return false;
  if (entry.learnDone || entry.cardsSeenAt) return true;
  if (Array.isArray(entry.weak) && entry.weak.length) return true;
  return Object.keys(entry.sections || {}).length > 0;
}

function markLearnDone(lessonId) {
  const store = loadStore();
  const entry = lessonEntry(store, lessonId);
  const firstTime = !entry.learnDone;
  entry.learnDone = true;
  entry.learnAt = new Date().toISOString();
  writeStore(store);
  if (firstTime) awardXp(10);
  return firstTime;
}

function setWeak(lessonId, word, learning) {
  const store = loadStore();
  const entry = lessonEntry(store, lessonId);
  const weak = new Set(entry.weak);
  if (learning) weak.add(word);
  else weak.delete(word);
  entry.weak = [...weak];
  writeStore(store);
}

function markCardsReviewed(lessonId) {
  const store = loadStore();
  const entry = lessonEntry(store, lessonId);
  entry.cardsSeenAt = new Date().toISOString();
  writeStore(store);
}

function saveResult(lessonId, section, percent) {
  const store = loadStore();
  const entry = lessonEntry(store, lessonId);
  const prev = entry.sections[section];
  const now = new Date().toISOString();
  const stars = starsFor(percent);
  const next = {
    bestPercent: percent,
    bestStars: stars,
    bestAt: now,
    lastPercent: percent,
    lastAt: now,
    attempts: (prev?.attempts || 0) + 1,
  };
  if (prev && prev.bestPercent > percent) {
    next.bestPercent = prev.bestPercent;
    next.bestStars = prev.bestStars;
    next.bestAt = prev.bestAt;
  } else if (prev && prev.bestPercent === percent) {
    next.bestAt = prev.bestAt;
  }
  entry.sections[section] = next;
  writeStore(store);
  return next;
}

function leaderboardUrl() {
  const url = String(state.config?.leaderboardUrl || "").trim();
  return /^https:\/\//i.test(url) ? url : "";
}

function warnLesson(lesson) {
  const label = lesson.title || `Lesson ${lesson.lesson_id}`;
  ["lesson_id", "title", "vocabulary", "multiple_choice", "fill_in_blank", "comprehension"].forEach((key) => {
    if (lesson[key] == null) console.warn(`${label} is missing “${key}”.`);
  });
  (lesson.multiple_choice || []).forEach((question) => {
    if (!(question.options || []).includes(question.answer)) {
      console.warn(`${label}: a choice does not list its answer (${question.id || question.question}).`);
    }
  });
  if (Number(lesson.lesson_id) > 1 && !Array.isArray(lesson.revision)) {
    console.warn(`${label}: lesson 2 and after should include a revision list.`);
  }
}

function choiceItem(question, fromLesson = null) {
  return {
    kind: "choice",
    prompt: question.question || "",
    options: question.options || [],
    answer: question.answer || "",
    fromLesson,
    kicker: "",
  };
}

function textItem(question, fromLesson = null) {
  const extra = Array.isArray(question.answers) ? question.answers : [];
  return {
    kind: "text",
    sentence: question.sentence || "",
    prompt: question.question || "",
    hint: question.hint || "",
    displayAnswer: question.answer || "",
    accept: [question.answer, ...extra].filter(Boolean),
    fromLesson,
    lang: "mt",
    kicker: "",
  };
}

function revisionItem(question) {
  const fromLesson = question.from_lesson ?? null;
  if (question.type === "fib" || question.sentence) return textItem(question, fromLesson);
  return choiceItem(question, fromLesson);
}

function translationItems(vocab, direction) {
  const intoMaltese = direction !== "to-en";
  return shuffle(vocab).map((word) => {
    const extra = intoMaltese ? word.accept_maltese : word.accept_english;
    return {
      kind: "text",
      sentence: "",
      prompt: intoMaltese ? word.english : word.maltese,
      hint: "",
      displayAnswer: intoMaltese ? word.maltese : word.english,
      accept: [intoMaltese ? word.maltese : word.english, ...(extra || [])].filter(Boolean),
      fromLesson: null,
      lang: intoMaltese ? "mt" : "en",
      promptLang: intoMaltese ? "en" : "mt",
      kicker: intoMaltese ? "Write in Maltese" : "Write in English",
    };
  });
}

function prepare(items) {
  return items.map((item) => (
    item.kind === "choice" ? { ...item, options: shuffle(item.options) } : item
  ));
}

function buildDeck(vocab, lessonId) {
  const entry = loadStore().lessons[String(lessonId)] || {};
  const weak = new Set(entry.weak || []);
  const weakCards = vocab.filter((word) => weak.has(word.maltese));
  const rest = vocab.filter((word) => !weak.has(word.maltese));
  return [...shuffle(weakCards), ...shuffle(rest)];
}

function allowedSections(lesson) {
  const ids = ["cards", "mcq", "blanks", "reading", "translate"];
  if (lesson.learn || lesson.guide || (Array.isArray(lesson.places) && lesson.places.length)) ids.unshift("guide");
  if (Array.isArray(lesson.revision) && lesson.revision.length) ids.push("revision");
  return ids;
}

const GAMIFY_KEY = "ilmalti.gamify";

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dailyGoalXp() {
  try {
    const pace = localStorage.getItem("ilmalti.pace") || "normali";
    if (pace === "bil-mod") return 25;
    if (pace === "intensiv") return 100;
  } catch {}
  return 50;
}

function loadGamify() {
  const today = todayIso();
  try {
    const raw = JSON.parse(localStorage.getItem(GAMIFY_KEY) || "{}");
    const g = {
      totalXp: Number(raw.totalXp) || 0,
      dailyXp: raw.lastDate === today ? (Number(raw.dailyXp) || 0) : 0,
      lastDate: raw.lastDate || "",
      streak: Number(raw.streak) || 0,
      freezes: Number(raw.freezes) || 0,
      mistakes: Array.isArray(raw.mistakes) ? raw.mistakes : [],
      history: raw.history && typeof raw.history === "object" ? raw.history : {},
    };
    return g;
  } catch {
    return { totalXp: 0, dailyXp: 0, lastDate: "", streak: 0, freezes: 0, mistakes: [], history: {} };
  }
}

function saveGamify(g) {
  try { localStorage.setItem(GAMIFY_KEY, JSON.stringify(g)); } catch {}
}

function awardXp(points) {
  if (!points || points <= 0) return;
  const g = loadGamify();
  const today = todayIso();
  if (g.lastDate !== today) {
    if (g.lastDate) {
      const prev = new Date(g.lastDate + "T00:00:00");
      const cur = new Date(today + "T00:00:00");
      const diffDays = Math.round((cur - prev) / 86400000);
      if (diffDays === 1) {
        g.streak += 1;
        if (g.streak % 7 === 0) g.freezes += 1;
      } else if (diffDays === 2 && g.freezes > 0) {
        g.freezes -= 1;
        g.streak += 1;
      } else if (diffDays > 1) {
        g.streak = 1;
      }
    } else {
      g.streak = 1;
    }
    g.dailyXp = 0;
    g.lastDate = today;
  }
  g.totalXp += points;
  g.dailyXp += points;
  g.history = g.history || {};
  g.history[today] = (Number(g.history[today]) || 0) + points;
  saveGamify(g);
}

function rankForXp(xp) {
  if (xp >= 1000) return "Imgħallem";
  if (xp >= 600) return "Esploratur tal-Kliem";
  if (xp >= 300) return "Kaptan";
  if (xp >= 100) return "Baħri";
  return "Passiġġier";
}

function recordMistake(item) {
  if (!item) return;
  const key = item.prompt || item.sentence || "";
  if (!key) return;
  const g = loadGamify();
  const filtered = g.mistakes.filter((m) => (m.prompt || m.sentence) !== key);
  filtered.unshift({
    kind: item.kind,
    prompt: item.prompt || "",
    sentence: item.sentence || "",
    hint: item.hint || "",
    options: item.options || [],
    answer: item.answer || item.displayAnswer || "",
    accept: item.accept || [item.displayAnswer || item.answer || ""],
    lang: item.lang || "mt",
  });
  g.mistakes = filtered.slice(0, 20);
  saveGamify(g);
}

function clearMistake(item) {
  const key = item?.prompt || item?.sentence || "";
  if (!key) return;
  const g = loadGamify();
  g.mistakes = g.mistakes.filter((m) => (m.prompt || m.sentence) !== key);
  saveGamify(g);
}

const MASCOTS = {
  ganni: `<svg class="mascot-svg" viewBox="0 0 96 96" aria-hidden="true">
    <circle cx="48" cy="48" r="44" fill="#e0f2fe"/>
    <path d="M22 80c2-14 14-22 26-22s24 8 26 22" fill="#0369a1"/>
    <circle cx="48" cy="45" r="20" fill="#fde68a"/>
    <path d="M27 36c0-10 9-17 21-17s21 7 21 17z" fill="#1e3a8a"/>
    <rect x="26" y="34" width="44" height="6" rx="3" fill="#cf142b"/>
    <circle cx="41" cy="45" r="2.6" fill="#111827"/>
    <circle cx="55" cy="45" r="2.6" fill="#111827"/>
    <path d="M40 53c3 3.5 13 3.5 16 0" fill="none" stroke="#111827" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M35 50c4 2 22 2 26 0" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
  </svg>`,
  klara: `<svg class="mascot-svg" viewBox="0 0 96 96" aria-hidden="true">
    <circle cx="48" cy="48" r="44" fill="#fef2f2"/>
    <path d="M24 80c2-13 12-20 24-20s22 7 24 20" fill="#cf142b"/>
    <circle cx="48" cy="46" r="19" fill="#fed7aa"/>
    <path d="M28 38c3-14 37-14 40 0" fill="#92400e"/>
    <ellipse cx="48" cy="27" rx="28" ry="6" fill="#fbbf24"/>
    <path d="M33 27c2-9 28-9 30 0z" fill="#f59e0b"/>
    <circle cx="41" cy="46" r="2.5" fill="#111827"/>
    <circle cx="55" cy="46" r="2.5" fill="#111827"/>
    <circle cx="36" cy="50" r="3" fill="#fca5a5"/>
    <circle cx="60" cy="50" r="3" fill="#fca5a5"/>
    <path d="M42 53c3 3.5 9 3.5 12 0" fill="none" stroke="#111827" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`,
  merill: `<svg class="mascot-svg" viewBox="0 0 96 96" aria-hidden="true">
    <circle cx="48" cy="48" r="44" fill="#ecfdf5"/>
    <ellipse cx="48" cy="54" rx="22" ry="20" fill="#1d4ed8"/>
    <ellipse cx="48" cy="58" rx="14" ry="13" fill="#60a5fa"/>
    <circle cx="48" cy="36" r="15" fill="#1e40af"/>
    <path d="M44 40l4 6 4-6z" fill="#f59e0b"/>
    <circle cx="41" cy="34" r="4.5" fill="#ffffff"/>
    <circle cx="55" cy="34" r="4.5" fill="#ffffff"/>
    <circle cx="41" cy="34" r="2" fill="#111827"/>
    <circle cx="55" cy="34" r="2" fill="#111827"/>
    <path d="M26 52c-6-4-9-10-4-14 4 4 7 8 7 12" fill="#1e40af"/>
    <path d="M70 52c6-4 9-10 4-14-4 4-7 8-7 12" fill="#1e40af"/>
  </svg>`,
  zuzu: `<svg class="mascot-svg" viewBox="0 0 96 96" aria-hidden="true">
    <circle cx="48" cy="48" r="44" fill="#fef3c7"/>
    <path d="M18 56c8-20 52-20 60 0-8 14-52 14-60 0z" fill="#f59e0b" stroke="#b45309" stroke-width="2.5"/>
    <path d="M26 48c8-8 36-8 44 0" fill="none" stroke="#fde68a" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="40" cy="52" r="2.6" fill="#111827"/>
    <circle cx="56" cy="52" r="2.6" fill="#111827"/>
    <circle cx="34" cy="56" r="3" fill="#fca5a5"/>
    <circle cx="62" cy="56" r="3" fill="#fca5a5"/>
    <path d="M43 58c3 3.5 7 3.5 10 0" fill="none" stroke="#111827" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`,
};

function mascotHtml(name, cls = "") {
  const safe = ["ganni", "klara", "merill", "zuzu"].includes(name) ? name : "ganni";
  return `<div class="mascot-wrap ${cls}"><img class="mascot-img" src="assets/mascots/${safe}.jpg" alt="" loading="lazy"></div>`;
}

function parseHash() {
  const parts = (location.hash.replace(/^#/, "") || "/")
    .split("/")
    .filter(Boolean);
  if (parts[0] === "progress") return { view: "progress" };
  if (parts[0] === "settings") return { view: "settings" };
  if (parts[0] === "admin") return { view: "admin" };
  if (parts[0] === "mistakes") return { view: "mistakes" };
  if (parts[0] === "play") {
    return {
      view: "play",
      level: /^\d+$/.test(parts[1] || "") ? Number(parts[1]) : 0,
      stage: /^\d+$/.test(parts[2] || "") ? Number(parts[2]) : 0,
    };
  }
  if (parts[0] === "reference") {
    return {
      view: "reference",
      topic: decodeURIComponent(parts[1] || ""),
      anchor: decodeURIComponent(parts[2] || ""),
    };
  }
  if (parts[0] === "lesson" && /^\d+$/.test(parts[1] || "")) {
    return {
      view: "lesson",
      lessonId: Number(parts[1]),
      section: parts[2] || "guide",
      needsCanonical: !parts[2],
    };
  }
  return { view: "home" };
}

function comprehensionPassages(lesson) {
  const comp = lesson?.comprehension;
  if (!comp) return [];
  return Array.isArray(comp) ? comp : [comp];
}

function itemsFor(section) {
  const lesson = state.lesson;
  if (section === "mcq") return (lesson.multiple_choice || []).map((question) => choiceItem(question));
  if (section === "blanks") return (lesson.fill_in_blank || []).map((question) => textItem(question));
  if (section === "reading") {
    return comprehensionPassages(lesson).flatMap((passage, passageIndex) =>
      (passage.questions || []).map((question) => ({ ...choiceItem(question), passageIndex }))
    );
  }
  if (section === "translate") return translationItems(lesson.vocabulary || [], state.direction);
  if (section === "revision") return (lesson.revision || []).map(revisionItem);
  return [];
}

function startSection(section) {
  state.section = section;
  state.flipped = false;
  state.cardIndex = 0;
  if (section === "guide") {
    state.learnStep = 0;
    state.learnXpToast = false;
  }
  if (state.lesson?.lesson_id) {
    try {
      localStorage.setItem("ilmalti.lastVisited", JSON.stringify({
        id: state.lesson.lesson_id,
        title: state.lesson.title || `Lesson ${state.lesson.lesson_id}`,
        section,
      }));
    } catch {}
  }
  if (section === "cards") {
    state.deck = buildDeck(state.lesson.vocabulary || [], state.lesson.lesson_id);
    state.deckKnown = 0;
    state.deckLearning = 0;
    state.quiz = null;
    return;
  }
  state.deck = [];
  state.quiz = {
    section,
    items: prepare(itemsFor(section)),
    index: 0,
    picked: null,
    checked: false,
    correct: 0,
    outcome: "",
    given: "",
    note: "",
    finished: false,
    percent: 0,
    stars: 0,
    saved: null,
    share: "idle",
  };
}

async function ensureLesson(id) {
  const meta = (state.index?.lessons || []).find((lesson) => Number(lesson.id) === Number(id)) || null;
  if (!meta) {
    state.lesson = null;
    state.lessonError = "missing";
    return;
  }
  if (meta.status !== "active") {
    state.lesson = null;
    state.lessonError = "soon";
    return;
  }
  if (lessonCache.has(meta.id)) {
    state.lesson = lessonCache.get(meta.id);
    state.lessonError = "";
    return;
  }
  const response = await fetch(`data/${meta.file}?v=4`, { cache: "no-store" });
  if (!response.ok) {
    state.lesson = null;
    state.lessonError = "file";
    return;
  }
  const lesson = await response.json();
  warnLesson(lesson);
  lessonCache.set(meta.id, lesson);
  state.lesson = lesson;
  state.lessonError = "";
}

async function syncRoute() {
  const route = parseHash();
  if (route.needsCanonical) {
    location.replace(`#/lesson/${route.lessonId}/${route.section}`);
    return;
  }
  const token = ++routeToken;
  const key = `${route.view}:${route.lessonId || ""}:${route.section || ""}:${route.topic || ""}:${route.anchor || ""}:${route.level || ""}:${route.stage || ""}`;
  const changed = key !== state.routeKey;
  state.routeKey = key;
  state.route = route;

  if (route.view === "play") {
    await window.LuzzuGames?.ensureLoaded();
    if (token !== routeToken) return;
    if (route.level && route.stage && changed) {
      window.LuzzuGames?.startStage(route.level, route.stage);
    }
    if (changed) {
      window.scrollTo(0, 0);
      state.resetMainScroll = true;
    }
    render();
    return;
  }

  if (route.view === "lesson") {
    const cached = lessonCache.has(route.lessonId);
    if (!cached) {
      state.lesson = null;
      state.lessonError = "";
      state.loadingLesson = true;
      render();
    }
    try {
      await ensureLesson(route.lessonId);
    } catch {
      state.lesson = null;
      state.lessonError = "file";
    }
    if (token !== routeToken) return;
    state.loadingLesson = false;
    if (state.lesson) {
      const allowed = allowedSections(state.lesson);
      if (!allowed.includes(route.section)) {
        location.replace(`#/lesson/${route.lessonId}/cards`);
        return;
      }
      if (changed) startSection(route.section);
    }
  }

  if (token !== routeToken) return;
  if (route.view === "progress" && state.account && state.remoteScores == null) void loadRemoteScores();
  if (route.view === "admin" && state.account?.role === "admin") window.LuzzuAdmin?.ensureLoaded();
  if (route.view === "mistakes" && changed) {
    const items = loadGamify().mistakes.map((m) => ({
      ...m,
      displayAnswer: m.answer,
      accept: m.accept?.length ? m.accept : [m.answer],
      isMistakeReview: true,
    }));
    state.quiz = {
      section: "mistakes",
      items,
      index: 0,
      picked: null,
      checked: false,
      outcome: "",
      given: "",
      note: "",
      correct: 0,
      combo: 0,
      xpEarned: 0,
      finished: false,
    };
  }
  if (changed) {
    window.scrollTo(0, 0);
    state.resetMainScroll = true;
  }
  render();
}

function setTitle() {
  if (state.route.view === "progress") {
    document.title = "Progress · Luzzu";
    return;
  }
  if (state.route.view === "play") {
    document.title = state.route.level
      ? `Level ${state.route.level} Stage ${state.route.stage} · Play · Luzzu`
      : "Play · Luzzu";
    return;
  }
  if (state.route.view === "settings") {
    document.title = "Account & Settings · Luzzu";
    return;
  }
  if (state.route.view === "admin") {
    document.title = "Admin Dashboard · Luzzu";
    return;
  }
  if (state.route.view === "reference") {
    const topic = referenceTopic();
    document.title = topic ? `${topic.title} · Luzzu` : "Reference · Luzzu";
    return;
  }
  if (state.route.view === "lesson" && state.lesson) {
    const { heading } = splitTitle(state.lesson.title, state.lesson.lesson_id);
    document.title = `${heading} · Luzzu`;
    return;
  }
  document.title = "Luzzu — Learn Maltese";
}

function starSvg(on) {
  return `<svg class="star${on ? " is-on" : ""}" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.7 12.35 7l5.75.5-4.35 3.75 1.35 5.55L10 13.9 4.9 16.8l1.35-5.55L1.9 7.5 7.65 7z"/></svg>`;
}

function starsHtml(count) {
  const stars = [0, 1, 2].map((index) => starSvg(index < count)).join("");
  return `<span class="stars" role="img" aria-label="${count} of 3 stars">${stars}</span>`;
}

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
  bookOpen: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 16v-5"/><path d="M13 16V8"/><path d="M18 16v-3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  arrowUp: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  cross: '<path d="M12 3v18"/><path d="M3 12h18"/>',
  sailboat: '<path d="M12 3v13"/><path d="M12 4 5 15h7"/><path d="M12 6l6 9h-6"/><path d="M3 18h18l-2 3H5z"/>',
  landmark: '<path d="M3 21h18"/><path d="M5 21V10"/><path d="M19 21V10"/><path d="M9 21V10"/><path d="M15 21V10"/><path d="M2 10 12 3l10 7z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14"/><path d="M5 12H3a9 9 0 0 0 18 0h-2"/><path d="M8 11h8"/>',
  fish: '<path d="M6.5 12c3-5 9-6 14-3-1 1-1 5 0 6-5 3-11 2-14-3z"/><path d="M6.5 12 2 8v8z"/><circle cx="16" cy="11" r=".6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  type: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.5-1.5"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  paw: '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.8 1.1Q6.5 17.5 4.4 16.8a3.5 3.5 0 0 1 0-6.6A5 5 0 0 1 9 10z"/>',
  utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3v7"/>',
  heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
  mapPin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/><path d="M12 2a10 10 0 0 0 0 20 1.7 1.7 0 0 0 1.7-1.7c0-.4-.2-.8-.4-1.1a1.6 1.6 0 0 1 1.2-2.7H16a6 6 0 0 0 6-6c0-4.4-4.5-8.5-10-8.5z"/>',
  compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.2 7.8 14.1 14.1 7.8 16.2 9.9 9.9 16.2 7.8"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  flame: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h.01M12 13h.01M16 13h.01M7 16h10"/>',
  gamepad: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4"/><circle cx="15.5" cy="11" r="1" fill="currentColor"/><circle cx="17.5" cy="13" r="1" fill="currentColor"/>',
  logIn: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>',
  logOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
};

const TOPIC_META = {
  alphabet: ["type", "crimson"],
  vowels: ["volume", "azure"],
  consonants: ["layers", "indigo"],
  prepositions: ["link", "emerald"],
  particles: ["zap", "ochre"],
  plurals: ["layers", "emerald"],
  adjectives: ["palette", "indigo"],
  days: ["calendar", "azure"],
  months: ["calendar", "crimson"],
  numbers: ["hash", "indigo"],
  conversation: ["chat", "emerald"],
  animals: ["paw", "ochre"],
  food: ["utensils", "crimson"],
  health: ["heart", "rose"],
  places: ["mapPin", "azure"],
  family: ["users", "ochre"],
  colors: ["palette", "indigo"],
  body: ["user", "rose"],
  house: ["home", "emerald"],
  directions: ["compass", "azure"],
  nationalities: ["globe", "crimson"],
  professions: ["briefcase", "indigo"],
};

function topicIconHtml(id, size = 18) {
  const [ico, tone] = TOPIC_META[id] || ["bookOpen", "crimson"];
  return `<span class="ref-card-icon is-${tone}" aria-hidden="true">${icon(ico, size)}</span>`;
}

function icon(name, size = 18) {
  const body = ICONS[name] || "";
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

const EMBLEMS = ["sailboat", "landmark", "sun", "anchor", "fish"];
const AVATAR_MASCOTS = [
  ["ganni", "Ġanni"],
  ["marija", "Marija"],
  ["klara", "Klara"],
  ["david", "David"],
  ["mark", "Mark"],
  ["rita", "Rita"],
  ["zuzu", "Żużu"],
  ["merill", "Merill"],
  ["wejter", "Wejter"],
  ["xerrej", "Xerrej"],
];

let toastTimer = null;
function showToast(message) {
  state.toast = String(message || "");
  clearTimeout(toastTimer);
  const host = document.getElementById("luzzu-toast-host");
  if (host) {
    host.innerHTML = state.toast ? `<div class="luzzu-toast" role="status">${icon("check", 15)}<span>${esc(state.toast)}</span></div>` : "";
  }
  if (state.toast) {
    toastTimer = setTimeout(() => {
      state.toast = "";
      const h = document.getElementById("luzzu-toast-host");
      if (h) h.innerHTML = "";
    }, 3200);
  }
}

function currentEmblem() {
  try {
    const saved = localStorage.getItem("ilmalti.emblem");
    return EMBLEMS.includes(saved) ? saved : "sailboat";
  } catch {
    return "sailboat";
  }
}

function avatarStorageKey(uid) {
  const id = uid || state.account?.id || "guest";
  return `ilmalti.avatar.${id}`;
}

function currentAvatar() {
  try {
    const raw = localStorage.getItem(avatarStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && parsed.type && parsed.value) {
        if (parsed.type === "emblem" && EMBLEMS.includes(parsed.value)) return parsed;
        if (parsed.type === "mascot" && AVATAR_MASCOTS.some(([id]) => id === parsed.value)) return parsed;
        if (parsed.type === "photo" && /^data:image\//i.test(parsed.value)) return parsed;
        if (parsed.type === "url" && /^https:\/\//i.test(parsed.value)) return parsed;
      }
    }
  } catch {}
  return { type: "emblem", value: currentEmblem() };
}

function profileAvatarHtml(iconSize = 18) {
  const av = currentAvatar();
  if (av.type === "photo" || av.type === "url") {
    return `<img class="profile-avatar-img" src="${esc(av.value)}" alt="" loading="lazy">`;
  }
  if (av.type === "mascot") {
    return `<img class="profile-avatar-img" src="assets/mascots/${esc(av.value)}.jpg" alt="" loading="lazy">`;
  }
  return icon(av.value || "sailboat", iconSize);
}

function saveProfileAvatar(next, { syncCloud = true, toast = "" } = {}) {
  try {
    localStorage.setItem(avatarStorageKey(), JSON.stringify(next));
    if (next.type === "emblem") localStorage.setItem("ilmalti.emblem", next.value);
  } catch {
    state.avatarError = "Could not save this image in browser storage — try a smaller photo.";
    render();
    return false;
  }
  state.avatarError = "";
  if (syncCloud && state.account && next.type !== "photo") {
    void cloud().then((client) => {
      if (client) return client.auth.updateUser({ data: { luzzu_avatar: next } }).catch(() => null);
    });
  }
  if (state.account) {
    void logSecurityEvent("profile_avatar_updated", "info", state.account.email, { avatar_type: next.type });
  }
  if (toast) showToast(toast);
  render();
  return true;
}

function compressProfileImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format. Try JPG, PNG, or WebP."));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
        const sx = Math.round(((img.naturalWidth || img.width) - side) / 2);
        const sy = Math.round(((img.naturalHeight || img.height) - side) / 2);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        try {
          const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
          resolve({ dataUrl, canvas });
        } catch {
          reject(new Error("Could not process that image."));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

async function handleAvatarFileUpload(file) {
  if (!file) return;
  if (!String(file.type || "").startsWith("image/")) {
    state.avatarError = "Please select an image file (JPG, PNG, or WebP).";
    render();
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    state.avatarError = "Please choose an image under 10 MB.";
    render();
    return;
  }
  state.avatarUploading = true;
  state.avatarError = "";
  render();
  try {
    const { dataUrl, canvas } = await compressProfileImage(file);
    const saved = saveProfileAvatar({ type: "photo", value: dataUrl }, { syncCloud: false });
    if (saved && state.account) {
      // Optional cloud sync if a public 'avatars' Storage bucket exists in Supabase
      try {
        const client = await cloud();
        const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.84));
        if (client && blob) {
          const path = `${state.account.id}/avatar.jpg`;
          const { error: upErr } = await client.storage.from("avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg" });
          if (!upErr) {
            const { data: pub } = client.storage.from("avatars").getPublicUrl(path);
            if (pub?.publicUrl) {
              const bustUrl = `${pub.publicUrl}?t=${Date.now()}`;
              await client.auth.updateUser({ data: { luzzu_avatar: { type: "url", value: bustUrl } } }).catch(() => null);
            }
          }
        }
      } catch {}
    }
    if (saved) showToast("Profile picture updated!");
  } catch (err) {
    state.avatarError = err?.message || "Could not upload that photo.";
  }
  state.avatarUploading = false;
  render();
}

function nextLessonHref() {
  const active = (state.index?.lessons || []).filter((l) => l.status === "active");
  if (!active.length) return "#/lesson/1/guide";
  const store = loadStore().lessons || {};
  const target = active.find((l) => lessonProgressPercent(store[String(l.id)]) < 100) || active[0];
  const entry = store[String(target.id)];
  const tab = !entry?.learnDone ? "guide" : "cards";
  return `#/lesson/${target.id}/${tab}`;
}

function dashLeftNavHtml(activeView) {
  const account = state.account;
  const displayName = account ? `${account.firstName || "Learner"} ${account.lastName || ""}`.trim() : "Guest learner";
  const subLine = account?.email || "Local profile";
  const quickHref = nextLessonHref();
  const g = loadGamify();
  const item = (href, view, ico, label, shortLabel = "") =>
    `<a href="${href}"${activeView === view ? ' aria-current="page"' : ""}>${icon(ico, 18)}${shortLabel ? `<span class="nav-lbl-full">${label}</span><span class="nav-lbl-short">${shortLabel}</span>` : `<span>${label}</span>`}</a>`;
  return `
    <aside class="dash-nav" aria-label="Main navigation">
      <div class="dash-brand-row">
        <a class="dash-brand" href="#/">
          <span class="dash-logo" aria-hidden="true">${icon("sailboat", 18)}</span>
          <span class="dash-brand-name">Luzzu</span>
          <span class="mobile-brand-pill">MQF 1</span>
        </a>
        <div class="mobile-top-actions">
          <a class="mobile-streak-pill" href="#/progress" aria-label="${g.streak} day streak">
            ${icon("flame", 14)}<span>${g.streak}</span>
          </a>
          <a class="btn btn-primary dash-cta-mobile" href="${quickHref}">${icon("zap", 14)}<span>Practice</span></a>
          <a class="mobile-profile-btn" href="#/settings"${activeView === "settings" ? ' aria-current="page"' : ""} aria-label="Profile and settings">
            ${profileAvatarHtml(17)}
          </a>
        </div>
      </div>
      <a class="btn btn-primary dash-cta" href="${quickHref}">${icon("zap", 16)}<span>Quick practice</span></a>
      <p class="nav-label">Menu</p>
      <nav class="dash-menu">
        ${item("#/", "home", "home", "Dashboard", "Home")}
        ${item(quickHref, "lesson", "book", "Lessons")}
        ${item("#/play", "play", "gamepad", "Play")}
        ${item("#/reference", "reference", "bookOpen", "Reference")}
        ${item("#/progress", "progress", "chart", "Progress")}
        ${account?.role === "admin" ? item("#/admin", "admin", "shield", "Admin") : ""}
      </nav>
      <div class="dash-nav-foot">
        <a class="nav-profile" href="#/settings"${activeView === "settings" ? ' aria-current="page"' : ""}>
          <span class="nav-profile-avatar" aria-hidden="true">${profileAvatarHtml(18)}</span>
          <span class="nav-profile-text">
            <span class="nav-profile-name">${esc(displayName)}</span>
            <span class="nav-profile-sub">${esc(subLine)}</span>
          </span>
          <span class="nav-profile-chev">${icon("chevronRight", 16)}</span>
        </a>
      </div>
    </aside>`;
}

function dashRightSidebarHtml() {
  const activeLessons = (state.index?.lessons || []).filter((l) => l.status === "active");
  const storeLessons = loadStore().lessons || {};
  const progressLessons = activeLessons.slice(0, 3);
  const progressRows = progressLessons.map((lesson) => {
    const { heading } = splitTitle(lesson.title, lesson.id);
    const entry = storeLessons[String(lesson.id)];
    const pct = lessonProgressPercent(entry);
    return `
      <a class="dash-progress-row" href="#/lesson/${lesson.id}/cards">
        <div class="dash-progress-info">
          <span class="dash-progress-title">${esc(heading)}</span>
          <span class="meta">${pct}%</span>
        </div>
        <div class="dash-bar"><span style="width:${pct}%"></span></div>
      </a>`;
  }).join("");

  const allTopics = state.reference?.topics || [];
  const preferredIds = ["alphabet", "animals", "numbers", "conversation"];
  const picked = preferredIds
    .map((id) => allTopics.find((t) => t.id === id))
    .filter(Boolean);
  const topics = picked.length ? picked : allTopics.slice(0, 4);
  const refRows = topics.map((topic) => `
    <a class="dash-ref-item" href="#/reference/${esc(topic.id)}">
      ${topicIconHtml(topic.id, 15)}
      <span>
        <span class="dash-ref-title">${esc(topic.title)}</span>
        <span class="meta">${esc(topic.blurb || "")}</span>
      </span>
    </a>`).join("");

  const g = loadGamify();
  const goal = dailyGoalXp();
  const goalPct = Math.min(100, Math.round((g.dailyXp / goal) * 100));

  return `
    <aside class="dash-right" aria-label="Progress and Quick Reference">
      <div class="dash-side-block gamify-card">
        <div class="dash-side-head">
          <span class="gamify-streak">${icon("zap", 15)} <strong>${g.streak}</strong> day streak</span>
          <span class="meta">${g.dailyXp} / ${goal} XP</span>
        </div>
        <div class="dash-bar"><span style="width:${goalPct}%"></span></div>
        <p class="meta gamify-rank">${esc(rankForXp(g.totalXp))} · ${g.totalXp} XP total</p>
      </div>
      <div class="dash-side-block">
        <div class="dash-side-head">
          <h2 class="dash-side-title">Progress</h2>
          <a class="meta" href="#/progress">View all</a>
        </div>
        <div class="dash-progress-list">${progressRows}</div>
      </div>
      <div class="dash-side-block">
        <div class="dash-side-head">
          <h2 class="dash-side-title">Quick Reference</h2>
          <a class="meta" href="#/reference">View all</a>
        </div>
        <div class="dash-ref-list">${refRows}</div>
      </div>
    </aside>`;
}

function settingsHtml() {
  const account = state.account;
  const fullName = account ? `${account.firstName || "Learner"} ${account.lastName || ""}`.trim() : "Guest Learner";
  const email = account?.email || "Local-first progress storage";
  const malteseFirst = state.faceFirst !== "en";
  const store = loadStore();
  const lessons = Object.values(store.lessons || {});
  let doneSections = 0;
  let totalStars = 0;
  lessons.forEach((l) => {
    Object.values(l.sections || {}).forEach((s) => {
      doneSections += 1;
      totalStars += s.bestStars || 0;
    });
  });

  const pace = (() => { try { return localStorage.getItem("ilmalti.pace") || "normali"; } catch { return "normali"; } })();
  const av = currentAvatar();
  const emblems = EMBLEMS;
  const hasCustomPhoto = av.type === "photo" || av.type === "url";

  const g = loadGamify();
  const rank = rankForXp(g.totalXp);
  const goal = dailyGoalXp();

  const avatarStudioHtml = state.avatarPickerOpen
    ? `<section class="dash-card avatar-studio" aria-label="Customize avatar and profile picture">
        <div class="avatar-studio-head">
          <div>
            <p class="kicker">Stampa tal-Profil · Avatar</p>
            <h2 class="dash-card-title">Avatar &amp; Profile Picture</h2>
          </div>
          <button type="button" class="signup-modal-close" data-action="toggle-avatar-picker" aria-label="Close avatar picker">${icon("x", 16)}</button>
        </div>

        <div class="avatar-upload-bar">
          <input type="file" id="avatar-file-input" accept="image/*" hidden>
          <button type="button" class="btn btn-primary" data-action="avatar-upload-trigger" ${state.avatarUploading ? "disabled" : ""}>
            ${state.avatarUploading ? `<span class="spinner is-sm is-light" aria-hidden="true"></span><span>Uploading photo…</span>` : `${icon("upload", 15)}<span>Upload profile photo</span>`}
          </button>
          ${account?.googleAvatar && av.value !== account.googleAvatar ? `
            <button type="button" class="btn" data-action="set-avatar-google" ${state.avatarUploading ? "disabled" : ""}>
              ${socialIcon("google")}<span>Use Google photo</span>
            </button>` : ""}
          ${hasCustomPhoto ? `
            <button type="button" class="btn" data-action="avatar-remove-photo" ${state.avatarUploading ? "disabled" : ""}>
              ${icon("trash", 15)}<span>Remove photo</span>
            </button>` : ""}
        </div>
        ${state.avatarError ? `<p class="form-note" role="alert">${esc(state.avatarError)}</p>` : `<p class="meta">JPG, PNG, or WebP · automatically center-cropped into a crisp circle.</p>`}

        <p class="set-sublabel">Maltese Characters</p>
        <div class="avatar-mascot-grid" role="group" aria-label="Choose a character avatar">
          ${AVATAR_MASCOTS.map(([id, label]) => `
            <button type="button" class="avatar-mascot-btn${av.type === "mascot" && av.value === id ? " is-active" : ""}" data-action="set-avatar-mascot" data-mascot="${id}" aria-pressed="${av.type === "mascot" && av.value === id ? "true" : "false"}">
              <img src="assets/mascots/${id}.jpg" alt="${esc(label)}" loading="lazy">
              <span>${esc(label)}</span>
            </button>`).join("")}
        </div>

        <p class="set-sublabel">Maltese Emblems</p>
        <div class="set-emblems" role="group" aria-label="Choose emblem">
          ${emblems.map((e) => `<button type="button" class="set-emblem-btn${av.type === "emblem" && av.value === e ? " is-active" : ""}" data-action="set-emblem" data-emblem="${e}" aria-label="${e} emblem" aria-pressed="${av.type === "emblem" && av.value === e ? "true" : "false"}">${icon(e, 18)}</button>`).join("")}
        </div>
      </section>`
    : "";

  return shell(`
    <div class="page-head">
      <div>
        <p class="kicker">Kont · Account</p>
        <h1 class="page-title">Profile &amp; settings</h1>
      </div>
    </div>
    <div class="set-profile-card">
      <div class="set-profile-left">
        <button type="button" class="set-avatar-trigger" data-action="toggle-avatar-picker" aria-expanded="${state.avatarPickerOpen ? "true" : "false"}" aria-label="Change avatar or profile picture">
          <span class="set-avatar-box">${state.avatarUploading ? `<span class="spinner" aria-hidden="true"></span>` : profileAvatarHtml(32)}</span>
          <span class="set-avatar-cam" aria-hidden="true">${icon("camera", 13)}</span>
        </button>
        <div>
          <div class="set-badges">
            <span class="badge">${esc(rank)}</span>
            <span class="meta">${esc(email)}</span>
          </div>
          <h2 class="set-name">${esc(fullName)}</h2>
          <div class="set-avatar-actions">
            <button type="button" class="btn set-avatar-edit-btn" data-action="toggle-avatar-picker">
              ${icon("camera", 14)}<span>${state.avatarPickerOpen ? "Done editing avatar" : "Change avatar / photo"}</span>
            </button>
          </div>
        </div>
      </div>
      <div class="set-stats">
        <div class="set-stat"><span class="set-stat-num">${g.streak}</span><span class="meta">DAY STREAK</span></div>
        <div class="set-stat"><span class="set-stat-num">${g.totalXp}</span><span class="meta">TOTAL XP</span></div>
        <div class="set-stat"><span class="set-stat-num">${g.dailyXp}/${goal}</span><span class="meta">TODAY XP</span></div>
        <div class="set-stat"><span class="set-stat-num">${totalStars}</span><span class="meta">STARS</span></div>
      </div>
    </div>
    ${avatarStudioHtml}

    <div class="set-grid">
      <div class="dash-card">
        <p class="kicker">Preferenzi tat-Tagħlim</p>
        <h2 class="dash-card-title">Learning Preferences</h2>

        <p class="set-sublabel">Daily Study Pace · Il-Pass Tiegħek</p>
        <div class="set-pace-grid">
          <button type="button" class="set-pace-card${pace === "bil-mod" ? " is-active" : ""}" data-action="set-pace" data-pace="bil-mod">
            <strong>Bil-Mod</strong> <span class="meta">5 mins</span>
            <span class="meta">Gentle, step-by-step</span>
          </button>
          <button type="button" class="set-pace-card${pace === "normali" ? " is-active" : ""}" data-action="set-pace" data-pace="normali">
            <strong>Normali</strong> <span class="meta">15 mins</span>
            <span class="meta">Steady daily progress</span>
          </button>
          <button type="button" class="set-pace-card${pace === "intensiv" ? " is-active" : ""}" data-action="set-pace" data-pace="intensiv">
            <strong>Intensiv</strong> <span class="meta">30 mins</span>
            <span class="meta">Deep island immersion</span>
          </button>
        </div>

        <p class="set-sublabel">Default Flashcard Front</p>
        <div class="preview-actions">
          <button type="button" class="btn${malteseFirst ? " btn-primary" : ""}" data-action="face" data-face="mt" aria-pressed="${malteseFirst ? "true" : "false"}">Maltese first</button>
          <button type="button" class="btn${!malteseFirst ? " btn-primary" : ""}" data-action="face" data-face="en" aria-pressed="${malteseFirst ? "false" : "true"}">English first</button>
        </div>

        <p class="set-sublabel">Live Maltese Keyboard Sandbox</p>
        <div class="set-sandbox">
          <div class="set-sandbox-head">
            <span class="kicker">Test typing Maltese</span>
            <button type="button" class="meta set-clear-btn" data-action="sandbox-clear">Clear</button>
          </div>
          <input id="sandbox-input" class="dash-search" type="text" lang="mt" placeholder="Test typing Maltese here (e.g., Għaxaq, Ħobż)...">
          <div class="set-keys" role="group" aria-label="Maltese keyboard helper">
            ${["ċ", "ġ", "ħ", "ż", "à", "è"].map((k) => `<button type="button" class="kbd-key" data-action="sandbox-key" data-key="${k}" aria-label="Insert letter ${k}">${k}</button>`).join("")}
          </div>
        </div>
      </div>

      <div class="set-col-right">
        <div class="dash-card">
          <p class="kicker">Ħoss u Aċċessibbiltà</p>
          <h2 class="dash-card-title">Accessibility</h2>
          <div class="set-toggle-row">
            <div>
              <strong>Phonetic Guides</strong>
              <p class="meta">Display italicized phonetic hints beneath Maltese words.</p>
            </div>
            <button type="button" class="phonetics-toggle" data-action="toggle-phonetics" aria-pressed="${state.showPhonetics ? "true" : "false"}">
              ${state.showPhonetics ? "On" : "Off"}
            </button>
          </div>
        </div>

        <div class="dash-card">
          <p class="kicker">Kont u Privatezza</p>
          <h2 class="dash-card-title">Account & Privacy</h2>
          <div class="set-identity-box">
            <strong>${account ? `Cloud Account Connected${account.provider ? ` · ${esc(account.provider)}` : ""}${account.role === "admin" ? " · Admin" : ""}` : "Local-First Identity Active"}</strong>
            <p class="meta">${esc(email)}</p>
          </div>
          <div class="set-actions-col">
            ${!account && cloudConfig() ? `
              <div class="set-auth-pair">
                <button type="button" class="btn btn-primary" data-action="open-signin">${icon("logIn", 16)}<span>Sign in</span></button>
                <button type="button" class="btn" data-action="open-signup">${icon("user", 16)}<span>Sign up</span></button>
              </div>` : ""}
            ${account?.role === "admin" ? `<a class="btn btn-primary" href="#/admin">${icon("shield", 16)}<span>Open Admin Dashboard</span></a>` : ""}
            ${account && cloudConfig() && (!account.provider || account.provider === "Email") ? `<button type="button" class="btn" data-action="open-change-password">${icon("shield", 16)}<span>Change password</span></button>` : ""}
            ${account && cloudConfig() ? `<button type="button" class="btn" data-action="sign-out" ${state.authSigningOut ? "disabled" : ""}>${state.authSigningOut ? `<span class="spinner is-sm" aria-hidden="true"></span><span>Signing out…</span>` : `${icon("logOut", 16)}<span>Sign out</span>`}</button>` : ""}
            <a class="btn" href="#/progress">${icon("chart", 16)}<span>View progress charts</span></a>
            <button type="button" class="btn" data-action="export-json">${icon("download", 16)}<span>Export progress (JSON)</span></button>
            <button type="button" class="btn set-danger-btn" data-action="reset-local">${icon("rotate", 16)}<span>Reset course progress</span></button>
            ${account && cloudConfig() ? `<button type="button" class="btn set-danger-btn" data-action="open-delete-account">${icon("trash", 16)}<span>Delete &amp; archive my account</span></button>` : ""}
          </div>
        </div>

        ${account && cloudConfig() ? `
        <div class="dash-card">
          <p class="kicker">Sigurtà · Security</p>
          <h2 class="dash-card-title">Two-Factor Authentication (2FA)</h2>
          <p class="meta" style="margin-bottom:0.85rem;">Protect your account against password leaks and automated login attacks with an authenticator app (Google Authenticator, Apple Passwords, 1Password).</p>
          ${state.mfaEnrollData ? `
            <div class="mfa-setup-box">
              <p class="meta" style="margin-bottom:0.6rem;"><strong>Step 1:</strong> Scan this QR code in your authenticator app (or copy the secret key below).</p>
              <div class="mfa-qr-wrap"><img src="${esc(state.mfaEnrollData.qrCode)}" alt="2FA QR Code"></div>
              <p class="mfa-secret"><span>Secret key:</span> <code>${esc(state.mfaEnrollData.secret)}</code></p>
              <form data-action="mfa-confirm-enroll" novalidate>
                <div class="record-field">
                  <label class="field-label" for="mfa-enroll-code">Step 2: Enter 6-digit code</label>
                  <input id="mfa-enroll-code" name="code" class="record-input" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="123456" autocomplete="one-time-code" required>
                </div>
                ${state.mfaError ? `<p class="form-note">${esc(state.mfaError)}</p>` : ""}
                <div class="actions">
                  <button type="submit" class="btn btn-primary" ${state.mfaBusy ? "disabled" : ""}>${state.mfaBusy ? `<span class="spinner is-sm is-light" aria-hidden="true"></span><span>Verifying…</span>` : "Verify & enable 2FA"}</button>
                  <button type="button" class="btn" data-action="mfa-cancel-enroll" ${state.mfaBusy ? "disabled" : ""}>Cancel</button>
                </div>
              </form>
            </div>
          ` : state.mfaEnrolled ? `
            <div class="mfa-active-row">
              <span class="admin-pill is-mfa">${icon("shield", 12)} 2FA Active</span>
              <span class="meta">Authenticator app verified</span>
            </div>
            ${state.mfaError ? `<p class="form-note">${esc(state.mfaError)}</p>` : ""}
            <div class="actions" style="margin-top:0.75rem;">
              <button type="button" class="btn set-danger-btn" data-action="mfa-disable" ${state.mfaBusy ? "disabled" : ""}>
                ${state.mfaBusy ? `<span class="spinner is-sm" aria-hidden="true"></span><span>Disabling…</span>` : "Disable 2FA"}
              </button>
            </div>
          ` : `
            ${state.mfaError ? `<p class="form-note">${esc(state.mfaError)}</p>` : ""}
            <button type="button" class="btn btn-primary" data-action="mfa-start-enroll" ${state.mfaBusy ? "disabled" : ""}>
              ${state.mfaBusy ? `<span class="spinner is-sm is-light" aria-hidden="true"></span><span>Setting up…</span>` : `${icon("shield", 15)}<span>Enable 2-Step Verification</span>`}
            </button>
          `}
        </div>` : ""}
      </div>
    </div>`);
}

function signupBannerHtml() {
  if (!cloudConfig() || state.account || state.deleteState === "done" || state.signupDismissed) return "";
  return `
    <div class="signup-banner" role="region" aria-label="Sign in or sign up to track progress">
      <div class="signup-banner-left">
        <span class="signup-banner-ico" aria-hidden="true">${icon("shield", 17)}</span>
        <p class="signup-banner-text">If you want to keep track of your progress throughout the course of your learning, sign up.</p>
      </div>
      <div class="signup-banner-actions">
        <button type="button" class="btn signup-banner-btn-ghost" data-action="open-signin">Sign in</button>
        <button type="button" class="btn btn-primary signup-banner-btn" data-action="open-signup">Sign up</button>
        <button type="button" class="signup-banner-close" data-action="dismiss-signup" aria-label="Dismiss notice">${icon("x", 15)}</button>
      </div>
    </div>`;
}

function socialIcon(provider) {
  if (provider === "google") {
    return `<svg class="social-ico" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29a11.996 11.996 0 0 0 0 10.76l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>`;
  }
  if (provider === "apple") {
    return `<svg class="social-ico" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>`;
  }
  if (provider === "facebook") {
    return `<svg class="social-ico" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#1877F2" d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07c0 6.02 4.39 11.01 10.13 11.93v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.96h-1.51c-1.49 0-1.95.93-1.95 1.88v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.08 24 18.09 24 12.07z"/></svg>`;
  }
  if (provider === "github") {
    return `<svg class="social-ico" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.69-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.06 11.06 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>`;
  }
  return "";
}

function googleButtonHtml(label) {
  const busy = Boolean(state.authBusy);
  return `
    <div class="auth-divider" aria-hidden="true"><span>or</span></div>
    <button type="button" class="social-auth-btn is-google is-full" data-action="social-auth" data-provider="google" ${busy ? "disabled" : ""}>
      ${socialIcon("google")}
      <span>${esc(label || "Continue with Google")}</span>
    </button>`;
}

function authMessageHtml() {
  const msg = state.authMessage;
  if (!msg?.text) return '<p class="form-note" id="record-status" tabindex="-1" hidden></p>';
  const cls = msg.tone === "ok" ? "auth-notice is-ok" : "form-note";
  return `<p class="${cls}" id="record-status" tabindex="-1" role="status">${esc(msg.text)}</p>`;
}

function authLoaderHtml() {
  if (!state.authBusy) return "";
  return `
    <div class="auth-loader-overlay" role="status" aria-live="polite">
      <div class="auth-loader-card">
        <span class="spinner is-lg" aria-hidden="true"></span>
        <p class="auth-loader-text">${esc(state.authBusy)}</p>
      </div>
    </div>`;
}

function authPanelBodyHtml() {
  const mode = state.authMode || "signin";
  const busy = Boolean(state.authBusy);
  const draft = state.authDraft || { firstName: "", lastName: "", email: "" };
  const pwType = state.showPassword ? "text" : "password";
  const pwToggle = `
    <button type="button" class="pw-toggle" data-action="toggle-pw" aria-label="${state.showPassword ? "Hide password" : "Show password"}">
      ${icon(state.showPassword ? "eyeOff" : "eye", 16)}
    </button>`;

  if (mode === "confirm-email") {
    return `
      <div class="auth-confirm-box">
        <div class="auth-confirm-ico" aria-hidden="true">${icon("mail", 26)}</div>
        <h3 class="auth-confirm-title">Check your inbox</h3>
        <p class="signup-modal-lede">We sent a confirmation link to <strong>${esc(draft.email || "your email")}</strong>. Click the link in that email to activate your Luzzu account, then sign in.</p>
        ${authMessageHtml()}
        <div class="actions">
          <button type="button" class="btn btn-primary" data-action="auth-tab" data-mode="signin">Go to Sign in</button>
          <button type="button" class="btn" data-action="auth-resend" ${busy ? "disabled" : ""}>Resend email</button>
        </div>
      </div>`;
  }

  if (mode === "complete-oauth" && state.pendingOAuthUser) {
    const meta = state.pendingOAuthUser.user_metadata || {};
    const parsed = splitFullName(meta.full_name || meta.name || "", meta.given_name, meta.family_name);
    const firstVal = draft.firstName || parsed.firstName;
    const lastVal = draft.lastName || parsed.lastName;
    const emailVal = draft.email || state.pendingOAuthUser.email || "";
    const googlePic = meta.avatar_url || meta.picture || "";
    return `
      <form data-action="auth-complete-oauth" autocomplete="on" novalidate>
        ${googlePic ? `<div class="auth-oauth-preview"><img src="${esc(googlePic)}" alt=""><div><strong>${esc(meta.full_name || emailVal)}</strong><span class="meta">Signed in with Google</span></div></div>` : ""}
        <div class="record-notice">
          <span class="record-shield" aria-hidden="true">${icon("shield", 18)}</span>
          <div>
            <p>Confirm your name and privacy consent once so Luzzu can save your progress and charts.</p>
          </div>
        </div>
        <div class="record-row-2">
          <div class="record-field">
            <label class="field-label" for="auth-first-name">First name</label>
            <input id="auth-first-name" name="first_name" class="record-input" value="${esc(firstVal)}" placeholder="e.g. Marija" maxlength="80" autocomplete="given-name" required>
          </div>
          <div class="record-field">
            <label class="field-label" for="auth-last-name">Last name</label>
            <input id="auth-last-name" name="last_name" class="record-input" value="${esc(lastVal)}" placeholder="e.g. Borg" maxlength="80" autocomplete="family-name" required>
          </div>
        </div>
        <div class="record-field">
          <label class="field-label" for="auth-email">Email</label>
          <input id="auth-email" name="email" class="record-input" type="email" value="${esc(emailVal)}" placeholder="you@example.com" maxlength="120" ${state.pendingOAuthUser.email ? "readonly" : ""} required>
        </div>
        <label class="consent">
          <input name="gdpr" type="checkbox" value="yes"${draft.gdpr ? " checked" : ""}>
          <span>I agree. Keep my name, email, and scores only to track my progress.</span>
        </label>
        ${authMessageHtml()}
        <div class="actions">
          <button class="btn btn-primary" type="submit" ${busy ? "disabled" : ""}>Finish sign-in</button>
          <button class="btn" type="button" data-action="sign-out" ${busy ? "disabled" : ""}>Cancel</button>
        </div>
      </form>`;
  }

  if (mode === "reset-password") {
    return `
      <form data-action="auth-update-password" autocomplete="on" novalidate>
        <p class="signup-modal-lede">Choose a new password for your Luzzu account.</p>
        <div class="record-field">
          <label class="field-label" for="auth-new-password">New password</label>
          <div class="pw-wrap">
            <input id="auth-new-password" name="password" class="record-input" type="${pwType}" placeholder="At least 6 characters" minlength="6" maxlength="128" autocomplete="new-password" required>
            ${pwToggle}
          </div>
        </div>
        <div class="record-field">
          <label class="field-label" for="auth-confirm-password">Confirm new password</label>
          <div class="pw-wrap">
            <input id="auth-confirm-password" name="confirm_password" class="record-input" type="${pwType}" placeholder="Repeat your new password" minlength="6" maxlength="128" autocomplete="new-password" required>
            ${pwToggle}
          </div>
        </div>
        ${authMessageHtml()}
        <div class="actions">
          <button class="btn btn-primary" type="submit" ${busy ? "disabled" : ""}>Update password</button>
          <button class="btn" type="button" data-action="close-signup" ${busy ? "disabled" : ""}>Cancel</button>
        </div>
      </form>`;
  }

  if (mode === "mfa-verify") {
    return `
      <form data-action="auth-mfa-verify" autocomplete="one-time-code" novalidate>
        <p class="signup-modal-lede">Enter the 6-digit verification code from your authenticator app to finish signing in.</p>
        <div class="record-field">
          <label class="field-label" for="auth-mfa-code">6-digit code</label>
          <input id="auth-mfa-code" name="code" class="record-input mfa-code-input" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="123456" autocomplete="one-time-code" required>
        </div>
        ${authMessageHtml()}
        <div class="actions">
          <button class="btn btn-primary" type="submit" ${busy ? "disabled" : ""}>Verify &amp; sign in</button>
          <button class="btn" type="button" data-action="sign-out" ${busy ? "disabled" : ""}>Cancel</button>
        </div>
      </form>`;
  }

  if (mode === "delete-account" && state.account) {
    return `
      <form data-action="auth-delete-account" novalidate>
        <div class="record-notice is-warn-box">
          <span class="record-shield" aria-hidden="true">${icon("trash", 18)}</span>
          <div>
            <p>Deleting your account (<strong>${esc(state.account.email)}</strong>) removes it from the active learner list and creates a private <strong>archive snapshot</strong> of your profile and scores.</p>
            <p class="meta">You will be signed out immediately. Local progress saved in this browser stays untouched unless you clear it.</p>
          </div>
        </div>
        <div class="record-field">
          <label class="field-label" for="delete-reason">Reason for leaving (optional)</label>
          <select id="delete-reason" name="reason" class="record-input">
            <option value="user_requested">Prefer not to say</option>
            <option value="finished_course">Finished the Maltese course</option>
            <option value="switching_account">Switching to a different email</option>
            <option value="privacy_request">Privacy / data cleanup</option>
            <option value="other">Other</option>
          </select>
        </div>
        <label class="consent">
          <input name="confirm_delete" type="checkbox" value="yes">
          <span>I understand my active account will be archived and I will be signed out.</span>
        </label>
        ${authMessageHtml()}
        <div class="actions">
          <button class="btn set-danger-btn is-solid" type="submit" ${busy ? "disabled" : ""}>Delete &amp; archive account</button>
          <button class="btn" type="button" data-action="close-signup" ${busy ? "disabled" : ""}>Keep my account</button>
        </div>
      </form>`;
  }

  if (mode === "forgot") {
    const sent = state.authMessage?.tone === "ok";
    return `
      <form data-action="auth-forgot" autocomplete="on" novalidate>
        <p class="signup-modal-lede">Enter the email address on your Luzzu account and we'll send you a link to set a new password.</p>
        <div class="record-field">
          <label class="field-label" for="auth-reset-email">Email</label>
          <input id="auth-reset-email" name="email" class="record-input" type="email" value="${esc(draft.email)}" placeholder="you@example.com" maxlength="120" autocomplete="email" required>
        </div>
        ${turnstileSlotHtml()}
        ${authMessageHtml()}
        ${sent ? `<p class="meta" style="margin-top:0.55rem;">Didn't see it? Check your Spam or Junk folder, then click the link inside to choose a new password.</p>` : ""}
        <div class="actions">
          <button class="btn btn-primary" type="submit" ${busy ? "disabled" : ""}>${sent ? "Send link again" : "Send reset link"}</button>
          <button class="btn" type="button" data-action="auth-tab" data-mode="signin" ${busy ? "disabled" : ""}>Back to sign in</button>
        </div>
      </form>`;
  }

  const tabs = `
    <div class="auth-mode-tabs" role="tablist" aria-label="Account mode">
      <button type="button" class="auth-mode-tab${mode === "signin" ? " is-active" : ""}" role="tab" aria-selected="${mode === "signin" ? "true" : "false"}" data-action="auth-tab" data-mode="signin" ${busy ? "disabled" : ""}>Sign in</button>
      <button type="button" class="auth-mode-tab${mode === "signup" ? " is-active" : ""}" role="tab" aria-selected="${mode === "signup" ? "true" : "false"}" data-action="auth-tab" data-mode="signup" ${busy ? "disabled" : ""}>Sign up</button>
    </div>`;

  if (mode === "signin") {
    return `
      ${tabs}
      <form data-action="auth-signin" autocomplete="on" novalidate>
        <div class="record-field">
          <label class="field-label" for="auth-email">Email</label>
          <input id="auth-email" name="email" class="record-input" type="email" value="${esc(draft.email)}" placeholder="you@example.com" maxlength="120" autocomplete="email" required>
        </div>
        <div class="record-field">
          <div class="auth-label-row">
            <label class="field-label" for="auth-password">Password</label>
            <button type="button" class="auth-text-link" data-action="auth-tab" data-mode="forgot">Forgot password?</button>
          </div>
          <div class="pw-wrap">
            <input id="auth-password" name="password" class="record-input" type="${pwType}" placeholder="Your password" minlength="6" maxlength="128" autocomplete="current-password" required>
            ${pwToggle}
          </div>
        </div>
        ${turnstileSlotHtml()}
        ${authMessageHtml()}
        <button class="btn btn-primary auth-submit-full" type="submit" ${busy ? "disabled" : ""}>Sign in</button>
      </form>
      ${googleButtonHtml("Continue with Google")}
      <p class="auth-switch-foot">New to Luzzu? <button type="button" class="auth-text-link" data-action="auth-tab" data-mode="signup">Create an account</button></p>`;
  }

  return `
    ${tabs}
    <p class="signup-modal-lede">If you want to keep track of your progress throughout the course of your learning, sign up.</p>
    <form data-action="record-progress" autocomplete="on" novalidate>
      <div class="record-row-2">
        <div class="record-field">
          <label class="field-label" for="first-name">First name</label>
          <input id="first-name" name="first_name" class="record-input" value="${esc(draft.firstName)}" placeholder="e.g. Marija" maxlength="80" autocomplete="given-name" required>
        </div>
        <div class="record-field">
          <label class="field-label" for="last-name">Last name</label>
          <input id="last-name" name="last_name" class="record-input" value="${esc(draft.lastName)}" placeholder="e.g. Borg" maxlength="80" autocomplete="family-name" required>
        </div>
      </div>
      <div class="record-field">
        <label class="field-label" for="record-email">Email</label>
        <input id="record-email" name="email" class="record-input" type="email" value="${esc(draft.email)}" placeholder="you@example.com" maxlength="120" autocomplete="email" required>
      </div>
      <div class="record-field">
        <label class="field-label" for="record-password">Password</label>
        <div class="pw-wrap">
          <input id="record-password" name="password" class="record-input" type="${pwType}" placeholder="At least 8 characters" minlength="8" maxlength="128" autocomplete="new-password" required>
          ${pwToggle}
        </div>
      </div>
      <label class="consent">
        <input name="gdpr" type="checkbox" value="yes"${draft.gdpr ? " checked" : ""}>
        <span>I agree. Keep my name, email, and scores only to track my progress (never shared or used for marketing).</span>
      </label>
      ${turnstileSlotHtml()}
      ${authMessageHtml()}
      <button class="btn btn-primary auth-submit-full" type="submit" ${busy ? "disabled" : ""}>Create account</button>
    </form>
    ${googleButtonHtml("Continue with Google")}
    <p class="auth-switch-foot">Already have an account? <button type="button" class="auth-text-link" data-action="auth-tab" data-mode="signin">Sign in</button></p>`;
}

function turnstileSlotHtml() {
  if (!String(state.config?.turnstileSiteKey || "").trim()) return "";
  return `<div id="auth-turnstile" class="turnstile-slot"></div>`;
}

function authModalMeta() {
  const mode = state.authMode || "signin";
  const titles = {
    signin: ["Welcome back", "Sign in to Luzzu"],
    signup: ["Track your progress", "Create your account"],
    "confirm-email": ["One last step", "Confirm your email"],
    forgot: ["Account recovery", "Reset your password"],
    "complete-oauth": ["Almost there", "Complete your profile"],
    "reset-password": ["Account recovery", "Set a new password"],
    "mfa-verify": ["Two-step verification", "Enter authenticator code"],
    "delete-account": ["Archive & delete", "Delete your account?"],
  };
  return titles[mode] || titles.signin;
}

function signupModalHtml() {
  const allowWhileSignedIn = state.authMode === "reset-password" || state.authMode === "delete-account";
  if (!state.signupOpen || !cloudConfig() || (state.account && !allowWhileSignedIn)) return "";
  const [kicker, heading] = authModalMeta();
  return `
    <div class="signup-modal-backdrop" data-action="close-signup-backdrop" role="dialog" aria-modal="true" aria-labelledby="signup-modal-title">
      <div class="signup-modal">
        <div class="signup-modal-head">
          <div id="signup-modal-head-text">
            <p class="kicker">${esc(kicker)}</p>
            <h2 id="signup-modal-title" class="record-title">${esc(heading)}</h2>
          </div>
          <button type="button" class="signup-modal-close" data-action="close-signup" aria-label="Close" ${state.authBusy ? "disabled" : ""}>${icon("x", 18)}</button>
        </div>
        <div class="signup-modal-scroll">
          <div id="signup-modal-body">${authPanelBodyHtml()}</div>
        </div>
        <div id="signup-modal-loader">${authLoaderHtml()}</div>
      </div>
    </div>`;
}

function shell(main) {
  const view = state.route.view || "home";
  return `
    <div class="dash-frame">
      ${dashLeftNavHtml(view)}
      <main class="dash-main">${signupBannerHtml()}${main}</main>
      ${dashRightSidebarHtml()}
    </div>
    <div id="signup-modal-host">${signupModalHtml()}</div>
    <div id="luzzu-toast-host" aria-live="polite">${state.toast ? `<div class="luzzu-toast" role="status">${icon("check", 15)}<span>${esc(state.toast)}</span></div>` : ""}</div>
    <button type="button" id="scroll-top-btn" class="scroll-top-btn" data-action="scroll-top" aria-label="Scroll to top" hidden>
      ${icon("arrowUp", 18)}
    </button>`;
}

function navHtml() {
  const view = state.route.view;
  const current = view === "lesson" || view === "home" ? "home" : view;
  const items = [
    ["#/", "home", "Lessons"],
    ["#/reference", "reference", "Reference"],
    ["#/progress", "progress", "Progress"],
  ];
  return `<nav class="nav" aria-label="Main">${items.map(([href, id, label]) => `
    <a href="${href}"${current === id ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
}

function loadingBlock(title) {
  return shell(`
    <div class="app-loader-box" role="status" aria-live="polite">
      <span class="spinner is-lg" aria-hidden="true"></span>
      <div>
        <p class="kicker">Please wait</p>
        <p class="lede" style="margin:0.15rem 0 0;">${esc(title)}</p>
      </div>
    </div>`);
}

function homeHtml() {
  const lessons = state.index?.lessons || [];
  const firstCurrentId = lessons.find((l) => {
    if (l.status !== "active") return false;
    return lessonProgressPercent(loadStore().lessons[String(l.id)]) < 100;
  })?.id;

  const cards = lessons.map((lesson) => {
    const { kicker, heading } = splitTitle(lesson.title, lesson.id);
    const num = String(lesson.id).padStart(2, "0");
    if (lesson.status !== "active") {
      return `
        <article class="dash-card is-soon" data-lesson-title="${esc(heading.toLowerCase())}" aria-disabled="true">
          <div class="dash-card-top">
            <span class="dash-num-badge is-locked" aria-hidden="true">${num}</span>
            <span class="dash-status is-locked">Coming soon</span>
          </div>
          <h3 class="dash-card-title">${esc(heading)}</h3>
          <p class="meta">Next lesson coming soon — stay tuned!</p>
          <div class="dash-card-foot">
            <span class="meta">${esc(kicker)}</span>
            <span class="meta">Coming soon</span>
          </div>
        </article>`;
    }
    const entry = loadStore().lessons[String(lesson.id)];
    const pct = lessonProgressPercent(entry);
    const isDone = pct === 100;
    const isCurrent = lesson.id === firstCurrentId;
    const tone = `luzzu-tone-${(lesson.id - 1) % 4}`;
    const startTab = !entry?.learnDone ? "guide" : "cards";

    let cardClass = `dash-card ${tone}`;
    let statusLabel = pct > 0 ? "In progress" : (entry?.learnDone ? "Lesson read" : "Ready");
    let statusClass = "is-ready";
    let badgeClass = "is-ready";
    let actionHtml = `<span class="dash-foot-link">${pct > 0 || entry?.learnDone ? "Continue" : "Learn"} ${icon("arrowRight", 14)}</span>`;

    if (isDone) {
      cardClass = "dash-card is-done";
      statusLabel = "Completed";
      statusClass = "is-done";
      badgeClass = "is-done";
      actionHtml = `<span class="dash-foot-link">Review ${icon("arrowRight", 14)}</span>`;
    } else if (isCurrent) {
      cardClass = "dash-card is-current";
      statusLabel = "Up next";
      statusClass = "is-current";
      badgeClass = "is-current";
      actionHtml = `<span class="dash-start-pill">${entry?.learnDone ? "Practice" : "Start learning"} ${icon("arrowRight", 14)}</span>`;
    }

    return `
      <a class="${cardClass}" href="#/lesson/${lesson.id}/${startTab}" data-lesson-title="${esc(heading.toLowerCase())}">
        <div class="dash-card-top">
          <span class="dash-num-badge ${badgeClass}" aria-hidden="true">${isDone ? icon("check", 16) : num}</span>
          <span class="dash-status ${statusClass}">${statusLabel}</span>
        </div>
        <h3 class="dash-card-title">${esc(heading)}</h3>
        <p class="meta">${esc(progressLine(lesson.id))}</p>
        <div class="dash-card-foot">
          <span class="dash-foot-label">${esc(kicker)}</span>
          ${actionHtml}
        </div>
      </a>`;
  }).join("");

  const activeLessons = lessons.filter((l) => l.status === "active");

  const mistakes = loadGamify().mistakes;
  const mistakeBanner = mistakes.length
    ? `<a class="mistake-banner" href="#/mistakes">
        <div class="mistake-banner-left">
          ${mascotHtml("merill", "is-sm")}
          <div>
            <strong>Mistake Vault · ${mistakes.length} ${mistakes.length === 1 ? "item" : "items"}</strong>
            <p class="meta">Merill saved your missed questions — clear them for 2× XP (+10 XP each).</p>
          </div>
        </div>
        <span class="dash-start-pill">Review ${icon("arrowRight", 14)}</span>
      </a>`
    : "";

  const gameSum = window.LuzzuGames?.summary ? window.LuzzuGames.summary() : { cleared: 0, totalLevels: 22, totalStages: 66, next: { level: 1, stage: 1, title: "First Greetings" } };
  const playBanner = `
    <a class="play-banner" href="#/play">
      <div class="play-banner-left">
        ${mascotHtml("zuzu", "is-sm")}
        <div>
          <span class="play-banner-kicker">${icon("gamepad", 13)} Island Arcade · ${gameSum.totalLevels} Levels (${gameSum.totalStages} Stages)</span>
          <strong>Play Maltese Games · Level ${gameSum.next.level} Stage ${gameSum.next.stage}</strong>
          <p class="meta">Chat sentence builders, drag-and-cancel pairs, body anatomy labeling &amp; Malta place matches · ${gameSum.cleared}/${gameSum.totalStages} cleared</p>
        </div>
      </div>
      <span class="play-banner-cta">Play Now ${icon("arrowRight", 14)}</span>
    </a>`;

  return shell(`
    <div class="page-head">
      <div>
        <p class="kicker">Merħba · Welcome</p>
        <h1 class="page-title">Dashboard</h1>
      </div>
      <label class="dash-search-wrap">
        ${icon("search", 16)}
        <input id="dash-search" class="dash-search" type="search" placeholder="Search lessons" aria-label="Search lessons">
      </label>
    </div>
    <section class="dash-hero-grid" aria-label="Quick start and continue learning">
      <div class="dash-hero">${previewWidgetHtml()}</div>
      ${continueCardHtml(lessons)}
    </section>
    ${playBanner}
    ${mistakeBanner}
    <div class="dash-section-head">
      <h2 class="section-title">All lessons</h2>
      <span class="meta">${activeLessons.length} active</span>
    </div>
    <div class="dash-grid">${cards || `<p class="lede">No lessons are listed yet.</p>`}</div>`);
}

function lessonProgressPercent(entry) {
  if (!entry || !entry.sections) return 0;
  const keys = ["mcq", "blanks", "reading", "translate", "revision"];
  const done = keys.filter((k) => entry.sections[k]).length;
  return Math.round((done / keys.length) * 100);
}

function continueCardHtml(lessons) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("ilmalti.lastVisited") || "null"); } catch {}
  const active = (lessons || []).filter((l) => l.status === "active");
  const matched = saved ? active.find((l) => Number(l.id) === Number(saved.id)) : null;
  const target = matched || active[0];
  if (!target) return "";
  const { kicker, heading } = splitTitle(target.title, target.id);
  const entry = loadStore().lessons[String(target.id)];
  const pct = lessonProgressPercent(entry);
  const section = matched && saved?.section ? saved.section : (pct === 0 && Number(target.id) >= 4 ? "guide" : "cards");
  const sectionName = SECTION_LABEL[section] || "Cards";
  const label = matched ? "Just visited · Continue" : "Start your voyage";

  return `
    <article class="continue-card">
      <div class="continue-head">
        <div>
          <p class="kicker">${esc(label)}</p>
          <h2 class="continue-title">${esc(heading)}</h2>
          <p class="continue-sub">${esc(kicker)} · ${esc(sectionName)} · ${pct}% complete</p>
        </div>
        ${mascotHtml("ganni", "is-md")}
      </div>
      <p class="continue-cheer">Ġanni says: “Merħba! Ready to keep sailing?”</p>
      <div class="preview-actions">
        <a class="btn btn-continue" href="#/lesson/${target.id}/${esc(section)}">Continue ${icon("arrowRight", 15)}</a>
      </div>
    </article>`;
}

function previewWidgetHtml() {
  const p = state.preview;
  if (p.dismissed) {
    return `
      <section class="preview-widget is-complete" aria-label="60-second Maltese preview">
        <div class="continue-head">
          <div>
            <p class="kicker">60-second preview</p>
            <h2 class="preview-done-title">Klara is cheering you on!</h2>
            <p class="meta">Want a quick warm-up with 3 essential phrases?</p>
          </div>
          ${mascotHtml("klara", "is-md")}
        </div>
        <div class="preview-actions">
          <button type="button" class="btn btn-primary" data-action="preview-reopen">Replay 3 phrases</button>
        </div>
      </section>`;
  }
  if (p.completed) {
    return `
      <section class="preview-widget is-complete" aria-label="60-second Maltese preview">
        <div class="preview-top">
          <p class="kicker">60-second preview · Complete</p>
          <button type="button" class="preview-dismiss" data-action="preview-dismiss" aria-label="Dismiss preview">${icon("x", 16)}</button>
        </div>
        <div class="continue-head">
          <div>
            <h2 class="preview-done-title">Prosit! You learned 3 Maltese phrases.</h2>
            <p class="meta">Save your progress or jump straight into Lesson 1.</p>
          </div>
          ${mascotHtml("klara", "is-md")}
        </div>
        <div class="preview-actions">
          <a class="btn btn-primary" href="#/progress">Save your progress</a>
          <a class="btn" href="#/lesson/1/cards">Start Lesson 1</a>
        </div>
      </section>`;
  }
  const card = PREVIEW_CARDS[p.index] || PREVIEW_CARDS[0];
  const dots = PREVIEW_CARDS.map((_, i) =>
    `<span class="preview-dot${i === p.index ? " is-active" : i < p.index ? " is-done" : ""}"></span>`
  ).join("");
  return `
    <section class="preview-widget" aria-label="60-second Maltese preview">
      <div class="preview-top">
        <p class="kicker">60-second preview · Card ${p.index + 1} of ${PREVIEW_CARDS.length}</p>
        <div class="preview-dots" aria-hidden="true">${dots}</div>
      </div>
      <div class="preview-with-mascot">
        <button type="button" class="preview-card${p.flipped ? " is-flipped" : ""}" data-action="preview-flip" aria-pressed="${p.flipped ? "true" : "false"}">
          <span class="preview-mt" lang="mt">${esc(card.mt)}</span>
          ${p.flipped
            ? `<span class="preview-en">${esc(card.en)}</span><span class="preview-note">${esc(card.note)}</span>`
            : `<span class="preview-tap">Tap to reveal meaning</span>`}
        </button>
        ${mascotHtml("klara", "is-md")}
      </div>
      <div class="preview-actions">
        <button type="button" class="btn btn-primary" data-action="preview-next">${p.index + 1 < PREVIEW_CARDS.length ? "Next phrase" : "Finish preview"}</button>
      </div>
    </section>`;
}

function referenceHomeStrip() {
  const topics = state.reference?.topics || [];
  if (!topics.length) return "";
  const cards = topics.map((topic) => `
    <a class="ref-link" href="#/reference/${esc(topic.id)}">
      <span class="ref-link-title">${esc(topic.title)}</span>
      <span class="meta">${esc(topic.blurb || "")}</span>
    </a>`).join("");
  return `
    <p class="list-label">Reference</p>
    <div class="ref-links">${cards}</div>`;
}

function progressLine(id) {
  const entry = loadStore().lessons[String(id)];
  if (!hasProgress(entry)) return "Not started";
  const parts = ["mcq", "blanks", "reading", "translate", "revision"].flatMap((key) => {
    const row = entry.sections?.[key];
    return row ? [`${SECTION_LABEL[key]} ${row.bestStars}/3`] : [];
  });
  if (parts.length) return parts.join(" · ");
  const left = entry.weak?.length || 0;
  return left ? `Cards · ${learningLabel(left)}` : "Cards reviewed";
}

function progressHtml() {
  const store = loadStore();
  const metas = new Map((state.index?.lessons || []).map((lesson) => [String(lesson.id), lesson]));
  const ids = [...new Set([...metas.keys(), ...Object.keys(store.lessons || {})])]
    .filter((id) => hasProgress(store.lessons[id]))
    .sort((a, b) => Number(a) - Number(b));

  const blocks = ids.map((id) => scoreBlock(id, store.lessons[id], metas.get(id))).join("");
  const empty = `
    <p class="lede">Nothing saved yet. Finish a section, or mark a card, and it will appear here.</p>`;

  return shell(`
    <p class="kicker">This browser</p>
    <h1>Progress</h1>
    <p class="lede">Kept on this device. A later try never replaces a better score. 1 star at 60%, 2 at 80%, 3 at 100%.</p>
    ${progressVisualsHtml(store, metas)}
    ${recordStatusHtml()}
    ${ids.length ? `<div class="score-groups">${blocks}</div>` : empty}
    ${progressRecordForm()}`);
}

function progressVisualsHtml(store, metas) {
  const activeLessons = [...metas.values()].filter((m) => m.status === "active");
  if (!activeLessons.length) return "";
  const sectionKeys = ["mcq", "blanks", "reading", "translate", "revision"];
  const skillTotals = Object.fromEntries(sectionKeys.map((k) => [k, { sum: 0, count: 0 }]));
  let totalSections = 0;
  let doneSections = 0;
  let totalStars = 0;
  let maxStars = 0;

  const tierClass = (pct) => (pct >= 100 ? "is-emerald" : pct >= 60 ? "is-ochre" : pct > 0 ? "is-azure" : "");

  const lessonBars = activeLessons.map((meta) => {
    const entry = store.lessons?.[String(meta.id)];
    const { heading } = splitTitle(meta.title, meta.id);
    let done = 0;
    let sumPct = 0;
    sectionKeys.forEach((k) => {
      totalSections += 1;
      maxStars += 3;
      const row = entry?.sections?.[k];
      if (row) {
        done += 1;
        doneSections += 1;
        totalStars += row.bestStars || 0;
        sumPct += row.bestPercent || 0;
        skillTotals[k].sum += row.bestPercent || 0;
        skillTotals[k].count += 1;
      }
    });
    const pct = Math.round((done / sectionKeys.length) * 100);
    const avg = done ? Math.round(sumPct / done) : 0;
    const cls = tierClass(pct);
    return `
      <div class="prog-bar-row">
        <div class="prog-bar-head">
          <span>${esc(heading)}</span>
          <span class="meta">${pct === 100 ? '<span class="prog-mastered">Mastered</span> ' : ""}${pct}% done${done ? ` · ${avg}% avg` : ""}</span>
        </div>
        <div class="dash-bar ${cls}"><span style="width:${pct}%"></span></div>
      </div>`;
  }).join("");

  const skillBars = sectionKeys.map((k) => {
    const s = skillTotals[k];
    const avg = s.count ? Math.round(s.sum / s.count) : 0;
    const cls = tierClass(avg);
    return `
      <div class="prog-bar-row">
        <div class="prog-bar-head">
          <span>${esc(SECTION_LABEL[k])}</span>
          <span class="meta">${s.count ? `${avg}% avg (${s.count})` : "No tries yet"}</span>
        </div>
        <div class="dash-bar ${cls}"><span style="width:${avg}%"></span></div>
      </div>`;
  }).join("");

  const g = loadGamify();
  const ranks = [
    { name: "Passiġġier", xp: 0 },
    { name: "Baħri", xp: 100 },
    { name: "Kaptan", xp: 300 },
    { name: "Esploratur", xp: 600 },
    { name: "Imgħallem", xp: 1000 },
  ];
  const nextRank = ranks.find((r) => r.xp > g.totalXp);
  const rankTrack = ranks.map((r) => {
    const reached = g.totalXp >= r.xp;
    return `<div class="rank-step${reached ? " is-reached" : ""}">
      <span class="rank-dot">${reached ? icon("check", 12) : ""}</span>
      <span class="rank-name">${esc(r.name)}</span>
      <span class="meta">${r.xp} XP</span>
    </div>`;
  }).join("");

  const goal = dailyGoalXp();
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const weekStrip = Array.from({ length: 7 }, (_, offset) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - offset));
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const xp = Number(g.history?.[iso]) || 0;
    const hitGoal = xp >= goal;
    return `<div class="week-day${hitGoal ? " is-goal" : xp > 0 ? " is-active" : ""}">
      <span class="week-label">${dayNames[d.getDay()]}</span>
      <span class="week-pill">${xp > 0 ? `${xp}` : "—"}</span>
    </div>`;
  }).join("");

  const overallPct = totalSections ? Math.round((doneSections / totalSections) * 100) : 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c - (overallPct / 100) * c;

  return `
    <div class="prog-visuals">
      <div class="prog-stat-card prog-ring-card">
        <svg class="prog-ring" width="84" height="84" viewBox="0 0 84 84" aria-hidden="true">
          <circle cx="42" cy="42" r="${r}" fill="none" stroke="#f1f3f5" stroke-width="8"/>
          <circle cx="42" cy="42" r="${r}" fill="none" stroke="#cf142b" stroke-width="8"
            stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
            stroke-linecap="round" transform="rotate(-90 42 42)"/>
          <text x="42" y="47" text-anchor="middle" class="prog-ring-text">${overallPct}%</text>
        </svg>
        <div>
          <p class="kicker">Overall</p>
          <p class="prog-stat-num">${doneSections} / ${totalSections}</p>
          <p class="meta">Sections completed</p>
        </div>
      </div>
      <div class="prog-stat-card">
        <p class="kicker">Stars Earned</p>
        <p class="prog-stat-num">${totalStars} <span class="prog-star">${icon("star", 20)}</span></p>
        <p class="meta">Out of ${maxStars} possible</p>
      </div>
    </div>

    <div class="dash-card prog-chart-card">
      <div class="dash-side-head">
        <h2 class="dash-card-title">Il-Vjaġġ tal-Luzzu · Voyage Ranks</h2>
        <span class="meta">${nextRank ? `${nextRank.xp - g.totalXp} XP to ${nextRank.name}` : "Top rank reached!"}</span>
      </div>
      <div class="rank-track">${rankTrack}</div>
    </div>

    <div class="dash-card prog-chart-card">
      <div class="dash-side-head">
        <h2 class="dash-card-title">7-Day Activity</h2>
        <span class="meta">Daily goal: ${goal} XP</span>
      </div>
      <div class="week-strip">${weekStrip}</div>
    </div>

    <div class="prog-two-col">
      <div class="dash-card prog-chart-card">
        <h2 class="dash-card-title">Lesson Completion</h2>
        <div class="prog-bars">${lessonBars}</div>
      </div>
      <div class="dash-card prog-chart-card">
        <h2 class="dash-card-title">Skill Balance</h2>
        <div class="prog-bars">${skillBars}</div>
      </div>
    </div>`;
}

function scoreBlock(id, entry, meta) {
  const title = meta?.title || `Lesson ${id}`;
  const { kicker, heading } = splitTitle(title, id);
  const num = String(id).padStart(2, "0");
  const rows = [];
  if (entry.cardsSeenAt || entry.weak?.length) {
    const left = entry.weak?.length || 0;
    const seen = entry.cardsSeenAt ? ` · ${formatDate(entry.cardsSeenAt)}` : "";
    const detail = left
      ? `${learningLabel(left)}${seen}`
      : `All known · ${formatDate(entry.cardsSeenAt)}`;
    const badge = left
      ? `<span class="score-pill is-ochre">${left} left</span>`
      : `<span class="score-pill is-emerald">Reviewed</span>`;
    rows.push(scoreRow("Cards", detail, "", badge));
  }
  ["mcq", "blanks", "reading", "translate", "revision"].forEach((key) => {
    const row = entry.sections?.[key];
    if (!row) return;
    const tries = row.attempts === 1 ? "1 try" : `${row.attempts} tries`;
    const last = row.lastPercent !== row.bestPercent ? ` · last ${row.lastPercent}%` : "";
    const pct = row.bestPercent || 0;
    const tone = pct >= 100 ? "is-emerald" : pct >= 80 ? "is-azure" : pct >= 60 ? "is-ochre" : "is-crimson";
    const badge = `<span class="score-pill ${tone}">${pct}%</span>`;
    rows.push(scoreRow(
      SECTION_LABEL[key],
      `${tries} · ${formatDate(row.bestAt)}${last}`,
      starsHtml(row.bestStars),
      badge,
    ));
  });
  return `
    <section class="score-block">
      <div class="score-block-head">
        <div class="score-block-id">
          <span class="score-num">${esc(num)}</span>
          <div>
            <p class="kicker">${esc(kicker)}</p>
            <h2 class="score-block-title">${esc(heading)}</h2>
          </div>
        </div>
        <a class="score-open-link" href="#/lesson/${esc(id)}/cards">Open ${icon("arrowRight", 13)}</a>
      </div>
      <ul class="score-list">${rows.join("")}</ul>
    </section>`;
}

function scoreRow(name, detail, stars, badge) {
  return `
    <li class="score-item">
      <div class="score-item-info">
        <p class="score-name">${esc(name)}</p>
        <p class="meta">${esc(detail)}</p>
      </div>
      <div class="score-fig">
        ${stars}
        ${badge}
      </div>
    </li>`;
}

function toPhonetic(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/għ/g, "")
    .replace(/ħ/g, "h")
    .replace(/ċ/g, "ch")
    .replace(/ġ/g, "j")
    .replace(/ż/g, "z")
    .replace(/x/g, "sh")
    .replace(/q/g, "'")
    .replace(/j/g, "y")
    .replace(/z/g, "ts");
}

function lessonHtml() {
  if (state.loadingLesson) return loadingBlock("Opening lesson");
  if (state.lessonError || !state.lesson) return missingLesson();
  const { kicker, heading } = splitTitle(state.lesson.title, state.lesson.lesson_id);
  return shell(`
    <div class="lesson-sticky">
    <div class="lesson-head">
      <div class="lesson-head-row">
        <div>
          <p class="kicker lesson-kicker">${esc(kicker)}</p>
          <h1>${esc(heading)}</h1>
        </div>
        <button type="button" class="phonetics-toggle" data-action="toggle-phonetics" aria-pressed="${state.showPhonetics ? "true" : "false"}">Aa / Phonetics</button>
      </div>
    </div>
    ${tabsHtml()}
    </div>
    ${sectionNoteHtml()}
    ${state.quiz?.finished ? resultsBlock() : practiceBlock()}`);
}

function missingLesson() {
  const copy = {
    soon: "It is marked coming soon.",
    file: "The lesson file could not be opened.",
    missing: "It is not on the list.",
  }[state.lessonError] || "It is not on the list.";
  return shell(`
    <a class="crumb" href="#/">Lessons</a>
    <p class="kicker">Lesson</p>
    <h1>This one is not open.</h1>
    <p class="lede">${esc(copy)}</p>
    <a class="btn btn-primary" href="#/">All lessons</a>`);
}

function tabsHtml() {
  const id = state.lesson.lesson_id;
  const allowed = allowedSections(state.lesson);
  const entry = loadStore().lessons?.[String(id)];
  const tabs = SECTIONS.filter((section) => allowed.includes(section.id)).map((section) => {
    const current = section.id === state.section ? ' aria-current="page"' : "";
    const doneDot = section.id === "guide" && entry?.learnDone
      ? `<span class="tab-done-check" aria-label="Completed">${icon("check", 12)}</span>`
      : "";
    return `<a class="tab${section.id === "guide" ? " is-learn-tab" : ""}" href="#/lesson/${id}/${section.id}"${current}><span>${section.label}</span>${doneDot}</a>`;
  }).join("");
  return `<nav class="tabs" aria-label="Lesson sections">${tabs}</nav>`;
}

function sectionNoteHtml() {
  const note = NOTES[state.section] || "";
  return (state.quiz?.finished || !note) ? "" : `<p class="section-note">${esc(note)}</p>`;
}

function practiceBlock() {
  if (state.section === "guide") return guideBlock();
  if (state.section === "cards") return cardsBlock();
  return quizBlock();
}

function guideTableHtml(sec) {
  if (!sec) return "";
  const rowsHtml = (sec.rows || []).map((row) => `
    <tr>
      ${row.map((cell, i) => `<td${i === 0 ? ' lang="mt" class="guide-lead-cell"' : ""}>${esc(cell)}</td>`).join("")}
    </tr>`).join("");
  const headHtml = sec.headers
    ? `<thead><tr>${sec.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>`
    : "";
  return `
    <div class="learn-table-block">
      <h3 class="learn-subhead">${esc(sec.title)}</h3>
      ${sec.summary ? `<p class="meta">${esc(sec.summary)}</p>` : ""}
      ${sec.rows ? `<div class="guide-table-wrap"><table class="guide-table">${headHtml}<tbody>${rowsHtml}</tbody></table></div>` : ""}
    </div>`;
}

function guideBlock() {
  const lesson = state.lesson;
  const id = lesson.lesson_id;
  const learn = lesson.learn || null;
  const guide = lesson.guide || {};
  const places = lesson.places || [];
  const entry = loadStore().lessons?.[String(id)];
  const isDone = Boolean(entry?.learnDone);

  if (!learn) {
    // Fallback for any future lesson with only legacy guide tables
    const sectionsHtml = (guide.sections || []).map((sec) => `<section class="dash-card guide-section">${guideTableHtml(sec)}</section>`).join("");
    return `<div class="guide-stack">${sectionsHtml}</div>`;
  }

  const renderPlaces = () => places.length
    ? `<div class="learn-places-block">
        <h3 class="learn-subhead" lang="mt">Postijiet ta' interess f'pajjiżna</h3>
        <div class="place-grid">
          ${places.map((pl) => `
            <article class="place-card">
              <img class="place-img" src="${esc(pl.image)}" alt="${esc(pl.name)}" loading="lazy">
              <div class="place-body">
                <h4 class="place-name" lang="mt">${esc(pl.name)}</h4>
                ${pl.english ? `<p class="meta">${esc(pl.english)}</p>` : ""}
              </div>
            </article>`).join("")}
        </div>
      </div>`
    : "";

  const welcomeSlideHtml = () => {
    const { heading } = splitTitle(lesson.title, id);
    const goalsHtml = (learn.goals || []).map((g) => `
      <li><span class="learn-goal-ico" aria-hidden="true">${icon("check", 13)}</span><span>${esc(g)}</span></li>`).join("");
    return `
      <section class="learn-card learn-hero-card">
        <div class="learn-hero-top">
          <div class="learn-hero-copy">
            <div class="learn-badges">
              <span class="learn-pill is-blue">${icon("bookOpen", 13)} Lesson ${id} Walkthrough</span>
              ${learn.readTime ? `<span class="learn-pill">${esc(learn.readTime)} read</span>` : ""}
              ${isDone ? `<span class="learn-pill is-green">${icon("check", 12)} Completed</span>` : ""}
            </div>
            <h2 class="learn-hero-title">${esc(heading)}</h2>
            <p class="learn-body">${esc(learn.welcome || "")}</p>
          </div>
          ${mascotHtml(learn.mascot || "ganni", "is-lg")}
        </div>
        ${goalsHtml ? `
          <div class="learn-goals-box">
            <p class="learn-goals-label">What you'll learn in this lesson</p>
            <ul class="learn-goals">${goalsHtml}</ul>
          </div>` : ""}
      </section>`;
  };

  const teachSlideHtml = (step) => {
    const patternsHtml = (step.patterns || []).length
      ? `<div class="learn-patterns">
          ${step.patterns.map((p) => {
            const ph = state.showPhonetics ? `<span class="learn-ph">${esc(toPhonetic(p.result))}</span>` : "";
            return `
              <div class="learn-pattern-card">
                <span class="learn-pattern-left">${esc(p.left)}</span>
                <strong class="learn-pattern-res" lang="mt">${esc(p.result)}</strong>
                ${ph}
                ${p.note ? `<span class="learn-pattern-note">${esc(p.note)}</span>` : ""}
              </div>`;
          }).join("")}
        </div>`
      : "";

    const phrasesHtml = (step.phrases || []).length
      ? `<div class="learn-phrases">
          ${step.phrases.map((ph) => {
            const phon = state.showPhonetics ? `<span class="learn-ph">${esc(toPhonetic(ph.mt))}</span>` : "";
            return `
              <div class="learn-phrase-card">
                <div class="learn-phrase-main">
                  <strong class="learn-phrase-mt" lang="mt">${esc(ph.mt)}</strong>
                  ${phon}
                  <span class="learn-phrase-en">${esc(ph.en)}</span>
                </div>
                ${ph.tip ? `<p class="learn-phrase-tip">${esc(ph.tip)}</p>` : ""}
              </div>`;
          }).join("")}
        </div>`
      : "";

    const tablesHtml = (step.guideSectionIndices || [])
      .map((idx) => guideTableHtml((guide.sections || [])[idx]))
      .join("");

    const tipHtml = step.tip
      ? `<div class="learn-tip-box"><strong>Coach Tip</strong><p>${esc(step.tip)}</p></div>`
      : "";

    return `
      <section class="learn-card">
        ${step.kicker ? `<p class="kicker learn-kicker">${esc(step.kicker)}</p>` : ""}
        <h2 class="learn-step-title">${esc(step.title)}</h2>
        ${step.body ? `<p class="learn-body">${esc(step.body)}</p>` : ""}
        ${patternsHtml}
        ${phrasesHtml}
        ${tipHtml}
        ${tablesHtml}
        ${step.showPlaces ? renderPlaces() : ""}
      </section>`;
  };

  const warmupSlideHtml = () => {
    const warmups = learn.warmup || [];
    const qsHtml = warmups.map((q, qi) => {
      const qKey = `${id}:${qi}`;
      const picked = state.warmupPicked[qKey];
      const answered = picked != null;
      const isRight = answered && picked === q.answer;
      const opts = (q.options || []).map((opt) => {
        let cls = "learn-warmup-opt";
        if (answered) {
          if (opt === q.answer) cls += " is-right";
          else if (opt === picked) cls += " is-try";
          else cls += " is-muted";
        }
        return `<button type="button" class="${cls}" data-action="learn-warmup" data-wkey="${esc(qKey)}" data-opt="${esc(opt)}">${esc(opt)}</button>`;
      }).join("");
      const fb = answered
        ? `<p class="learn-warmup-fb ${isRight ? "is-right" : "is-try"}">${isRight ? esc(q.explain) : `Close! The answer is <strong>${esc(q.answer)}</strong>. ${esc(q.explain)}`}</p>`
        : "";
      return `
        <div class="learn-warmup-q">
          <p class="learn-warmup-prompt">${qi + 1}. ${esc(q.prompt)}</p>
          <div class="learn-warmup-opts">${opts}</div>
          ${fb}
        </div>`;
    }).join("");

    return `
      <section class="learn-card">
        <p class="kicker learn-kicker">Zero-Pressure Warm-Up</p>
        <h2 class="learn-step-title">Quick Check Before You Practice</h2>
        <p class="learn-body">Try these two quick taps — unscored, just to lock in what you just learned.</p>
        <div class="learn-warmup-list">${qsHtml}</div>
      </section>
      <section class="learn-card learn-handoff">
        <div class="learn-handoff-top">
          ${mascotHtml("klara", "is-md")}
          <div>
            <p class="kicker">Prosit! Lesson complete</p>
            <h2 class="learn-step-title">Ready to practice Lesson ${id}?</h2>
            <p class="learn-body">Start with Flashcards to lock in the vocabulary, then breeze through Choices, Blanks, Reading, and Translation.${state.learnXpToast ? ' <strong class="learn-xp-tag">+10 XP earned!</strong>' : ""}</p>
          </div>
        </div>
        <div class="learn-handoff-actions">
          <button type="button" class="btn btn-primary" data-action="learn-finish" data-next="#/lesson/${id}/cards">
            <span>${isDone ? "Practice with Cards" : "Mark Learned (+10 XP) & Start Cards"}</span> ${icon("arrowRight", 15)}
          </button>
          <div class="learn-quick-jumps">
            <a class="learn-jump-link" href="#/lesson/${id}/mcq">Choices</a>
            <a class="learn-jump-link" href="#/lesson/${id}/blanks">Blanks</a>
            <a class="learn-jump-link" href="#/lesson/${id}/reading">Reading</a>
            <a class="learn-jump-link" href="#/lesson/${id}/translate">Translation</a>
          </div>
        </div>
      </section>`;
  };

  const slides = [
    { label: "Intro", html: welcomeSlideHtml() },
    ...(learn.steps || []).map((s, i) => ({ label: `Part ${i + 1}`, html: teachSlideHtml(s) })),
    { label: "Warm-Up", html: warmupSlideHtml() },
  ];

  const isAllMode = state.learnMode === "all";
  const stepIdx = Math.max(0, Math.min(slides.length - 1, state.learnStep || 0));
  const pct = Math.round(((stepIdx + 1) / slides.length) * 100);

  const modeSwitch = `
    <div class="learn-mode-switch" role="group" aria-label="Lesson view mode">
      <button type="button" class="learn-mode-btn${!isAllMode ? " is-active" : ""}" data-action="learn-mode" data-mode="steps" aria-pressed="${!isAllMode ? "true" : "false"}">Step-by-step</button>
      <button type="button" class="learn-mode-btn${isAllMode ? " is-active" : ""}" data-action="learn-mode" data-mode="all" aria-pressed="${isAllMode ? "true" : "false"}">Full lesson</button>
    </div>`;

  if (isAllMode) {
    return `
      <div class="learn-wrap">
        <div class="learn-topbar">
          <p class="kicker" style="margin:0;">Full Lesson · ${slides.length} parts</p>
          ${modeSwitch}
        </div>
        <div class="learn-all-stack">
          ${slides.map((s) => s.html).join("")}
        </div>
      </div>`;
  }

  const dots = slides.map((s, i) => `
    <button type="button" class="learn-step-pill${i === stepIdx ? " is-active" : ""}${i < stepIdx ? " is-seen" : ""}" data-action="learn-goto" data-step="${i}" aria-current="${i === stepIdx ? "step" : "false"}">
      ${esc(s.label)}
    </button>`).join("");

  const isFirst = stepIdx === 0;
  const isLast = stepIdx === slides.length - 1;

  const navDock = isLast
    ? `<div class="learn-dock dock">
        <button type="button" class="btn" data-action="learn-prev">← Back</button>
      </div>`
    : `<div class="learn-dock dock">
        ${isFirst ? `<span></span>` : `<button type="button" class="btn" data-action="learn-prev">← Back</button>`}
        <button type="button" class="btn btn-primary" data-action="learn-next" data-total="${slides.length}">
          <span>${isFirst ? "Start Lesson" : "Next"}</span> ${icon("arrowRight", 15)}
        </button>
      </div>`;

  return `
    <div class="learn-wrap">
      <div class="learn-topbar">
        <div class="learn-steps-nav" role="tablist" aria-label="Lesson steps">${dots}</div>
        ${modeSwitch}
      </div>
      <div class="dash-bar learn-progress-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
      <div class="learn-stage">${slides[stepIdx].html}</div>
      ${navDock}
    </div>`;
}

function faceControl() {
  const maltese = state.faceFirst !== "en";
  return `
    <div class="segment" role="group" aria-label="First side">
      <button type="button" data-action="face" data-face="mt" aria-pressed="${maltese ? "true" : "false"}">Maltese first</button>
      <button type="button" data-action="face" data-face="en" aria-pressed="${maltese ? "false" : "true"}">English first</button>
    </div>`;
}

function endCopy(count) {
  if (count === 0) return "You marked every word as known.";
  if (count === 1) return "1 word will lead the next pass.";
  return `${count} words will lead the next pass.`;
}

function cardsBlock() {
  const deck = state.deck || [];
  if (!deck.length) return `<p>This lesson has no words yet.</p>`;
  if (state.cardIndex >= deck.length) {
    const left = loadStore().lessons[String(state.lesson.lesson_id)]?.weak?.length || 0;
    return `
      ${faceControl()}
      <div class="dash-card card-done-box">
        <p class="kicker" id="card-status" tabindex="-1">Deck complete</p>
        <h2 class="end-title">Prosit! You finished the set.</h2>
        <p class="lede end-copy">${esc(endCopy(left))}</p>
        <div class="actions">
          <a class="btn btn-primary" href="#/lesson/${state.lesson.lesson_id}/mcq">Continue to Choices ${icon("arrowRight", 15)}</a>
          <button type="button" class="btn" data-action="retry">Practice cards again</button>
        </div>
      </div>`;
  }

  const card = deck[state.cardIndex];
  const weak = new Set(loadStore().lessons[String(state.lesson.lesson_id)]?.weak || []);
  const malteseFirst = state.faceFirst !== "en";
  const front = malteseFirst
    ? { label: "Maltese · Step 1: Recall", text: card.maltese, lang: "mt", image: card.image || "", foot: "Tap card to reveal" }
    : { label: "English · Step 1: Recall", text: card.english, lang: "en", image: card.image || "", foot: "Tap card to reveal" };
  const back = malteseFirst
    ? { label: "English · Step 2: Check", text: card.english, lang: "en", image: "", foot: "Rate yourself below" }
    : { label: "Maltese · Step 2: Check", text: card.maltese, lang: "mt", image: "", foot: "Rate yourself below" };

  const doneCount = state.cardIndex;
  const knownCount = state.deckKnown || 0;
  const learningCount = state.deckLearning || 0;
  const remainingCount = deck.length - doneCount;
  const pct = Math.round((doneCount / deck.length) * 100);

  return `
    <div class="card-topbar">
      ${faceControl()}
      <div class="card-pills">
        <span class="card-pill is-known">${knownCount} mastered</span>
        <span class="card-pill is-learning">${learningCount} practice</span>
        <span class="card-pill">${remainingCount} left</span>
      </div>
    </div>
    <div class="card-progress-wrap">
      <div class="q-top">
        <p class="kicker" id="card-status" tabindex="-1">Card ${state.cardIndex + 1} of ${deck.length}</p>
        ${weak.has(card.maltese) ? '<p class="aside is-revision">Review word</p>' : '<p class="aside">Tap card or press Space</p>'}
      </div>
      <div class="dash-bar"><span style="width:${pct}%"></span></div>
    </div>
    <div class="scene card-deck-stack${state.cardDealing ? " is-dealing-in" : ""}">
      <button type="button" class="flip${state.flipped ? " is-flipped" : ""}" data-action="flip" aria-pressed="${state.flipped ? "true" : "false"}">
        ${faceHtml(front, "front", state.flipped)}
        ${faceHtml(back, "back", !state.flipped)}
      </button>
    </div>
    ${letterSoundBarHtml(card.maltese)}
    <div class="card-dock dock${state.flipped ? " is-revealed" : ""}">
      <div class="card-step-1">
        <button type="button" class="btn btn-primary card-reveal-btn" data-action="flip">
          ${icon("rotate", 16)}<span>Reveal Answer</span>
        </button>
      </div>
      <div class="card-step-2 pair">
        <button type="button" class="btn card-btn-practice" data-action="still">
          <strong>Need practice</strong><span>Show again later</span>
        </button>
        <button type="button" class="btn card-btn-known" data-action="knew">
          <strong>Got it! +2 XP</strong><span>Mark as mastered</span>
        </button>
      </div>
    </div>`;
}

function faceHtml(side, place, hidden) {
  const content = side.lang === "mt" ? highlightMalteseChars(side.text) : esc(side.text);
  const letter = String(side.text || "").trim().charAt(0).toUpperCase();
  const photo = side.image
    ? `<img class="card-photo" src="${esc(side.image)}" alt="" loading="lazy">`
    : "";
  const phonetic = side.lang === "mt"
    ? `<span class="phonetic-hint${state.showPhonetics ? "" : " is-hidden"}" aria-hidden="${state.showPhonetics ? "false" : "true"}">${esc(toPhonetic(side.text))}</span>`
    : "";
  return `
    <span class="face ${place}" ${hidden ? 'aria-hidden="true"' : ""}>
      ${letter ? `<span class="card-watermark" aria-hidden="true">${esc(letter)}</span>` : ""}
      <span class="face-label">${esc(side.label)}</span>
      ${photo}
      <span class="word" lang="${side.lang}">${content}</span>
      ${phonetic}
      <span class="face-foot">${esc(side.foot || "Turn")}</span>
    </span>`;
}

function letterSoundBarHtml(malteseText) {
  const letters = extractTrickyLetters(malteseText);
  if (!letters.length) return `<div class="letter-sound-bar is-empty" aria-hidden="true"></div>`;
  const buttons = letters.map((letter) =>
    `<button type="button" class="letter-pill" data-action="letter-info" data-letter="${esc(letter)}" aria-expanded="false">${esc(letter)}</button>`
  ).join("");
  return `
    <div class="letter-sound-bar" role="group" aria-label="Letter and sound hints">
      <span class="letter-sound-label">Sounds:</span>
      ${buttons}
    </div>`;
}

function quizBlock() {
  const quiz = state.quiz;
  if (!quiz || !quiz.items.length) return `<p>Nothing in this section yet.</p>`;
  const item = quiz.items[quiz.index];
  const total = quiz.items.length;
  const done = quiz.index + (quiz.checked ? 1 : 0);
  const width = Math.round((done / total) * 100);
  const aside = item.fromLesson
    ? `<p class="aside is-revision">From Lesson ${esc(item.fromLesson)}</p>`
    : item.kicker ? `<p class="aside">${esc(item.kicker)}</p>` : "";

  return `
    ${directionControl()}
    ${state.section === "reading" ? passageHtml() : ""}
    <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="Section progress">
      <span style="width:${width}%"></span>
    </div>
    <div class="q-top">
      <p class="kicker">Question ${quiz.index + 1} of ${total}</p>
      ${aside}
    </div>
    ${item.kind === "choice" ? choiceHtml(item, quiz) : textHtml(item, quiz)}`;
}

const SPEAKER_LINE = /^\s*([A-ZÀ-ÿĊĠĦŻ][^:\n]{0,24}?):\s+(.+)$/u;
const WORD_TOKEN_RE = /[A-Za-zÀ-ÿĊċĠġĦħŻż]+(?:['’-][A-Za-zÀ-ÿĊċĠġĦħŻż]+)*['’]?/gu;
const MALTESE_PREFIXES = [
  ["għall-", "for the"],
  ["mill-", "from the"],
  ["lill-", "to the"],
  ["tal-", "of the"],
  ["tad-", "of the"],
  ["tar-", "of the"],
  ["tas-", "of the"],
  ["tat-", "of the"],
  ["tax-", "of the"],
  ["taż-", "of the"],
  ["taċ-", "of the"],
  ["fil-", "in the"],
  ["fid-", "in the"],
  ["fir-", "in the"],
  ["fis-", "in the"],
  ["fit-", "in the"],
  ["fix-", "in the"],
  ["fiż-", "in the"],
  ["fiċ-", "in the"],
  ["bil-", "with the"],
  ["bid-", "with the"],
  ["bir-", "with the"],
  ["bis-", "with the"],
  ["bit-", "with the"],
  ["bix-", "with the"],
  ["biż-", "with the"],
  ["mal-", "with the"],
  ["fl-", "in the"],
  ["bl-", "in/with"],
  ["il-", "the"],
  ["id-", "the"],
  ["in-", "the"],
  ["ir-", "the"],
  ["is-", "the"],
  ["it-", "the"],
  ["ix-", "the"],
  ["iż-", "the"],
  ["iċ-", "the"],
  ["l-", "the"],
  ["f'", "in"],
  ["b'", "with"],
  ["t'", "of"],
];

function lookupWord(rawToken) {
  const key = String(rawToken || "").toLowerCase().replace(/’/g, "'");
  if (!key) return "";
  const g = state.glossary || {};
  if (g[key]) return g[key];

  // Fallback to current lesson vocabulary
  const vocab = state.lesson?.vocabulary || [];
  const vHit = vocab.find((v) => normalize(v.maltese) === normalize(key));
  if (vHit?.english) return vHit.english;

  // Fallback by stripping Maltese hyphenated article/preposition prefix
  for (const [pref, gloss] of MALTESE_PREFIXES) {
    if (key.startsWith(pref) && key.length > pref.length + 1) {
      const rest = key.slice(pref.length);
      if (g[rest]) return `${gloss} ${g[rest]}`;
      const rHit = vocab.find((v) => normalize(v.maltese) === normalize(rest));
      if (rHit?.english) return `${gloss} ${rHit.english}`;
    }
  }
  return "";
}

function glossHtml(text) {
  const src = String(text || "");
  let out = "";
  let last = 0;
  WORD_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = WORD_TOKEN_RE.exec(src)) !== null) {
    if (m.index > last) out += esc(src.slice(last, m.index));
    const word = m[0];
    const meaning = lookupWord(word);
    if (meaning) {
      out += `<span class="gloss-word" tabindex="0" data-word="${esc(word)}" data-meaning="${esc(meaning)}">${esc(word)}</span>`;
    } else {
      out += esc(word);
    }
    last = m.index + word.length;
  }
  if (last < src.length) out += esc(src.slice(last));
  return out;
}

function hideWordTooltip() {
  document.getElementById("word-tooltip")?.remove();
  document.querySelectorAll(".gloss-word.is-active").forEach((el) => el.classList.remove("is-active"));
}

function showWordTooltip(el) {
  if (!el) return;
  const word = el.dataset.word || "";
  const meaning = el.dataset.meaning || "";
  if (!meaning) return;
  hideWordTooltip();
  el.classList.add("is-active");

  const tip = document.createElement("div");
  tip.id = "word-tooltip";
  tip.className = "word-tooltip";
  tip.setAttribute("role", "tooltip");
  const ph = state.showPhonetics ? `<span class="wt-phonetic">${esc(toPhonetic(word))}</span>` : "";
  tip.innerHTML = `<strong class="wt-word" lang="mt">${esc(word)}</strong><span class="wt-meaning">${esc(meaning)}</span>${ph}`;
  document.body.appendChild(tip);

  const rect = el.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const margin = 10;
  let left = rect.left + rect.width / 2 - tipRect.width / 2;
  left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));
  let top = rect.top - tipRect.height - 9;
  let below = false;
  if (top < margin) {
    top = rect.bottom + 9;
    below = true;
  }
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
  tip.classList.toggle("is-below", below);
}

function speakerAvatar(name, slot) {
  const key = String(name || "").toLowerCase();
  if (key.includes("david")) return "david";
  if (key.includes("mark")) return "mark";
  if (key.includes("marija")) return "marija";
  if (key.includes("rita")) return "rita";
  if (key.includes("wejter") || key.includes("tal-ħanut") || key.includes("bejjiegħ")) return "wejter";
  if (key.includes("xerrej") || key.includes("irmunkar")) return "xerrej";
  if (key.includes("caroline")) return "klara";
  if (key.includes("turista")) return "rita";
  if (key.includes("felix") || key.includes("raġel")) return "ganni";
  if (key.includes("librar")) return "mark";
  if (key.includes("kelliema") || key.includes("kelliem 2")) return "rita";
  if (key.includes("kelliem 1")) return "mark";
  if (key.includes("sewwieq")) return "david";
  const pool = ["david", "mark", "marija", "rita", "wejter", "xerrej"];
  return pool[slot % pool.length];
}

function passageHtml() {
  const passages = comprehensionPassages(state.lesson);
  const item = state.quiz?.items?.[state.quiz.index];
  const idx = item?.passageIndex ?? 0;
  const passage = passages[idx] || passages[0];
  const text = passage?.text || "";
  const textEn = passage?.text_en || "";
  const title = passage?.title ? ` · ${passage.title}` : "";
  const multi = passages.length > 1 ? ` ${idx + 1} of ${passages.length}` : "";
  const lines = text.split("\n").filter((l) => l.trim());
  const enLines = textEn ? textEn.split("\n").filter((l) => l.trim()) : [];
  const spoken = lines.filter((line) => SPEAKER_LINE.test(line));
  const baseKey = `${state.lesson?.lesson_id || 0}:${idx}`;

  const switcher = passages.length > 1
    ? `<div class="segment passage-switch" role="group" aria-label="Choose passage">${passages.map((p, i) => {
        const label = p.title ? `${i + 1}. ${p.title}` : `Passage ${i + 1}`;
        return `<button type="button" data-action="pick-passage" data-index="${i}" aria-pressed="${i === idx ? "true" : "false"}">${esc(label)}</button>`;
      }).join("")}</div>`
    : "";

  if (spoken.length < 2) {
    const pKey = `${baseKey}:prose`;
    const isEn = Boolean(textEn && state.readingEn[pKey]);
    const toggleBtn = textEn
      ? `<div class="passage-lang-switch" role="group" aria-label="Passage language">
          <button type="button" class="passage-lang-btn${!isEn ? " is-active" : ""}" data-action="toggle-passage-en" data-key="${esc(pKey)}" data-lang="mt" aria-pressed="${!isEn ? "true" : "false"}">Maltese</button>
          <button type="button" class="passage-lang-btn${isEn ? " is-active" : ""}" data-action="toggle-passage-en" data-key="${esc(pKey)}" data-lang="en" aria-pressed="${isEn ? "true" : "false"}">English</button>
        </div>`
      : "";
    const ph = !isEn && state.showPhonetics ? `<p class="dialogue-phonetic">${esc(toPhonetic(text))}</p>` : "";
    const bodyHtml = isEn ? esc(textEn) : glossHtml(text);
    const cue = !isEn ? `<p class="reading-gloss-cue">Hover or tap any Maltese word for its English meaning.</p>` : "";
    return `
      ${switcher}
      <div class="passage-head">
        <p class="kicker passage-label">Passage${esc(multi)}${esc(title)}</p>
        ${toggleBtn}
      </div>
      ${cue}
      <blockquote class="passage${isEn ? " is-english" : ""}" lang="${isEn ? "en" : "mt"}">${bodyHtml}</blockquote>${ph}`;
  }

  const speakers = [];
  const lineKeys = lines.map((_, i) => `${baseKey}:${i}`);
  const hasEn = enLines.length === lines.length;
  const allTranslated = hasEn && lineKeys.length > 0 && lineKeys.every((k) => Boolean(state.readingEn[k]));

  const rows = lines.map((line, lineIdx) => {
    const lineKey = lineKeys[lineIdx];
    const isEn = Boolean(hasEn && state.readingEn[lineKey]);
    const match = line.match(SPEAKER_LINE);
    const enRaw = hasEn ? enLines[lineIdx] : "";
    const enMatch = enRaw ? enRaw.match(SPEAKER_LINE) : null;

    if (!match) {
      const sceneEn = enMatch ? enMatch[2].trim() : enRaw.trim();
      const sceneBody = isEn ? esc(sceneEn) : glossHtml(line.trim());
      const sceneToggle = hasEn
        ? `<button type="button" class="scene-toggle${isEn ? " is-en" : ""}" data-action="toggle-bubble" data-key="${esc(lineKey)}" aria-pressed="${isEn ? "true" : "false"}" title="${isEn ? "Show Maltese" : "Translate to English"}">${icon("globe", 11)}<span>${isEn ? "MT" : "EN"}</span></button>`
        : "";
      return `<div class="dialogue-scene-row"><p class="dialogue-scene${isEn ? " is-english" : ""}" lang="${isEn ? "en" : "mt"}">${sceneBody}</p>${sceneToggle}</div>`;
    }

    const name = match[1].trim();
    if (!speakers.includes(name)) speakers.push(name);
    const slot = speakers.indexOf(name) % 4;
    const isRightSide = speakers.indexOf(name) % 2 === 1;
    const side = isRightSide ? " is-right" : "";
    const avatar = speakerAvatar(name, speakers.indexOf(name));
    const speechMt = match[2].trim();
    const speechEn = enMatch ? enMatch[2].trim() : enRaw.trim();
    const ph = !isEn && state.showPhonetics ? `<span class="dialogue-phonetic">${esc(toPhonetic(speechMt))}</span>` : "";
    const speechHtml = isEn ? esc(speechEn) : glossHtml(speechMt);
    const bubbleToggle = hasEn
      ? `<div class="bubble-foot">
          <button type="button" class="bubble-toggle${isEn ? " is-en" : ""}" data-action="toggle-bubble" data-key="${esc(lineKey)}" aria-pressed="${isEn ? "true" : "false"}">
            ${icon("globe", 12)}<span>${isEn ? "Maltese" : "English"}</span>
          </button>
        </div>`
      : "";

    return `
      <div class="dialogue-line speaker-${slot}${side}">
        <div class="dialogue-row">
          <img class="dialogue-avatar" src="assets/mascots/${avatar}.jpg" alt="" loading="lazy">
          <div class="dialogue-bubble-col">
            <span class="dialogue-speaker">${esc(name)}</span>
            <div class="dialogue-text${isEn ? " is-translated" : ""}" lang="${isEn ? "en" : "mt"}">
              <p class="dialogue-speech">${speechHtml}</p>
              ${ph}
              ${bubbleToggle}
            </div>
          </div>
        </div>
      </div>`;
  }).join("");

  const cast = speakers.map((name, i) => {
    const avatar = speakerAvatar(name, i);
    return `<span class="dialogue-chip speaker-${i % 4}"><img class="dialogue-chip-img" src="assets/mascots/${avatar}.jpg" alt="">${esc(name)}</span>`;
  }).join("");

  const translateAllBtn = hasEn
    ? `<button type="button" class="passage-all-btn${allTranslated ? " is-en" : ""}" data-action="toggle-all-bubbles" data-base="${esc(baseKey)}" data-count="${lines.length}" aria-pressed="${allTranslated ? "true" : "false"}">
        ${icon("globe", 13)}<span>${allTranslated ? "Show all Maltese" : "Translate all"}</span>
      </button>`
    : "";

  return `
    ${switcher}
    <div class="passage-head">
      <p class="kicker passage-label">Conversation${esc(multi)}${esc(title)}</p>
      <div class="passage-head-right">
        <div class="dialogue-cast" aria-label="Speakers">${cast}</div>
        ${translateAllBtn}
      </div>
    </div>
    <p class="reading-gloss-cue">Hover or tap any Maltese word for its meaning · Use the toggle inside each bubble to translate a line.</p>
    <div class="dialogue" lang="mt">${rows}</div>`;
}

function directionControl() {
  if (state.section !== "translate" || !state.quiz || state.quiz.index > 0 || state.quiz.checked) return "";
  const intoMaltese = state.direction !== "to-en";
  return `
    <div class="segment" role="group" aria-label="Direction">
      <button type="button" data-action="direction" data-dir="to-mt" aria-pressed="${intoMaltese ? "true" : "false"}">Into Maltese</button>
      <button type="button" data-action="direction" data-dir="to-en" aria-pressed="${intoMaltese ? "false" : "true"}">Into English</button>
    </div>`;
}

function choiceHtml(item, quiz) {
  const letters = "ABCDEFGHIJ";
  const options = item.options.map((option, index) => {
    let note = "";
    let className = "option";
    if (!quiz.checked && quiz.picked === index) className = "option is-picked";
    if (quiz.checked) {
      const isAnswer = normalize(option) === normalize(item.answer);
      if (isAnswer) {
        className = "option is-correct";
        note = quiz.picked === index ? "Correct" : "Answer";
      } else if (quiz.picked === index) {
        className = "option is-wrong";
        note = "Yours";
      } else {
        className = "option is-dim";
      }
    }
    return `
      <button type="button" class="${className}" data-action="pick" data-index="${index}" aria-pressed="${quiz.picked === index ? "true" : "false"}" ${quiz.checked ? "disabled" : ""}>
        <span class="option-key">${letters[index] || index + 1}</span>
        <span class="option-text">${esc(option)}</span>
        ${note ? `<span class="option-note">${note}</span>` : ""}
      </button>`;
  }).join("");

  const last = quiz.index === quiz.items.length - 1;
  const actions = quiz.checked
    ? `<button type="button" class="btn btn-primary" data-action="next">${last ? "See result" : "Next"}</button>`
    : `<button type="button" class="btn btn-primary" data-action="check-choice">Check</button>`;

  return `
    <h2 class="prompt" id="prompt" tabindex="-1">${esc(item.prompt)}</h2>
    <div class="options" role="group" aria-label="Answers">${options}</div>
    ${quiz.note ? `<p class="form-note">${esc(quiz.note)}</p>` : ""}
    <div class="actions dock">${actions}</div>`;
}

function sentenceHtml(sentence, filled) {
  const parts = String(sentence).split("___");
  const gap = filled
    ? `<span class="gap is-filled">${esc(filled)}</span>`
    : `<span class="gap" data-live-gap><span class="sr">blank</span></span>`;
  return `<p class="sentence" id="prompt" tabindex="-1" lang="mt">${parts.map((part) => esc(part)).join(gap)}</p>`;
}

function syncLiveGap(raw) {
  const gap = document.querySelector("[data-live-gap]");
  if (!gap) return;
  const text = String(raw || "").trim();
  if (text) {
    gap.textContent = text;
    gap.classList.add("is-typing");
  } else {
    gap.innerHTML = '<span class="sr">blank</span>';
    gap.classList.remove("is-typing");
  }
}

function textHtml(item, quiz) {
  const isBlank = Boolean(item.sentence);
  const prompt = isBlank
    ? `${sentenceHtml(item.sentence, quiz.checked ? item.displayAnswer : "")}${item.hint ? `<p class="hint">Hint · ${esc(item.hint)}</p>` : ""}`
    : `<p class="prompt" id="prompt" tabindex="-1" lang="${item.promptLang || "en"}">${esc(item.prompt)}</p>`;

  const last = quiz.index === quiz.items.length - 1;
  let response = "";
  if (quiz.checked) {
    const right = quiz.outcome === "right";
    const body = right
      ? "Correct."
      : `You wrote <strong>${esc(quiz.given)}</strong>. The answer is <strong>${esc(item.displayAnswer)}</strong>.`;
    response = `<div class="feedback ${right ? "is-right" : "is-wrong"}" role="status" tabindex="-1">${body}</div>
      <div class="actions dock"><button type="button" class="btn btn-primary" data-action="next">${last ? "See result" : "Next"}</button></div>`;
  } else {
    const isMaltese = (item.lang || "mt") === "mt";
    const fieldHeading = isBlank
      ? "Type the missing word"
      : (isMaltese ? "Type your answer in Maltese" : "Type your answer in English");
    const placeholder = isBlank
      ? (isMaltese ? "Type the missing Maltese word…" : "Type the missing word…")
      : (isMaltese ? "Type your Maltese answer…" : "Type your English answer…");
    const malteseKeys = isMaltese
      ? `<div class="kbd-helper" role="group" aria-label="Maltese keyboard helper">
          <div class="kbd-helper-head">
            <span class="kbd-helper-title">${icon("keyboard", 14)} Maltese keyboard helper</span>
            <span class="kbd-helper-sub">Tap a key to insert a letter if your keyboard doesn't have it</span>
          </div>
          <div class="kbd-helper-keys">
            ${["ċ", "ġ", "ħ", "ż", "à", "è"].map((k) => `<button type="button" class="kbd-key" data-action="answer-key" data-key="${k}" aria-label="Insert letter ${k}">${k}</button>`).join("")}
          </div>
        </div>`
      : "";
    response = `
      <form class="answer-form" data-action="check-text" autocomplete="off">
        <label class="field-label answer-field-label" for="answer">${icon("keyboard", 14)} <span>${fieldHeading}</span></label>
        <input id="answer" name="answer" class="answer-input" placeholder="${esc(placeholder)}" lang="${item.lang || "mt"}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" maxlength="80">
        ${malteseKeys}
        ${quiz.note ? `<p class="form-note">${esc(quiz.note)}</p>` : ""}
        <div class="actions dock"><button type="button" class="btn btn-primary" onclick="this.form.requestSubmit()">Check</button></div>
      </form>`;
  }
  return prompt + response;
}

function resultCopy(percent, correct, total) {
  const missed = total - correct;
  if (percent >= 100) return "Every answer matched.";
  if (percent >= 90) {
    const left = missed === 1 ? "One answer is still open." : `${missed} answers are still open.`;
    return `A strong paper. 3 stars needs every answer. ${left}`;
  }
  if (percent >= 80) return "A strong pass. 3 stars needs a perfect paper.";
  if (percent >= 60) return "That is a pass. The ones you missed are worth another look.";
  return "Worth another run when you are ready.";
}

function savedCopy(saved, percent) {
  if (!saved) return "Saved on this device.";
  if (saved.bestPercent > percent) {
    return `Saved. Your best on this device remains ${saved.bestPercent}%.`;
  }
  if (saved.attempts > 1) return "Saved on this device. This is your best so far.";
  return "Saved on this device.";
}

function resultsBlock() {
  const quiz = state.quiz;
  const total = quiz.items.length;
  const url = leaderboardUrl();
  return `
    <div class="result-hero">
      ${mascotHtml("zuzu", "is-lg")}
      <div>
        <p class="kicker">${esc(SECTION_LABEL[quiz.section] || "Result")}${quiz.xpEarned ? ` · +${quiz.xpEarned} XP` : ""}</p>
        <p class="result-score" tabindex="-1">${quiz.percent}%</p>
        <p class="result-detail">${quiz.correct} of ${total} correct</p>
      </div>
    </div>
    ${starsHtml(quiz.stars)}
    <p class="result-copy">${esc(resultCopy(quiz.percent, quiz.correct, total))}</p>
    <p class="rule">1 star at 60% · 2 at 80% · 3 at 100%.</p>
    <p class="result-detail">${esc(savedCopy(quiz.saved, quiz.percent))}</p>
    <div class="actions">
      <button type="button" class="btn btn-primary" data-action="retry">Try this again</button>
      <a class="btn" href="#/">All lessons</a>
    </div>
    ${url ? shareHtml(url) : ""}
    ${recordPanel()}`;
}

function shareHtml() {
  const quiz = state.quiz;
  const name = esc(loadStore().nickname || "");
  if (quiz.share === "sent") {
    return `<div class="share"><p id="share-status" tabindex="-1">Sent from this browser. The sheet keeps it if the class link is set up.</p></div>`;
  }
  const note = quiz.share === "name"
    ? "Add a name before sending."
    : quiz.share === "error"
      ? "The score is still saved on this device. The sheet did not receive it."
      : "";
  return `
    <form class="share" data-action="share" autocomplete="off">
      <p class="kicker">Class sheet</p>
      <p class="lede">Optional. Send this result with a first name or a nickname.</p>
      <label class="field-label" for="nickname">Name</label>
      <input id="nickname" name="nickname" class="answer-input" maxlength="24" value="${name}" autocomplete="name">
      ${note ? `<p class="form-note" id="share-status" tabindex="-1">${esc(note)}</p>` : `<p class="sr" id="share-status" tabindex="-1"></p>`}
      <div class="actions">
        <button class="btn btn-primary" type="submit" ${quiz.share === "sending" ? "disabled" : ""}>${quiz.share === "sending" ? "Sending…" : "Send"}</button>
      </div>
    </form>`;
}

function referenceTopic() {
  const id = state.route.topic;
  if (!id) return null;
  return (state.reference?.topics || []).find((topic) => topic.id === id) || null;
}

function refSlug(title) {
  return normalize(title).replace(/\s+/g, "-");
}

function refAttr(title) {
  const slug = refSlug(title || "");
  return slug ? ` id="ref-${slug}"` : "";
}

function findBits(item, extra) {
  return [
    item?.form, item?.title, item?.word, item?.kind, item?.sound, item?.means,
    item?.example, item?.gloss, item?.note, item?.formed, item?.join, item?.joined,
    item?.also, item?.alsoGloss,
    item?.english, item?.maltese, item?.masculine, item?.feminine, item?.plural,
    item?.c1, item?.c2, item?.c3,
    ...(extra || []),
  ].filter(Boolean).join(" ");
}

function referenceEntries() {
  const rows = [];
  (state.reference?.topics || []).forEach((topic) => {
    const push = (title, detail, find, anchor) => {
      rows.push({ topic: topic.id, topicTitle: topic.title, title, detail, find, anchor: anchor || refSlug(title) });
    };
    (topic.letters || []).forEach((letter) => {
      push(letter.form, [letter.gloss, letter.example, letter.also].filter(Boolean).join(" · "), findBits(letter));
    });
    (topic.items || []).forEach((item) => {
      const title = item.word || item.title || item.maltese || item.english || "";
      const detail = item.means || item.sound || item.english || [item.c1, item.c2, item.c3].filter(Boolean).join(" / ") || "";
      push(title, detail, findBits(item, item.with), item.id ? refSlug(item.id) : "");
    });
    (topic.groups || []).forEach((group) => {
      (group.items || []).forEach((item) => {
        const title = item.form || item.word || item.title;
        const detail = item.means || item.sound || item.gloss || "";
        push(title, detail, findBits(item));
      });
    });
  });
  return rows;
}

function findField() {
  return `
    <label class="field-label" for="ref-find">Find</label>
    <input id="ref-find" class="find" type="search" placeholder="Try tnejn, bonġu, or fil-" autocomplete="off" enterkeyhint="search">`;
}

function topicNav(currentId) {
  const topics = state.reference?.topics || [];
  const all = `<a href="#/reference"${currentId ? "" : ' aria-current="page"'}>All</a>`;
  const rest = topics.map((topic) => `
    <a href="#/reference/${esc(topic.id)}"${topic.id === currentId ? ' aria-current="page"' : ""}>${esc(topic.title)}</a>`).join("");
  return `<nav class="topic-nav" aria-label="Reference">${all}${rest}</nav>`;
}

function referenceHtml() {
  if (!state.reference) {
    return shell(`
      <h1>Reference</h1>
      <p class="lede">The reference did not load.</p>`, true);
  }
  if (state.route.topic && !referenceTopic()) {
    return shell(`
      ${topicNav("")}
      <h1>That page is not here.</h1>
      <p class="lede">Choose a topic above.</p>`, true);
  }
  const topic = referenceTopic();
  if (!topic) {
    return shell(`
      <p class="kicker">Look it up</p>
      <h1>Reference</h1>
      <p class="lede">${esc(state.reference.intro || "")}</p>
      ${findField()}
      <div class="ref-links" data-ref-topics>${topicCards()}</div>
      <div class="hit-list" data-ref-hits hidden></div>
      <p class="find-empty" data-ref-empty hidden>Nothing matches.</p>`, true);
  }
  return shell(`
    ${topicNav(topic.id)}
    <h1>${esc(topic.title)}</h1>
    <p class="lede">${esc(topic.lead || "")}</p>
    ${findField()}
    <div data-ref-body data-topic="${esc(topic.id)}">${referenceBody(topic)}</div>
    <p class="find-empty" data-ref-empty hidden>Nothing on this page matches.</p>
    <p class="colophon">Lessons 1, 2, and 3 follow the class notes.</p>`, true);
}

const TOPIC_CAT = {
  alphabet: "Script", vowels: "Script", consonants: "Script",
  prepositions: "Grammar", particles: "Grammar", plurals: "Grammar", adjectives: "Grammar",
  days: "Essentials", months: "Essentials", numbers: "Essentials", conversation: "Essentials",
  animals: "Vocabulary", food: "Vocabulary", health: "Vocabulary", colors: "Vocabulary", body: "Vocabulary", house: "Vocabulary",
  places: "Malta", directions: "Malta", nationalities: "People", family: "People", professions: "People",
};

function topicItemCount(topic) {
  if (topic.id === "family") return 23;
  if (Array.isArray(topic.letters)) return topic.letters.length;
  if (Array.isArray(topic.items)) return topic.items.length;
  if (Array.isArray(topic.groups)) {
    return topic.groups.reduce((sum, g) => sum + (g.items?.length || 0), 0);
  }
  return 0;
}

function topicCards() {
  return (state.reference?.topics || []).map((topic) => {
    const [, tone] = TOPIC_META[topic.id] || ["bookOpen", "crimson"];
    const letter = String(topic.title || "R").trim().charAt(0).toUpperCase();
    const cat = TOPIC_CAT[topic.id] || "Reference";
    const count = topicItemCount(topic);
    return `
      <a class="ref-link is-${tone}" href="#/reference/${esc(topic.id)}">
        <span class="ref-glow" aria-hidden="true"></span>
        <span class="ref-watermark" aria-hidden="true">${esc(letter)}</span>
        <span class="ref-cat">${esc(cat)}</span>
        <span class="ref-link-title">${esc(topic.title)}</span>
        <span class="meta">${esc(topic.blurb || "")}</span>
        <span class="ref-card-foot">
          <span class="ref-count-pill">${count} items</span>
          <span class="ref-arrow" aria-hidden="true">${icon("arrowRight", 14)}</span>
        </span>
      </a>`;
  }).join("");
}

function referenceBody(topic) {
  if (topic.id === "family") return familyTreeHtml(topic);
  if (topic.id === "colors") return colorsHtml(topic);
  if (topic.kind === "alphabet") return alphabetHtml(topic);
  if (topic.kind === "cards") return vowelHtml(topic);
  if (topic.kind === "groups") return groupsHtml(topic);
  if (topic.kind === "prepositions") return prepositionsHtml(topic);
  if (topic.kind === "particles") return particlesHtml(topic);
  if (topic.kind === "phrases") return phrasesHtml(topic);
  if (topic.kind === "animals") return animalsHtml(topic);
  if (topic.kind === "gallery") return galleryHtml(topic);
  if (topic.kind === "forms") return declensionHtml(topic);
  return "";
}

function familyTreeHtml() {
  const W = 900;
  const H = 1044;

  // Exact card definitions matching the 5-Generation Kinship & Lineage Diagram
  const cards = [
    // Generation 1 — Great-Grandparents (y=24, h=130)
    { gen: 1, x: 326, y: 24, w: 104, h: 130, word: "Bużnannu", means: "Great-Grandfather", img: "fam-buznannu", poss: "" },
    { gen: 1, x: 470, y: 24, w: 104, h: 130, word: "Bużnanna", means: "Great-Grandmother", img: "fam-buznanna", poss: "" },

    // Generation 2 — Grandparents & In-Laws (y=230, h=130)
    { gen: 2, x: 328, y: 230, w: 100, h: 130, word: "Nannu", means: "Grandfather", img: "fam-nannu", poss: "nannuwi — my grandfather" },
    { gen: 2, x: 466, y: 230, w: 100, h: 130, word: "Nanna", means: "Grandmother", img: "fam-nanna", poss: "nanniti — my grandmother" },
    { gen: 2, x: 626, y: 230, w: 100, h: 130, word: "Kunjat", means: "Father-in-Law", img: "fam-kunjat", poss: "" },
    { gen: 2, x: 764, y: 230, w: 100, h: 130, word: "Kunjata", means: "Mother-in-Law", img: "fam-kunjata", poss: "" },

    // Generation 3 — Parents, Uncles & Aunts (y=436, h=130)
    { gen: 3, x: 166, y: 436, w: 92, h: 130, word: "Missier", means: "Father", img: "fam-missier", poss: "missieri — my father" },
    { gen: 3, x: 288, y: 436, w: 92, h: 130, word: "Omm", means: "Mother", img: "fam-omm", poss: "ommi — my mother" },
    { gen: 3, x: 414, y: 436, w: 92, h: 130, word: "Kunjata", means: "Sister-in-Law", img: "fam-sil", poss: "" },
    { gen: 3, x: 536, y: 436, w: 92, h: 130, word: "Ziju", means: "Uncle", img: "fam-ziju", poss: "iz-ziju — the uncle" },
    { gen: 3, x: 662, y: 436, w: 92, h: 130, word: "Zija", means: "Aunt", img: "fam-zija", poss: "iz-zija — the aunt" },
    { gen: 3, x: 784, y: 436, w: 92, h: 130, word: "Kunjat", means: "Brother-in-Law", img: "fam-bil", poss: "" },

    // Generation 4 — Me, Siblings, Spouse & Cousins (y=644, h=130)
    { gen: 4, x: 30, y: 644, w: 96, h: 130, word: "Jien", means: "Me", img: "fam-jien", poss: "il-familja tiegħi — my family", you: true },
    { gen: 4, x: 146, y: 644, w: 96, h: 130, word: "Ħu", means: "Brother", img: "fam-hu", poss: "ħija — my brother" },
    { gen: 4, x: 262, y: 644, w: 96, h: 130, word: "Oħt", means: "Sister", img: "fam-oht", poss: "oħti — my sister" },
    { gen: 4, x: 378, y: 644, w: 96, h: 130, word: "Raġel", means: "Husband", img: "fam-ragel", poss: "żewġi — my husband" },
    { gen: 4, x: 506, y: 644, w: 96, h: 130, word: "Mara", means: "Wife", img: "fam-mara", poss: "marti — my wife" },
    { gen: 4, x: 656, y: 644, w: 96, h: 130, word: "Kuġina", means: "Cousin (F)", img: "fam-kugina", poss: "il-kuġina tiegħi" },
    { gen: 4, x: 776, y: 644, w: 96, h: 130, word: "Kuġin", means: "Cousin (M)", img: "fam-kugin", poss: "il-kuġin tiegħi" },

    // Generation 5 — Children, Niece & Nephew (y=854, h=130)
    { gen: 5, x: 276, y: 854, w: 96, h: 130, word: "Iben", means: "Son", img: "fam-iben", poss: "ibni — my son" },
    { gen: 5, x: 388, y: 854, w: 96, h: 130, word: "Bint", means: "Daughter", img: "fam-bint", poss: "binti — my daughter" },
    { gen: 5, x: 524, y: 854, w: 96, h: 130, word: "Neputija", means: "Niece", img: "fam-neputija", poss: "" },
    { gen: 5, x: 636, y: 854, w: 96, h: 130, word: "Neputi", means: "Nephew", img: "fam-neputi", poss: "" },
  ];

  const unionSvg = (x1, x2, y, color) => {
    const mx = (x1 + x2) / 2;
    return `
      <g stroke="${color}" stroke-width="2" fill="none" stroke-linecap="round">
        <line x1="${x1}" y1="${y}" x2="${mx - 8.5}" y2="${y}"/>
        <circle cx="${mx - 4}" cy="${y}" r="4.6"/>
        <circle cx="${mx + 4}" cy="${y}" r="4.6"/>
        <line x1="${mx + 8.5}" y1="${y}" x2="${x2}" y2="${y}"/>
      </g>`;
  };

  const chartSvg = `
    <svg class="ftree-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <!-- 5 Horizontal Pastel Generation Bands -->
      <rect x="10" y="8" width="880" height="162" rx="16" fill="#bdd8ec"/>
      <rect x="10" y="214" width="880" height="162" rx="16" fill="#b7ddd7"/>
      <rect x="10" y="420" width="880" height="162" rx="16" fill="#bedbb9"/>
      <rect x="10" y="626" width="880" height="166" rx="16" fill="#ebd399"/>
      <rect x="10" y="836" width="880" height="196" rx="16" fill="#f0c4b1"/>

      <!-- Left-Aligned Generation Labels -->
      <g class="ftree-svg-label" fill="#111827">
        <text x="30" y="76" font-weight="800" font-size="14.5">GENERATION 1:</text>
        <text x="30" y="96" font-weight="800" font-size="14.5">GREAT-GRANDPARENTS</text>
        <text x="30" y="116" font-weight="600" font-size="12" fill="#334155">Il-Bużnanniet</text>

        <text x="30" y="282" font-weight="800" font-size="14.5">GENERATION 2:</text>
        <text x="30" y="302" font-weight="800" font-size="14.5">GRANDPARENTS &amp; IN-LAWS</text>
        <text x="30" y="322" font-weight="600" font-size="12" fill="#334155">In-Nanniet u l-Kunjati</text>

        <text x="26" y="468" font-weight="800" font-size="13.5">GENERATION 3:</text>
        <text x="26" y="487" font-weight="800" font-size="13.5">PARENTS,</text>
        <text x="26" y="506" font-weight="800" font-size="13.5">UNCLES</text>
        <text x="26" y="525" font-weight="800" font-size="13.5">&amp; AUNTS</text>
        <text x="26" y="544" font-weight="600" font-size="11.5" fill="#334155">Il-Ġenituri</text>

        <text x="30" y="900" font-weight="800" font-size="14">GENERATION 5:</text>
        <text x="30" y="920" font-weight="800" font-size="14">CHILDREN,</text>
        <text x="30" y="940" font-weight="800" font-size="14">NIECE &amp; NEPHEW</text>
        <text x="30" y="960" font-weight="600" font-size="12" fill="#334155">It-Tfal u n-Neputijiet</text>
      </g>

      <!-- Marital Union Rings -->
      ${unionSvg(430, 470, 86, "#4d6b80")}
      ${unionSvg(428, 466, 292, "#466e6a")}
      ${unionSvg(726, 764, 292, "#466e6a")}
      ${unionSvg(258, 288, 498, "#4c6e49")}
      ${unionSvg(506, 536, 498, "#4c6e49")}
      ${unionSvg(754, 784, 498, "#4c6e49")}
      ${unionSvg(474, 506, 706, "#856a3b")}

      <!-- Lines of Descent & Sibling Brackets -->
      <!-- Gen 1 (450,91) -> Gen 2 Nannu (378,230) -->
      <path d="M 450 91 L 450 180 Q 450 190 440 190 L 388 190 Q 378 190 378 200 L 378 230"
            fill="none" stroke="#4d6b80" stroke-width="2.2" stroke-linecap="round"/>

      <!-- Gen 2 Nannu=Nanna (447,297) -> Gen 3 Omm (334), Ziju (582), Zija (708) -->
      <g fill="none" stroke="#466e6a" stroke-width="2.2" stroke-linecap="round">
        <path d="M 447 297 L 447 398"/>
        <path d="M 334 436 L 334 406 Q 334 398 342 398 L 700 398 Q 708 398 708 406 L 708 436"/>
        <path d="M 582 398 L 582 436"/>
      </g>

      <!-- Gen 2 Kunjat=Kunjata (745,297) -> Gen 3 Kunjat / Brother-in-Law (830,436) -->
      <path d="M 745 297 L 745 390 Q 745 398 753 398 L 822 398 Q 830 398 830 406 L 830 436"
            fill="none" stroke="#466e6a" stroke-width="2.2" stroke-linecap="round"/>

      <!-- Gen 3 Missier=Omm (273,503) -> Gen 4 Jien (78), Hu (194), Oht (310), Ragel (426) -->
      <g fill="none" stroke="#7d673c" stroke-width="2.2" stroke-linecap="round">
        <path d="M 273 503 L 273 604"/>
        <path d="M 78 644 L 78 612 Q 78 604 86 604 L 418 604 Q 426 604 426 612 L 426 644"/>
        <path d="M 194 604 L 194 644"/>
        <path d="M 310 604 L 310 644"/>
      </g>

      <!-- Gen 3 Zija=Kunjat (769,503) -> Gen 4 Kugina (704), Kugin (824) -->
      <g fill="none" stroke="#7d673c" stroke-width="2.2" stroke-linecap="round">
        <path d="M 769 503 L 769 604"/>
        <path d="M 704 644 L 704 612 Q 704 604 712 604 L 816 604 Q 824 604 824 612 L 824 644"/>
      </g>

      <!-- Gen 4 Ragel=Mara (490,711) -> Gen 5 Iben (324), Bint (436), Neputija (572), Neputi (684) -->
      <g fill="none" stroke="#965d48" stroke-width="2.2" stroke-linecap="round">
        <path d="M 490 711 L 490 814"/>
        <path d="M 324 854 L 324 822 Q 324 814 332 814 L 676 814 Q 684 814 684 822 L 684 854"/>
        <path d="M 436 814 L 436 854"/>
        <path d="M 572 814 L 572 854"/>
      </g>

      <!-- Gen 5 Bottom Group Brackets & Captions -->
      <g fill="none" stroke="#965d48" stroke-width="1.8" stroke-linecap="round">
        <path d="M 276 992 Q 276 1000 284 1000 L 476 1000 Q 484 1000 484 992"/>
        <path d="M 524 992 Q 524 1000 532 1000 L 724 1000 Q 732 1000 732 992"/>
      </g>
      <g class="ftree-svg-label" fill="#3b261e" text-anchor="middle" font-weight="700" font-size="12.5">
        <text x="380" y="1018">Children · It-Tfal</text>
        <text x="628" y="1018">Niece &amp; Nephew · In-Neputijiet</text>
      </g>
    </svg>`;

  const desktopCards = cards.map((c) => {
    const style = `left:${(c.x / W * 100).toFixed(3)}%;top:${(c.y / H * 100).toFixed(3)}%;width:${(c.w / W * 100).toFixed(3)}%;height:${(c.h / H * 100).toFixed(3)}%;`;
    const find = esc([c.word, c.means, c.poss].filter(Boolean).join(" "));
    const tip = c.poss ? ` title="${esc(c.poss)}"` : "";
    return `
      <article class="ftree-card is-gen-${c.gen}${c.you ? " is-you" : ""}" style="${style}" data-find="${find}"${tip}>
        <img class="ftree-pic" src="assets/ref/${esc(c.img)}.jpg?v=4" alt="${esc(c.means)}" loading="lazy">
        <p class="ftree-card-mt" lang="mt">${esc(c.word)}</p>
        <p class="ftree-card-en">${esc(c.means)}</p>
      </article>`;
  }).join("");

  // Mobile-optimized stacked kinship view using the exact same framed cards, rings & brackets
  const mRings = `<span class="ftree-m-rings" aria-hidden="true">
    <svg viewBox="0 0 30 16" width="26" height="14">
      <line x1="0" y1="8" x2="7" y2="8" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="11.5" cy="8" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="18.5" cy="8" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <line x1="23" y1="8" x2="30" y2="8" stroke="currentColor" stroke-width="1.8"/>
    </svg>
  </span>`;

  const mCard = (c) => {
    const find = esc([c.word, c.means, c.poss].filter(Boolean).join(" "));
    const tip = c.poss ? ` title="${esc(c.poss)}"` : "";
    return `
      <article class="ftree-m-card is-gen-${c.gen}${c.you ? " is-you" : ""}" data-find="${find}"${tip}>
        <img class="ftree-m-pic" src="assets/ref/${esc(c.img)}.jpg?v=4" alt="${esc(c.means)}" loading="lazy">
        <p class="ftree-m-mt" lang="mt">${esc(c.word)}</p>
        <p class="ftree-m-en">${esc(c.means)}</p>
      </article>`;
  };

  const mPair = (a, b) => `<div class="ftree-m-pair">${mCard(a)}${mRings}${mCard(b)}</div>`;
  const mBracket = (label, list, bottomLabel = "") => `
    <div class="ftree-m-group">
      ${label ? `<span class="ftree-m-tag">${esc(label)}</span>` : ""}
      <div class="ftree-m-bracket-row">${list.map(mCard).join("")}</div>
      ${bottomLabel ? `<span class="ftree-m-bottom-brace">${esc(bottomLabel)}</span>` : ""}
    </div>`;

  const mDescent = (color) => `
    <div class="ftree-m-descent" aria-hidden="true">
      <svg viewBox="0 0 80 24" width="80" height="24">
        <path d="M 40 0 L 40 12 M 16 24 L 16 16 Q 16 12 20 12 L 60 12 Q 64 12 64 16 L 64 24"
              fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
      </svg>
    </div>`;

  const mStem = (color) => `
    <div class="ftree-m-descent" aria-hidden="true">
      <svg viewBox="0 0 40 22" width="40" height="22">
        <line x1="20" y1="0" x2="20" y2="22" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
      </svg>
    </div>`;

  const mBand = (num, title, mt, cls, inner) => `
    <section class="ftree-m-band ${cls}">
      <div class="ftree-m-head">
        <span class="ftree-m-num">Generation ${num}: ${esc(title)}</span>
        <span class="ftree-m-sub" lang="mt">${esc(mt)}</span>
      </div>
      <div class="ftree-m-body">${inner}</div>
    </section>`;

  const mobileHtml = `
    <div class="ftree-mobile-view">
      ${mBand(1, "Great-Grandparents", "Il-Bużnanniet", "is-gen-1", mPair(cards[0], cards[1]))}
      ${mStem("#4d6b80")}
      ${mBand(2, "Grandparents & In-Laws", "In-Nanniet u l-Kunjati", "is-gen-2",
        mPair(cards[2], cards[3]) + mPair(cards[4], cards[5])
      )}
      ${mDescent("#466e6a")}
      ${mBand(3, "Parents, Uncles & Aunts", "Il-Ġenituri u z-Zijiet", "is-gen-3",
        mPair(cards[6], cards[7]) + mPair(cards[8], cards[9]) + mPair(cards[10], cards[11])
      )}
      ${mDescent("#7d673c")}
      ${mBand(4, "Me, Siblings, Spouse & Cousins", "Jien, Ħuti u l-Kuġini", "is-gen-4",
        mBracket("Me & Siblings", [cards[12], cards[13], cards[14]]) +
        mPair(cards[15], cards[16]) +
        mBracket("Cousins", [cards[17], cards[18]])
      )}
      ${mDescent("#965d48")}
      ${mBand(5, "Children, Niece & Nephew", "It-Tfal u n-Neputijiet", "is-gen-5",
        mBracket("", [cards[19], cards[20]], "Children · It-Tfal") +
        mBracket("", [cards[21], cards[22]], "Niece & Nephew · In-Neputijiet")
      )}
    </div>`;

  return `
    <div class="ftree-sheet" data-mobile-view="stacked">
      <header class="ftree-header">
        <h2 class="ftree-title">Family Relationships Diagram</h2>
        <p class="ftree-subtitle"><span lang="mt">Siġra tal-Familja</span> · A Five-Generation Kinship &amp; Lineage Chart</p>
        <div class="ftree-legend" aria-label="Diagram legend">
          <span class="ftree-legend-item">
            <svg viewBox="0 0 28 14" width="24" height="12" aria-hidden="true">
              <line x1="0" y1="7" x2="6" y2="7" stroke="currentColor" stroke-width="1.6"/>
              <circle cx="10.5" cy="7" r="3.8" fill="none" stroke="currentColor" stroke-width="1.6"/>
              <circle cx="17.5" cy="7" r="3.8" fill="none" stroke="currentColor" stroke-width="1.6"/>
              <line x1="22" y1="7" x2="28" y2="7" stroke="currentColor" stroke-width="1.6"/>
            </svg>
            Marital Union (=)
          </span>
          <span class="ftree-legend-sep" aria-hidden="true"></span>
          <span class="ftree-legend-item">
            <svg viewBox="0 0 10 14" width="9" height="12" aria-hidden="true">
              <line x1="5" y1="1" x2="5" y2="13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
            Line of Descent
          </span>
          <span class="ftree-legend-sep" aria-hidden="true"></span>
          <span class="ftree-legend-item">
            <svg viewBox="0 0 22 12" width="19" height="11" aria-hidden="true">
              <path d="M2 10V4h18v6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Sibling Bracket
          </span>
        </div>
        <div class="ftree-mode-bar" role="group" aria-label="Mobile view layout">
          <button type="button" class="ftree-mode-btn is-active" data-action="ftree-mode" data-mode="stacked" aria-pressed="true">Mobile Fit</button>
          <button type="button" class="ftree-mode-btn" data-action="ftree-mode" data-mode="chart" aria-pressed="false">Full Chart</button>
        </div>
      </header>

      <div class="ftree-chart-scroll">
        <div class="ftree-canvas" role="region" aria-label="Five-generation Maltese family relationships diagram">
          ${chartSvg}
          <div class="ftree-cards-layer">${desktopCards}</div>
        </div>
      </div>

      ${mobileHtml}
    </div>`;
}

function colorBrushSvg(hex) {
  const fill = hex || "#cf142b";
  return `<svg class="color-brush-svg" viewBox="0 0 96 96" aria-hidden="true">
    <path d="M20 56c0-17 14-30 31-30 16 0 28 11 28 24 0 8-6 14-14 14h-6c-4 0-7 3-7 7 0 4-3 7-7 7-14 0-25-9-25-22z" fill="#fef3c7" stroke="#1e293b" stroke-width="2.6" stroke-linejoin="round"/>
    <circle cx="34" cy="46" r="5" fill="${esc(fill)}" stroke="#1e293b" stroke-width="1.8"/>
    <circle cx="48" cy="38" r="5" fill="${esc(fill)}" stroke="#1e293b" stroke-width="1.8" opacity="0.82"/>
    <circle cx="62" cy="44" r="5" fill="${esc(fill)}" stroke="#1e293b" stroke-width="1.8" opacity="0.64"/>
    <circle cx="38" cy="61" r="4.5" fill="#ffffff" stroke="#1e293b" stroke-width="1.8"/>
    <path d="M56 58 79 23c1.5-2 4.5-1 4.5 1.5L65 63z" fill="#b45309" stroke="#1e293b" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M52 63c3-6 8-7 13-3-1 6-6 10-13 10 1-3 0-5 0-7z" fill="${esc(fill)}" stroke="#1e293b" stroke-width="2.4" stroke-linejoin="round"/>
  </svg>`;
}

function colorsHtml(topic) {
  const [l1, l2, l3] = topic.cols || ["Masculine", "Feminine", "Plural"];
  const cards = (topic.items || []).map((item) => {
    const rawHex = item.hex || "#cf142b";
    const isLight = rawHex.toLowerCase() === "#ffffff" || rawHex.toLowerCase() === "#facc15";
    const blobHex = rawHex.toLowerCase() === "#ffffff" ? "#cbd5e1" : rawHex;
    const accentText = isLight ? "#374151" : rawHex;
    return `
      <article class="color-card"${refAttr(item.id)} data-find="${esc(findBits(item))}" style="--c-blob:${esc(blobHex)};--c-ink:${esc(accentText)};">
        <div class="color-blob" aria-hidden="true"></div>
        <div class="color-art">${colorBrushSvg(rawHex)}</div>
        <h2 class="color-card-title">${esc(item.title)}</h2>
        <dl class="color-forms">
          <div class="animal-row"><dt>${esc(l1)}</dt><dd lang="mt">${esc(item.c1)}</dd></div>
          <div class="animal-row"><dt>${esc(l2)}</dt><dd lang="mt">${esc(item.c2)}</dd></div>
          <div class="animal-row"><dt>${esc(l3)}</dt><dd lang="mt">${esc(item.c3)}</dd></div>
        </dl>
        <div class="color-pill-foot">
          <span class="color-pill-label" lang="mt">${esc(item.c1)}</span>
          <span class="color-pill-dot" style="background:${esc(blobHex)}" aria-hidden="true"></span>
        </div>
      </article>`;
  }).join("");
  return `<div class="animal-grid">${cards}</div>`;
}

function declensionHtml(topic) {
  const [l1, l2, l3] = topic.cols || ["Masculine", "Feminine", "Plural"];
  const cards = (topic.items || []).map((item) => {
    const swatch = item.hex
      ? `<span class="color-swatch" style="background:${esc(item.hex)}" aria-hidden="true"></span>`
      : "";
    const media = item.image
      ? `<img class="animal-img" src="${esc(item.image)}" alt="${esc(item.title)}" loading="lazy">`
      : "";
    return `
      <article class="animal-card"${refAttr(item.id)} data-find="${esc(findBits(item))}">
        ${media}
        <div class="animal-head">
          ${swatch}
          <h2 class="animal-title">${esc(item.title)}</h2>
        </div>
        <dl class="animal-forms">
          <div class="animal-row"><dt>${esc(l1)}</dt><dd lang="mt">${esc(item.c1)}</dd></div>
          <div class="animal-row"><dt>${esc(l2)}</dt><dd lang="mt">${esc(item.c2)}</dd></div>
          <div class="animal-row"><dt>${esc(l3)}</dt><dd lang="mt">${esc(item.c3)}</dd></div>
        </dl>
        ${item.note ? `<p class="ref-form-note">${esc(item.note)}</p>` : ""}
      </article>`;
  }).join("");
  return `<div class="animal-grid">${cards}</div>`;
}

function galleryHtml(topic) {
  const cards = (topic.items || []).map((item) => `
    <article class="animal-card"${refAttr(item.id)} data-find="${esc(findBits(item))}">
      <img class="animal-img" src="${esc(item.image)}" alt="${esc(item.english || item.maltese)}" loading="lazy">
      <h2 class="animal-title" lang="mt">${esc(item.maltese)}</h2>
      <p class="meta">${esc(item.english || "")}</p>
    </article>`).join("");
  return `<div class="animal-grid">${cards}</div>`;
}

const ANIMAL_SVGS = {
  dog: '<circle cx="24" cy="26" r="10"/><path d="M16 19 12 11l7 4M32 19l4-8-7 4"/><circle cx="20.5" cy="24.5" r="1.2" fill="currentColor"/><circle cx="27.5" cy="24.5" r="1.2" fill="currentColor"/><path d="M22 29.5q2 1.8 4 0"/>',
  cat: '<circle cx="24" cy="27" r="10"/><path d="M15 21 13 11l7 6M33 21l2-10-7 6"/><circle cx="20.5" cy="25.5" r="1.2" fill="currentColor"/><circle cx="27.5" cy="25.5" r="1.2" fill="currentColor"/><path d="M22 30l2 1.5L26 30M11 27h5M32 27h5"/>',
  horse: '<path d="M15 36v-12l5-10 4-4 3 4 7 4-2 5-6-1v14"/><path d="M19 14l-5 4"/><circle cx="26.5" cy="15.5" r="1.1" fill="currentColor"/>',
  cow: '<rect x="14" y="19" width="20" height="16" rx="7"/><path d="M14 21q-4-5-2-9M34 21q4-5 2-9"/><circle cx="20" cy="24.5" r="1.2" fill="currentColor"/><circle cx="28" cy="24.5" r="1.2" fill="currentColor"/><ellipse cx="24" cy="30.5" rx="5.5" ry="3.2"/>',
  sheep: '<circle cx="24" cy="25" r="10"/><path d="M15 22a4 4 0 0 1 4-6 4 4 0 0 1 10 0 4 4 0 0 1 4 6"/><circle cx="20.5" cy="25" r="1.2" fill="currentColor"/><circle cx="27.5" cy="25" r="1.2" fill="currentColor"/><path d="M22 29.5h4"/>',
  goat: '<path d="M17 18l-2-7M31 18l2-7"/><path d="M16 19h16l-2 13-6 4-6-4z"/><circle cx="20.5" cy="24" r="1.1" fill="currentColor"/><circle cx="27.5" cy="24" r="1.1" fill="currentColor"/><path d="M24 36v3"/>',
  chicken: '<circle cx="24" cy="27" r="9"/><path d="M20 18c0-3 2-5 4-3 2-2 4 0 4 3"/><path d="M24 27l5 2-5 2z"/><circle cx="21" cy="25" r="1.1" fill="currentColor"/>',
  duck: '<path d="M14 29c0-6 4-11 9-11 4 0 7 3 7 7l6 1-5 3c-1 4-5 7-10 7-4 0-7-3-7-7z"/><circle cx="24" cy="22" r="1.1" fill="currentColor"/>',
  rabbit: '<ellipse cx="24" cy="29" rx="9" ry="8"/><path d="M19 22c-2-7 0-12 2-12s3 5 2 11M29 22c2-7 0-12-2-12s-3 5-2 11"/><circle cx="21" cy="28" r="1.1" fill="currentColor"/><circle cx="27" cy="28" r="1.1" fill="currentColor"/>',
  lion: '<circle cx="24" cy="25" r="13" stroke-dasharray="3 2"/><circle cx="24" cy="25" r="8.5"/><circle cx="21" cy="24" r="1.1" fill="currentColor"/><circle cx="27" cy="24" r="1.1" fill="currentColor"/><path d="M22 28.5h4"/>',
  donkey: '<path d="M18 19l-3-10 5 7M30 19l3-10-5 7"/><rect x="16" y="19" width="16" height="17" rx="7"/><circle cx="20.5" cy="24.5" r="1.1" fill="currentColor"/><circle cx="27.5" cy="24.5" r="1.1" fill="currentColor"/><ellipse cx="24" cy="31" rx="4.5" ry="2.5"/>',
  pig: '<circle cx="24" cy="26" r="10"/><path d="M16 19l-3-4 6 2M32 19l3-4-6 2"/><ellipse cx="24" cy="28.5" rx="4.5" ry="3"/><circle cx="22.5" cy="28.5" r=".8" fill="currentColor"/><circle cx="25.5" cy="28.5" r=".8" fill="currentColor"/><circle cx="20.5" cy="23.5" r="1.1" fill="currentColor"/><circle cx="27.5" cy="23.5" r="1.1" fill="currentColor"/>',
};

function animalSvg(id) {
  const body = ANIMAL_SVGS[id] || ANIMAL_SVGS.dog;
  return `<svg class="animal-svg" width="52" height="52" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

function animalCartoonSvg(id) {
  const palette = {
    dog: ["#fde68a", "#d97706", "#92400e", "ears-flop"],
    cat: ["#fed7aa", "#f97316", "#c2410c", "ears-point-whiskers"],
    horse: ["#fef3c7", "#b45309", "#78350f", "mane"],
    cow: ["#f3f4f6", "#374151", "#fca5a5", "horns-snout"],
    sheep: ["#ecfdf5", "#f9fafb", "#fde68a", "fluffy"],
    goat: ["#fef3c7", "#d6d3d1", "#78716c", "horns-beard"],
    chicken: ["#fef2f2", "#ffffff", "#ef4444", "comb-beak"],
    duck: ["#e0f2fe", "#fef08a", "#f97316", "bill"],
    rabbit: ["#fdf2f8", "#f3f4f6", "#f472b6", "long-ears"],
    lion: ["#fef3c7", "#fbbf24", "#b45309", "mane-ring"],
    donkey: ["#e5e7eb", "#9ca3af", "#4b5563", "long-ears"],
    pig: ["#fdf2f8", "#fbcfe8", "#f472b6", "pig-snout"],
    monkey: ["#fef3c7", "#b45309", "#fde68a", "round-ears"],
    mouse: ["#f3f4f6", "#d1d5db", "#f9a8d4", "big-round-ears"],
    pigeon: ["#eff6ff", "#e5e7eb", "#94a3b8", "beak-wing"],
    penguin: ["#e0f2fe", "#1e293b", "#f97316", "penguin"],
    elephant: ["#e0f2fe", "#94a3b8", "#cbd5e1", "trunk"],
    bear: ["#fef3c7", "#92400e", "#d97706", "round-ears"],
    bird: ["#e0f2fe", "#38bdf8", "#f59e0b", "beak-wing"],
    frog: ["#dcfce7", "#22c55e", "#86efac", "frog"],
    owl: ["#fef3c7", "#a16207", "#facc15", "owl"],
    giraffe: ["#fef9c3", "#facc15", "#a16207", "spots-horns"],
    parrot: ["#fef2f2", "#ef4444", "#22c55e", "beak-wing"],
    tiger: ["#ffedd5", "#f97316", "#111827", "stripes"],
    camel: ["#fef3c7", "#d97706", "#b45309", "round-ears"],
    zebra: ["#f3f4f6", "#ffffff", "#111827", "stripes"],
    deer: ["#fef3c7", "#b45309", "#78350f", "antlers"],
    squirrel: ["#ffedd5", "#ea580c", "#fed7aa", "ears-point"],
    turtle: ["#dcfce7", "#16a34a", "#15803d", "shell"],
    fox: ["#ffedd5", "#ea580c", "#ffffff", "ears-point-whiskers"],
    wolf: ["#f3f4f6", "#6b7280", "#d1d5db", "ears-point"],
    shark: ["#e0f2fe", "#64748b", "#f8fafc", "shark"],
    octopus: ["#fce7f3", "#ec4899", "#fbcfe8", "octopus"],
    fish: ["#e0f2fe", "#fb923c", "#facc15", "fish"],
    jellyfish: ["#f3e8ff", "#a855f7", "#e9d5ff", "jelly"],
    seal: ["#e0f2fe", "#94a3b8", "#e2e8f0", "whiskers"],
    butterfly: ["#fdf4ff", "#d946ef", "#facc15", "butterfly"],
    bee: ["#fef9c3", "#facc15", "#111827", "bee"],
    hedgehog: ["#fef3c7", "#92400e", "#fde68a", "spiky"],
    snake: ["#dcfce7", "#22c55e", "#15803d", "snake"],
  };
  const [bg, main, accent, shape] = palette[id] || ["#e0f2fe", "#60a5fa", "#1d4ed8", "round-ears"];

  let extraBack = "";
  let extraFront = "";
  if (shape === "long-ears") {
    extraBack = `<ellipse cx="28" cy="22" rx="7" ry="18" fill="${main}" stroke="#1f2937" stroke-width="2"/><ellipse cx="52" cy="22" rx="7" ry="18" fill="${main}" stroke="#1f2937" stroke-width="2"/><ellipse cx="28" cy="23" rx="3.5" ry="12" fill="${accent}"/><ellipse cx="52" cy="23" rx="3.5" ry="12" fill="${accent}"/>`;
  } else if (shape === "ears-flop") {
    extraBack = `<ellipse cx="18" cy="42" rx="7" ry="14" transform="rotate(14 18 42)" fill="${accent}" stroke="#1f2937" stroke-width="2"/><ellipse cx="62" cy="42" rx="7" ry="14" transform="rotate(-14 62 42)" fill="${accent}" stroke="#1f2937" stroke-width="2"/>`;
  } else if (shape.includes("ears-point")) {
    extraBack = `<polygon points="18,36 22,14 35,28" fill="${main}" stroke="#1f2937" stroke-width="2"/><polygon points="62,36 58,14 45,28" fill="${main}" stroke="#1f2937" stroke-width="2"/>`;
  } else if (shape === "round-ears" || shape === "big-round-ears") {
    const r = shape === "big-round-ears" ? 11 : 8;
    extraBack = `<circle cx="22" cy="25" r="${r}" fill="${main}" stroke="#1f2937" stroke-width="2"/><circle cx="58" cy="25" r="${r}" fill="${main}" stroke="#1f2937" stroke-width="2"/><circle cx="22" cy="25" r="${r - 4}" fill="${accent}"/><circle cx="58" cy="25" r="${r - 4}" fill="${accent}"/>`;
  } else if (shape === "mane-ring") {
    extraBack = `<circle cx="40" cy="43" r="27" fill="${accent}" stroke="#1f2937" stroke-width="2"/>`;
  } else if (shape === "horns-snout" || shape === "horns-beard") {
    extraBack = `<path d="M22 26c-6-6-4-14 2-12M58 26c6-6 4-14-2-12" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>`;
    extraFront = `<ellipse cx="40" cy="51" rx="11" ry="7" fill="${accent}" stroke="#1f2937" stroke-width="1.5"/>`;
  } else if (shape === "antlers") {
    extraBack = `<path d="M26 24l-8-12m4 6l-6 1m38 5l8-12m-4 6l6 1" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`;
  } else if (shape === "pig-snout") {
    extraBack = `<polygon points="20,34 22,16 34,27" fill="${main}" stroke="#1f2937" stroke-width="2"/><polygon points="60,34 58,16 46,27" fill="${main}" stroke="#1f2937" stroke-width="2"/>`;
    extraFront = `<ellipse cx="40" cy="49" rx="9" ry="6" fill="${accent}" stroke="#1f2937" stroke-width="1.5"/><circle cx="37" cy="49" r="1.4" fill="#1f2937"/><circle cx="43" cy="49" r="1.4" fill="#1f2937"/>`;
  } else if (shape === "trunk") {
    extraBack = `<ellipse cx="16" cy="40" rx="10" ry="14" fill="${main}" stroke="#1f2937" stroke-width="2"/><ellipse cx="64" cy="40" rx="10" ry="14" fill="${main}" stroke="#1f2937" stroke-width="2"/>`;
    extraFront = `<path d="M40 46v13c0 4 5 5 7 2" fill="none" stroke="${main}" stroke-width="6" stroke-linecap="round"/>`;
  } else if (shape === "butterfly") {
    extraBack = `<ellipse cx="22" cy="36" rx="14" ry="12" fill="${main}" stroke="#1f2937" stroke-width="2"/><ellipse cx="58" cy="36" rx="14" ry="12" fill="${main}" stroke="#1f2937" stroke-width="2"/><ellipse cx="25" cy="52" rx="10" ry="9" fill="${accent}" stroke="#1f2937" stroke-width="2"/><ellipse cx="55" cy="52" rx="10" ry="9" fill="${accent}" stroke="#1f2937" stroke-width="2"/>`;
  } else if (shape === "octopus" || shape === "jelly") {
    extraBack = `<path d="M22 54q-4 12 2 14m10-12q0 12 4 14m10-14q2 12 6 12m8-14q6 10 2 14" fill="none" stroke="${main}" stroke-width="4" stroke-linecap="round"/>`;
  } else if (shape === "fish" || shape === "shark") {
    extraBack = `<polygon points="16,43 5,32 5,54" fill="${main}" stroke="#1f2937" stroke-width="2"/><polygon points="38,24 44,12 50,25" fill="${main}" stroke="#1f2937" stroke-width="2"/>`;
  } else if (shape === "comb-beak" || shape === "bill" || shape === "beak-wing" || shape === "owl") {
    extraBack = shape === "comb-beak" ? `<path d="M33 23c0-5 4-7 7-4 3-3 7-1 7 4" fill="${accent}" stroke="#1f2937" stroke-width="1.8"/>` : "";
    extraFront = `<polygon points="36,46 44,46 40,53" fill="#f59e0b" stroke="#1f2937" stroke-width="1.5"/>`;
  } else if (shape === "frog") {
    extraBack = `<circle cx="27" cy="26" r="7" fill="${main}" stroke="#1f2937" stroke-width="2"/><circle cx="53" cy="26" r="7" fill="${main}" stroke="#1f2937" stroke-width="2"/>`;
  } else if (shape === "spiky") {
    extraBack = `<circle cx="40" cy="42" r="25" fill="${main}" stroke="#1f2937" stroke-width="2" stroke-dasharray="5 3"/>`;
  }

  return `<svg class="animal-cartoon" viewBox="0 0 80 80" aria-hidden="true">
    <rect width="80" height="80" rx="18" fill="${bg}"/>
    ${extraBack}
    <circle cx="40" cy="43" r="20" fill="${main}" stroke="#1f2937" stroke-width="2"/>
    <circle cx="33" cy="40" r="3" fill="#1f2937"/>
    <circle cx="47" cy="40" r="3" fill="#1f2937"/>
    <circle cx="32" cy="39" r="1" fill="#ffffff"/>
    <circle cx="46" cy="39" r="1" fill="#ffffff"/>
    <circle cx="27" cy="46" r="3" fill="#fca5a5" opacity="0.75"/>
    <circle cx="53" cy="46" r="3" fill="#fca5a5" opacity="0.75"/>
    ${extraFront || `<path d="M35 49q5 4 10 0" fill="none" stroke="#1f2937" stroke-width="2" stroke-linecap="round"/>`}
  </svg>`;
}

function animalsHtml(topic) {
  const cards = (topic.items || []).map((item) => {
    const media = item.image
      ? `<img class="animal-img" src="${esc(item.image)}?v=2" alt="${esc(item.english)}" loading="lazy">`
      : `<div class="animal-cartoon-wrap">${animalCartoonSvg(item.id)}</div>`;
    return `
      <article class="animal-card"${refAttr(item.id)} data-find="${esc(findBits(item))}">
        ${media}
        <h2 class="animal-title">${esc(item.english)}</h2>
        <dl class="animal-forms">
          <div class="animal-row"><dt>Masculine</dt><dd lang="mt">${esc(item.masculine)}</dd></div>
          <div class="animal-row"><dt>Feminine</dt><dd lang="mt">${esc(item.feminine)}</dd></div>
          <div class="animal-row"><dt>Plural</dt><dd lang="mt">${esc(item.plural)}</dd></div>
        </dl>
      </article>`;
  }).join("");
  return `<div class="animal-grid">${cards}</div>`;
}

function alphabetHtml(topic) {
  const cells = (topic.letters || []).map((letter) => `
    <article class="letter${letter.kind === "vowel" ? " is-vowel" : ""}"${refAttr(letter.form)} data-find="${esc(findBits(letter))}">
      <p class="letter-form" lang="mt">${esc(letter.form)}</p>
      <p class="letter-kind">${letter.kind === "vowel" ? "Vowel" : "Consonant"}</p>
      ${letter.sound ? `<p class="letter-sound">${esc(letter.sound)}</p>` : ""}
      <p class="letter-ex" lang="mt">${esc(letter.example)} <span>${esc(letter.gloss)}</span></p>
      ${letter.also ? `<p class="letter-ex" lang="mt">${esc(letter.also)} <span>${esc(letter.alsoGloss || "")}</span></p>` : ""}
    </article>`).join("");
  return `<div class="letter-grid">${cells}</div>`;
}

function vowelHtml(topic) {
  return `<div class="vowel-grid">${(topic.items || []).map((item) => `
    <article class="ref-card"${refAttr(item.title)} data-find="${esc(findBits(item))}">
      <h2 class="ref-word" lang="mt">${esc(item.title)}</h2>
      <p class="ref-means">${esc(item.sound || "")}</p>
      <p class="example" lang="mt">${esc(item.example)} <span>${esc(item.gloss || "")}</span></p>
      ${item.note ? `<p class="ref-note">${esc(item.note)}</p>` : ""}
    </article>`).join("")}</div>`;
}

function exampleLinesHtml(example, gloss) {
  if (!example && !gloss) return "";
  let mt = example || "";
  let en = gloss || "";
  if (mt.includes(" — ") && !en) {
    const parts = mt.split(" — ");
    mt = parts[0].trim();
    en = parts.slice(1).join(" — ").trim();
  }
  if (!en) return `<p class="letter-ex" lang="mt">${esc(mt)}</p>`;
  return `
    <div class="ex-block">
      ${mt ? `<span class="ex-line ex-mt" lang="mt"><span class="ex-tag">MT</span>${esc(mt)}</span>` : ""}
      <span class="ex-line ex-en" lang="en"><span class="ex-tag is-en">EN</span>${esc(en)}</span>
    </div>`;
}

function groupsHtml(topic) {
  const groups = (topic.groups || []).map((group) => `
    <section class="ref-group" data-ref-group>
      <h2 class="group-title">${esc(group.title)}</h2>
      <div class="letter-grid">
        ${(group.items || []).map((item) => {
          const head = item.form || item.word || "";
          const sub = item.sound || item.means || "";
          return `
          <article class="letter"${refAttr(head)} data-find="${esc(findBits(item))}">
            ${item.image ? `<img class="letter-img" src="${esc(item.image)}" alt="${esc(item.means || head)}" loading="lazy">` : ""}
            <p class="letter-form" lang="mt">${esc(head)}</p>
            ${sub ? `<p class="letter-sound">${esc(sub)}</p>` : ""}
            ${exampleLinesHtml(item.example, item.gloss)}
          </article>`;
        }).join("")}
      </div>
    </section>`).join("");
  const notes = (topic.notes || []).map((note) => `<li>${esc(note)}</li>`).join("");
  return `${groups}${notes ? `<ul class="ref-notes">${notes}</ul>` : ""}`;
}

function prepositionsHtml(topic) {
  const people = topic.people || [];
  return (topic.items || []).map((item) => `
    <article class="ref-card"${refAttr(item.word)} data-find="${esc(findBits(item, item.with))}">
      <div class="ref-top">
        <h2 class="ref-word" lang="mt">${esc(item.word)}</h2>
        <p class="ref-means">${esc(item.means)}</p>
      </div>
      <p class="formed"><span>${esc(item.join || "")}</span> <strong lang="mt">${esc(item.joined || "")}</strong></p>
      <p class="example" lang="mt">${esc(item.example)} <span>${esc(item.gloss || "")}</span></p>
      ${item.note ? `<p class="ref-note">${esc(item.note)}</p>` : ""}
      ${Array.isArray(item.with) ? formsHtml(people, item.with) : ""}
    </article>`).join("");
}

function formsHtml(people, forms) {
  const cells = forms.map((form, index) => `
    <li><span>${esc(people[index] || "")}</span> <strong lang="mt">${esc(form)}</strong></li>`).join("");
  return `<p class="forms-label">With a person</p><ul class="forms">${cells}</ul>`;
}

function phrasesHtml(topic) {
  const groups = topic.groups?.length ? topic.groups : [{ title: "", items: topic.items || [] }];
  const body = groups.map((group) => `
    <section class="ref-group" data-ref-group>
      ${group.title ? `<h2 class="group-title">${esc(group.title)}</h2>` : ""}
      ${(group.items || []).map((item) => `
        <article class="ref-card"${refAttr(item.word)} data-find="${esc(findBits(item))}">
          <div class="ref-top">
            <h2 class="ref-word" lang="mt">${esc(item.word)}</h2>
            <p class="ref-means">${esc(item.means || "")}</p>
          </div>
          ${item.formed ? `<p class="formed-copy">${esc(item.formed)}</p>` : ""}
          ${item.example ? `<p class="example" lang="mt">${esc(item.example)} <span>${esc(item.gloss || "")}</span></p>` : ""}
        </article>`).join("")}
    </section>`).join("");
  const notes = (topic.notes || []).map((note) => `<li>${esc(note)}</li>`).join("");
  return `${body}${notes ? `<ul class="ref-notes">${notes}</ul>` : ""}`;
}

function particlesHtml(topic) {
  return (topic.items || []).map((item) => `
    <article class="ref-card"${refAttr(item.word)} data-find="${esc(findBits(item))}">
      <div class="ref-top">
        <h2 class="ref-word" lang="mt">${esc(item.word)}</h2>
        <p class="ref-means">${esc(item.means)}</p>
      </div>
      <p class="formed-copy">${esc(item.formed || "")}</p>
      <p class="example" lang="mt">${esc(item.example)} <span>${esc(item.gloss || "")}</span></p>
    </article>`).join("");
}

function filterReference(raw) {
  const query = normalize(raw);
  const topics = document.querySelector("[data-ref-topics]");
  const hits = document.querySelector("[data-ref-hits]");
  const empty = document.querySelector("[data-ref-empty]");
  if (topics && hits) {
    if (!query) {
      topics.hidden = false;
      hits.hidden = true;
      hits.innerHTML = "";
      if (empty) empty.hidden = true;
      return;
    }
    const matches = referenceEntries()
      .filter((row) => normalize(row.find).includes(query))
      .slice(0, 40);
    topics.hidden = true;
    hits.hidden = false;
    hits.innerHTML = matches.map((row) => `
      <a class="hit" href="#/reference/${esc(row.topic)}/${esc(row.anchor || refSlug(row.title))}">
        <span class="hit-title" lang="mt">${esc(row.title)}</span>
        <span class="hit-detail">${esc(row.detail)}</span>
        <span class="hit-topic">${esc(row.topicTitle)}</span>
      </a>`).join("");
    if (empty) empty.hidden = matches.length > 0;
    return;
  }
  const nodes = [...document.querySelectorAll("[data-find]")];
  if (!nodes.length) return;
  nodes.forEach((node) => {
    node.hidden = Boolean(query) && !normalize(node.dataset.find || "").includes(query);
  });
  document.querySelectorAll("[data-ref-group]").forEach((group) => {
    const any = [...group.querySelectorAll("[data-find]")].some((node) => !node.hidden);
    group.hidden = !any;
  });
  const notes = document.querySelector(".ref-notes");
  if (notes) notes.hidden = Boolean(query);
  if (empty) empty.hidden = nodes.some((node) => !node.hidden);
}

let fluidObserver = null;
const FLUID_SELECTOR = [
  ".preview-widget",
  ".continue-card",
  ".play-banner",
  ".mistake-banner",
  ".signup-banner",
  ".dash-card",
  ".ref-link",
  ".animal-card",
  ".color-card",
  ".place-card",
  ".ref-card",
  ".letter",
  ".learn-card",
  ".learn-pattern-card",
  ".learn-phrase-card",
  ".option",
  ".dialogue-line",
  ".passage",
  ".answer-form",
  ".game-map-hero",
  ".game-chapter-banner",
  ".game-level-card",
  ".game-stage-card",
  ".game-vis-card",
  ".game-match-target",
  ".game-bin-card",
  ".game-end-card",
  ".prog-stat-card",
  ".prog-visual-card",
  ".score-block",
  ".record",
  ".set-profile-card",
  ".ftree-sheet",
].join(", ");

function currentAnimScope() {
  if (state.loading || state.loadingLesson) return "";
  const r = state.route || {};
  if (r.view === "play") return window.LuzzuGames?.scopeKey ? window.LuzzuGames.scopeKey() : "play:map";
  if (r.view === "reference") return `ref:${r.topic || "index"}`;
  if (r.view === "lesson") {
    if (state.section === "guide") return `lesson:${r.lessonId}:learn:${state.learnMode}:${state.learnStep}`;
    if (state.section === "cards") return `lesson:${r.lessonId}:cards`;
    const qIdx = state.quiz ? `${state.quiz.index}:${state.quiz.finished ? "done" : "q"}` : "0";
    const pIdx = state.section === "reading" ? `:${state.quiz?.items?.[state.quiz.index]?.passageIndex ?? 0}` : "";
    return `lesson:${r.lessonId}:${state.section}:${qIdx}${pIdx}`;
  }
  return r.view || "home";
}

function revealFluidEl(el, delayMs) {
  el.style.setProperty("--fluid-delay", `${delayMs}ms`);
  el.classList.remove("fluid-pending");
  el.classList.add("is-fluid-in");
  el.addEventListener("animationend", () => {
    el.classList.remove("is-fluid-in");
    el.style.removeProperty("--fluid-delay");
  }, { once: true });
}

function initFluidCards(mainEl) {
  if (fluidObserver) {
    fluidObserver.disconnect();
    fluidObserver = null;
  }
  const scope = currentAnimScope();
  if (!scope || scope === state.lastAnimScope) return;
  state.lastAnimScope = scope;

  if (!mainEl) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  // Gentle fluid entrance on the main stage container itself
  mainEl.classList.remove("is-view-entering");
  void mainEl.offsetWidth;
  mainEl.classList.add("is-view-entering");
  mainEl.addEventListener("animationend", (e) => {
    if (e.target === mainEl) mainEl.classList.remove("is-view-entering");
  }, { once: true });

  const allMatches = [...mainEl.querySelectorAll(FLUID_SELECTOR)].filter((el) => !el.hidden && el.offsetParent !== null);
  // Avoid double-animating nested matched cards (animate top-level cards cleanly, except learn sub-cards & options)
  const cards = allMatches.filter((el) => {
    const p = el.parentElement?.closest(FLUID_SELECTOR);
    return !p || el.matches(".option, .dialogue-line, .learn-pattern-card, .learn-phrase-card, .game-vis-card, .game-match-target, .game-bin-card");
  });
  if (!cards.length) return;

  const mainStyle = getComputedStyle(mainEl);
  const mainScrolls = (mainStyle.overflowY === "auto" || mainStyle.overflowY === "scroll") && mainEl.scrollHeight > mainEl.clientHeight + 2;
  const rootEl = mainScrolls ? mainEl : null;

  if (typeof IntersectionObserver !== "function") {
    cards.forEach((el, i) => revealFluidEl(el, Math.min(i * 52, 420)));
    return;
  }

  cards.forEach((el) => el.classList.add("fluid-pending"));

  fluidObserver = new IntersectionObserver((entries) => {
    const entering = entries.filter((e) => e.isIntersecting).map((e) => e.target);
    entering.forEach((el, batchIdx) => {
      revealFluidEl(el, Math.min(batchIdx * 52, 420));
      fluidObserver?.unobserve(el);
    });
  }, { root: rootEl, rootMargin: "0px 0px 48px 0px", threshold: 0.02 });

  cards.forEach((el) => fluidObserver.observe(el));

  // Safety guarantee: reveal any card currently inside the visible fold if IO lags on fast rerenders
  requestAnimationFrame(() => {
    const box = rootEl ? rootEl.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    let idx = 0;
    cards.forEach((el) => {
      if (!el.classList.contains("fluid-pending")) return;
      const r = el.getBoundingClientRect();
      if (r.top < box.bottom + 40 && r.bottom > box.top - 40) {
        revealFluidEl(el, Math.min(idx * 52, 420));
        fluidObserver?.unobserve(el);
        idx += 1;
      }
    });
  });
}

function syncPersistentNav(navEl) {
  if (!navEl) return;
  const view = state.route.view || "home";
  const quickHref = nextLessonHref();
  const g = loadGamify();
  const account = state.account;
  const displayName = account ? `${account.firstName || "Learner"} ${account.lastName || ""}`.trim() : "Guest learner";
  const subLine = account?.email || "Local profile";

  const mapHref = {
    home: "#/",
    lesson: quickHref,
    play: "#/play",
    reference: "#/reference",
    progress: "#/progress",
  };

  const menuEl = navEl.querySelector(".dash-menu");
  if (menuEl) {
    const existingAdmin = menuEl.querySelector('a[href="#/admin"]');
    if (account?.role === "admin" && !existingAdmin) {
      menuEl.insertAdjacentHTML("beforeend", `<a href="#/admin">${icon("shield", 18)}<span>Admin</span></a>`);
    } else if (account?.role !== "admin" && existingAdmin) {
      existingAdmin.remove();
    }
  }

  navEl.querySelectorAll(".dash-menu a").forEach((a) => {
    const href = a.getAttribute("href") || "";
    let v = "home";
    if (href.startsWith("#/lesson")) v = "lesson";
    else if (href.startsWith("#/play")) v = "play";
    else if (href.startsWith("#/reference")) v = "reference";
    else if (href.startsWith("#/progress")) v = "progress";
    else if (href.startsWith("#/admin")) v = "admin";
    if (v === "lesson") a.setAttribute("href", quickHref);
    if (v === view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });

  navEl.querySelectorAll(".dash-cta, .dash-cta-mobile").forEach((a) => a.setAttribute("href", quickHref));
  const streakEl = navEl.querySelector(".mobile-streak-pill span");
  if (streakEl) streakEl.textContent = String(g.streak);

  const profBtn = navEl.querySelector(".mobile-profile-btn");
  if (profBtn) {
    if (view === "settings") profBtn.setAttribute("aria-current", "page");
    else profBtn.removeAttribute("aria-current");
    profBtn.innerHTML = profileAvatarHtml(17);
  }

  const footProf = navEl.querySelector(".nav-profile");
  if (footProf) {
    if (view === "settings") footProf.setAttribute("aria-current", "page");
    else footProf.removeAttribute("aria-current");
    const av = footProf.querySelector(".nav-profile-avatar");
    const nm = footProf.querySelector(".nav-profile-name");
    const sb = footProf.querySelector(".nav-profile-sub");
    if (av) av.innerHTML = profileAvatarHtml(18);
    if (nm) nm.textContent = displayName;
    if (sb) sb.textContent = subLine;
  }
}

function patchModalHost(existingModal, newModal, options = {}) {
  if (!existingModal || !newModal) return;
  const curCard = existingModal.querySelector(".signup-modal");
  const nextCard = newModal.querySelector(".signup-modal");
  if (curCard && nextCard) {
    // Modal is already open — patch inner sections in place so it NEVER double-animates or flickers!
    const curHead = curCard.querySelector("#signup-modal-head-text");
    const nextHead = nextCard.querySelector("#signup-modal-head-text");
    if (curHead && nextHead && curHead.innerHTML !== nextHead.innerHTML) {
      curHead.innerHTML = nextHead.innerHTML;
    }
    const curClose = curCard.querySelector(".signup-modal-close");
    if (curClose) curClose.disabled = Boolean(state.authBusy);
    const curLoader = curCard.querySelector("#signup-modal-loader");
    const nextLoader = nextCard.querySelector("#signup-modal-loader");
    if (curLoader && nextLoader && curLoader.innerHTML !== nextLoader.innerHTML) {
      curLoader.innerHTML = nextLoader.innerHTML;
    }
    if (!options.loaderOnly) {
      const curBody = curCard.querySelector("#signup-modal-body");
      const nextBody = nextCard.querySelector("#signup-modal-body");
      if (curBody && nextBody && curBody.innerHTML !== nextBody.innerHTML) {
        curBody.innerHTML = nextBody.innerHTML;
      }
    }
  } else if (existingModal.innerHTML !== newModal.innerHTML) {
    existingModal.innerHTML = newModal.innerHTML;
  }
}

function scrollContentToTop(mainEl) {
  const el = mainEl || document.querySelector(".dash-main");
  if (el) {
    try { el.scrollTo({ top: 0, behavior: "instant" }); } catch { el.scrollTop = 0; }
    el.scrollTop = 0;
  }
  try { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); } catch { window.scrollTo(0, 0); }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function render(options = {}) {
  const root = document.getElementById("app");
  if (options.modalOnly) {
    const existingModal = root.querySelector("#signup-modal-host");
    if (existingModal) {
      const tpl = document.createElement("template");
      tpl.innerHTML = `<div id="signup-modal-host">${signupModalHtml()}</div>`;
      patchModalHost(existingModal, tpl.content.firstElementChild, options);
      if (options.focus) {
        const target = document.querySelector(options.focus);
        if (target) target.focus();
      }
      mountTurnstileIfNeeded();
      return;
    }
  }

  let html = "";
  if (state.loading) html = loadingBlock(state.loadingText || "Loading lessons…");
  else if (state.bootError) {
    html = shell(`
      <p class="kicker">Cannot open the lessons</p>
      <h1>The lesson list did not load.</h1>
      <p class="lede">Open this app through a local server or a hosted link. Opening the file directly blocks the lesson files.</p>`);
  } else if (state.route.view === "progress") html = progressHtml();
  else if (state.route.view === "settings") html = settingsHtml();
  else if (state.route.view === "admin") html = window.LuzzuAdmin ? window.LuzzuAdmin.renderView() : homeHtml();
  else if (state.route.view === "mistakes") html = mistakesHtml();
  else if (state.route.view === "play") html = window.LuzzuGames ? window.LuzzuGames.renderView() : homeHtml();
  else if (state.route.view === "reference") html = referenceHtml();
  else if (state.route.view === "lesson") html = lessonHtml();
  else html = homeHtml();

  hideWordTooltip();
  const shouldScrollTop = Boolean(state.resetMainScroll || options.scrollTop);
  state.resetMainScroll = false;
  const existingFrame = root.querySelector(".dash-frame");
  const existingMain = existingFrame?.querySelector(".dash-main");
  const prevScroll = existingMain ? existingMain.scrollTop : 0;

  if (existingFrame && existingMain && html.includes('class="dash-frame"')) {
    // Persistent shell update: keep .dash-nav (sidebar + mobile header + floating dock) alive for silky transitions!
    const tpl = document.createElement("template");
    tpl.innerHTML = html.trim();
    const newMain = tpl.content.querySelector(".dash-main");
    const newRight = tpl.content.querySelector(".dash-right");
    const newModal = tpl.content.querySelector("#signup-modal-host");

    syncPersistentNav(existingFrame.querySelector(".dash-nav"));
    if (newMain) existingMain.innerHTML = newMain.innerHTML;
    const existingRight = existingFrame.querySelector(".dash-right");
    if (existingRight && newRight && existingRight.innerHTML !== newRight.innerHTML) {
      existingRight.innerHTML = newRight.innerHTML;
    }
    patchModalHost(root.querySelector("#signup-modal-host"), newModal, options);
    if (shouldScrollTop) {
      scrollContentToTop(existingMain);
      requestAnimationFrame(() => scrollContentToTop(existingMain));
    } else {
      existingMain.scrollTop = prevScroll;
    }
    initFluidCards(existingMain);
  } else {
    root.innerHTML = html;
    const nextMain = root.querySelector(".dash-main");
    if (shouldScrollTop) {
      scrollContentToTop(nextMain);
      requestAnimationFrame(() => scrollContentToTop(nextMain));
    } else if (nextMain) {
      nextMain.scrollTop = prevScroll;
    }
    initFluidCards(nextMain);
  }
  setTitle();
  mountTurnstileIfNeeded();
  if (state.route.view === "reference" && state.route.anchor) {
    document.getElementById(`ref-${state.route.anchor}`)?.scrollIntoView({ block: "start" });
  }
  if (!options.focus) return;
  const target = document.querySelector(options.focus);
  if (!target) return;
  try {
    target.focus({ preventScroll: shouldScrollTop });
  } catch {
    target.focus();
  }
  if (options.scroll && !shouldScrollTop) target.scrollIntoView({ block: "center" });
}

function flipCard() {
  const flip = document.querySelector(".flip");
  if (!flip) return;
  const deckEl = flip.closest(".card-deck-stack");
  if (deckEl) deckEl.classList.remove("is-dealing-in", "is-sending-back", "is-sending-left");
  state.flipped = !state.flipped;
  flip.classList.toggle("is-flipped", state.flipped);
  flip.setAttribute("aria-pressed", String(state.flipped));
  const faces = flip.querySelectorAll(".face");
  setFaceHidden(faces[0], state.flipped);
  setFaceHidden(faces[1], !state.flipped);
  document.querySelector(".card-dock")?.classList.toggle("is-revealed", state.flipped);
}

function setFaceHidden(face, hidden) {
  if (!face) return;
  if (hidden) face.setAttribute("aria-hidden", "true");
  else face.removeAttribute("aria-hidden");
}

function pickOption(index) {
  const quiz = state.quiz;
  if (!quiz || quiz.checked || quiz.finished) return;
  const item = quiz.items[quiz.index];
  if (!item || index < 0 || index >= item.options.length) return;
  quiz.picked = index;
  quiz.note = "";
  document.querySelectorAll(".option").forEach((button) => {
    const picked = Number(button.dataset.index) === index;
    button.classList.toggle("is-picked", picked);
    button.setAttribute("aria-pressed", String(picked));
  });
  document.querySelector(".form-note")?.remove();
}

function mistakesHtml() {
  const q = state.quiz;
  if (!q || !q.items.length) {
    return shell(`
      <p class="kicker">Mistake Vault</p>
      <h1 class="page-title">All caught up!</h1>
      <p class="lede">You have no missed questions waiting for review. Keep practicing lessons to earn XP.</p>
      <a class="btn btn-primary" href="#/">Back to Dashboard</a>`);
  }
  if (q.finished) {
    return shell(`
      <p class="kicker">Mistake Vault · Complete</p>
      <h1 class="page-title">Prosit!</h1>
      <p class="lede">You cleared ${q.correct} of ${q.items.length} items and earned <strong>+${q.xpEarned || 0} XP</strong>.</p>
      <a class="btn btn-primary" href="#/">Back to Dashboard</a>`);
  }
  return shell(`
    <p class="kicker">Mistake Vault · 2× XP</p>
    <h1 class="page-title">Clear your mistakes</h1>
    ${quizBlock()}`);
}

function checkChoice() {
  const quiz = state.quiz;
  if (!quiz || quiz.checked || quiz.finished) return;
  const item = quiz.items[quiz.index];
  if (quiz.picked == null) {
    quiz.note = "Choose an answer first.";
    render({ focus: "[data-action='check-choice']" });
    return;
  }
  const picked = item.options[quiz.picked];
  const right = normalize(picked) === normalize(item.answer);
  quiz.checked = true;
  quiz.outcome = right ? "right" : "wrong";
  quiz.note = "";
  if (right) {
    quiz.correct += 1;
    quiz.combo = (quiz.combo || 0) + 1;
    const bonus = quiz.combo >= 5 ? 5 : quiz.combo >= 3 ? 2 : 0;
    const pts = (item.isMistakeReview ? 10 : 5) + bonus;
    quiz.xpEarned = (quiz.xpEarned || 0) + pts;
    awardXp(pts);
    if (item.isMistakeReview) clearMistake(item);
  } else {
    quiz.combo = 0;
    if (!item.isMistakeReview) recordMistake(item);
  }
  render({ focus: "[data-action='next']" });
}

function checkText(raw) {
  const quiz = state.quiz;
  if (!quiz || quiz.checked || quiz.finished) return;
  const value = String(raw || "").trim();
  if (!value) {
    quiz.note = "Write an answer first.";
    render({ focus: "#answer" });
    return;
  }
  const item = quiz.items[quiz.index];
  const right = matches(value, item.accept);
  quiz.checked = true;
  quiz.given = value;
  quiz.outcome = right ? "right" : "wrong";
  quiz.note = "";
  if (right) {
    quiz.correct += 1;
    quiz.combo = (quiz.combo || 0) + 1;
    const bonus = quiz.combo >= 5 ? 5 : quiz.combo >= 3 ? 2 : 0;
    const pts = (item.isMistakeReview ? 10 : 5) + bonus;
    quiz.xpEarned = (quiz.xpEarned || 0) + pts;
    awardXp(pts);
    if (item.isMistakeReview) clearMistake(item);
  } else {
    quiz.combo = 0;
    if (!item.isMistakeReview) recordMistake(item);
  }
  render({ focus: "[data-action='next']" });
}

function nextItem() {
  const quiz = state.quiz;
  if (!quiz || !quiz.checked) return;
  quiz.index += 1;
  quiz.picked = null;
  quiz.checked = false;
  quiz.outcome = "";
  quiz.given = "";
  quiz.note = "";
  if (quiz.index >= quiz.items.length) {
    quiz.finished = true;
    const total = quiz.items.length;
    quiz.percent = total ? Math.round((quiz.correct / total) * 100) : 0;
    quiz.stars = starsFor(quiz.percent);
    if (quiz.section === "mistakes") {
      render({ focus: ".page-title", scrollTop: true });
      return;
    }
    const completionXp = quiz.percent === 100 ? 25 : 15;
    quiz.xpEarned = (quiz.xpEarned || 0) + completionXp;
    awardXp(completionXp);
    quiz.saved = saveResult(state.lesson.lesson_id, quiz.section, quiz.percent);
    quiz.record = { mode: cloudConfig() ? (state.account ? "saving" : "ask") : "off", error: "" };
    render({ focus: ".result-score", scrollTop: true });
    if (quiz.record.mode === "saving") void saveAttempt();
    return;
  }
  render({ focus: "#prompt", scrollTop: true });
}

function rateCard(learning) {
  if (state.cardAnimating) return;
  const card = state.deck[state.cardIndex];
  if (!card) return;
  state.cardAnimating = true;
  const deckEl = document.querySelector(".card-deck-stack");
  if (deckEl) {
    deckEl.classList.remove("is-dealing-in");
    deckEl.classList.add(learning ? "is-sending-left" : "is-sending-back");
  }

  window.setTimeout(() => {
    setWeak(state.lesson.lesson_id, card.maltese, learning);
    if (learning) state.deckLearning = (state.deckLearning || 0) + 1;
    else state.deckKnown = (state.deckKnown || 0) + 1;
    awardXp(2);
    state.cardIndex += 1;
    state.flipped = false;
    state.cardAnimating = false;
    const finishedDeck = state.cardIndex >= state.deck.length;
    state.cardDealing = !finishedDeck;
    if (finishedDeck) markCardsReviewed(state.lesson.lesson_id);
    render({ focus: "#card-status", scrollTop: finishedDeck });
    state.cardDealing = false;
    if (!finishedDeck) {
      const nextDeck = document.querySelector(".card-deck-stack.is-dealing-in");
      const nextFlip = nextDeck?.querySelector(".flip");
      const clearDeal = () => nextDeck?.classList.remove("is-dealing-in");
      if (nextFlip) nextFlip.addEventListener("animationend", clearDeal, { once: true });
      window.setTimeout(clearDeal, 420);
    }
  }, 210);
}

function cleanName(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 24);
}

async function shareScore(form) {
  const quiz = state.quiz;
  const url = leaderboardUrl();
  if (!quiz || quiz.share === "sending" || quiz.share === "sent" || !url) return;
  const nickname = cleanName(new FormData(form).get("nickname"));
  if (!nickname) {
    quiz.share = "name";
    render({ focus: "#nickname" });
    return;
  }
  const store = loadStore();
  store.nickname = nickname;
  writeStore(store);
  quiz.share = "sending";
  render();
  try {
    await fetch(url, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        nickname,
        lessonId: state.lesson.lesson_id,
        lessonTitle: state.lesson.title,
        section: quiz.section,
        percent: quiz.percent,
        stars: quiz.stars,
        completedAt: new Date().toISOString(),
      }),
    });
    quiz.share = "sent";
  } catch {
    quiz.share = "error";
  }
  render({ focus: "#share-status" });
}

function onClick(event) {
  const el = event.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  if (action === "flip") {
    flipCard();
    return;
  }
  if (action.startsWith("game-") && window.LuzzuGames?.handleAction(action, el)) {
    return;
  }
  if (action.startsWith("admin-") && window.LuzzuAdmin?.handleAction(action, el, event)) {
    return;
  }
  if (action === "open-delete-account") {
    state.authMode = "delete-account";
    state.signupOpen = true;
    state.authMessage = null;
    render({ modalOnly: true });
    return;
  }
  if (action === "mfa-start-enroll") {
    void startMfaEnroll();
    return;
  }
  if (action === "mfa-cancel-enroll") {
    void cancelMfaEnroll();
    return;
  }
  if (action === "mfa-disable") {
    void disableMfa();
    return;
  }
  if (action === "open-signin") {
    state.authMode = state.pendingOAuthUser ? "complete-oauth" : "signin";
    state.signupOpen = true;
    state.authMessage = null;
    state.showPassword = false;
    if (state.deleteState === "done") state.deleteState = "idle";
    render({ modalOnly: true, focus: state.pendingOAuthUser ? "#auth-first-name" : "#auth-email" });
    return;
  }
  if (action === "open-signup") {
    state.authMode = state.pendingOAuthUser ? "complete-oauth" : "signup";
    state.signupOpen = true;
    state.authMessage = null;
    state.showPassword = false;
    if (state.deleteState === "done") state.deleteState = "idle";
    render({ modalOnly: true, focus: state.pendingOAuthUser ? "#auth-first-name" : "#first-name" });
    return;
  }
  if (action === "open-change-password") {
    state.authMode = "reset-password";
    state.signupOpen = true;
    state.authMessage = null;
    state.showPassword = false;
    render({ modalOnly: true, focus: "#auth-new-password" });
    return;
  }
  if (action === "close-signup") {
    if (state.authBusy) return;
    state.signupOpen = false;
    state.isRecoverySession = false;
    state.authMessage = null;
    render({ modalOnly: true });
    return;
  }
  if (action === "close-signup-backdrop") {
    if (event.target === el && !state.authBusy) {
      state.signupOpen = false;
      state.isRecoverySession = false;
      state.authMessage = null;
      render({ modalOnly: true });
    }
    return;
  }
  if (action === "auth-tab") {
    if (state.authBusy) return;
    const next = el.dataset.mode || "signin";
    if (["signin", "signup", "forgot"].includes(next)) {
      captureAuthDraft();
      state.authMode = next;
      state.authMessage = null;
      state.showPassword = false;
      render({ modalOnly: true, focus: next === "signup" ? "#first-name" : (next === "forgot" ? "#auth-reset-email" : "#auth-email") });
    }
    return;
  }
  if (action === "toggle-pw") {
    const wrap = el.closest(".pw-wrap");
    const input = wrap?.querySelector("input");
    if (input) {
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      state.showPassword = reveal;
      el.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
      el.innerHTML = icon(reveal ? "eyeOff" : "eye", 16);
      input.focus();
    }
    return;
  }
  if (action === "social-auth") {
    const provider = el.dataset.provider || "";
    if (provider) void signInWithSocial(provider);
    return;
  }
  if (action === "auth-resend") {
    void resendConfirmationEmail();
    return;
  }
  if (action === "sign-out") {
    void signOutAccount();
    return;
  }
  if (action === "toggle-avatar-picker") {
    state.avatarPickerOpen = !state.avatarPickerOpen;
    state.avatarError = "";
    render();
    return;
  }
  if (action === "avatar-upload-trigger") {
    const input = document.getElementById("avatar-file-input");
    if (input) input.click();
    return;
  }
  if (action === "set-avatar-mascot") {
    const id = el.dataset.mascot || "";
    if (id) saveProfileAvatar({ type: "mascot", value: id }, { toast: "Avatar updated!" });
    return;
  }
  if (action === "set-avatar-google") {
    if (state.account?.googleAvatar) {
      saveProfileAvatar({ type: "url", value: state.account.googleAvatar }, { toast: "Google photo applied!" });
    }
    return;
  }
  if (action === "avatar-remove-photo") {
    saveProfileAvatar({ type: "emblem", value: currentEmblem() }, { toast: "Profile photo removed" });
    return;
  }
  if (action === "dismiss-signup") {
    state.signupDismissed = true;
    render();
    return;
  }
  if (action === "learn-next") {
    const total = Number(el.dataset.total) || 1;
    state.learnStep = Math.min(total - 1, (state.learnStep || 0) + 1);
    if (state.learnStep === total - 1 && state.lesson?.lesson_id) {
      state.learnXpToast = markLearnDone(state.lesson.lesson_id);
    }
    state.resetMainScroll = true;
    render();
    return;
  }
  if (action === "learn-prev") {
    state.learnStep = Math.max(0, (state.learnStep || 0) - 1);
    state.resetMainScroll = true;
    render();
    return;
  }
  if (action === "learn-goto") {
    state.learnStep = Number(el.dataset.step) || 0;
    state.resetMainScroll = true;
    render();
    return;
  }
  if (action === "learn-mode") {
    state.learnMode = el.dataset.mode === "all" ? "all" : "steps";
    render();
    return;
  }
  if (action === "learn-warmup") {
    const wkey = el.dataset.wkey;
    const opt = el.dataset.opt;
    if (wkey && opt != null) {
      state.warmupPicked[wkey] = opt;
      render();
    }
    return;
  }
  if (action === "learn-finish") {
    if (state.lesson?.lesson_id) markLearnDone(state.lesson.lesson_id);
    state.resetMainScroll = true;
    const nextHref = el.dataset.next || `#/lesson/${state.lesson?.lesson_id || 1}/cards`;
    location.hash = nextHref;
    return;
  }
  if (action === "toggle-bubble") {
    const key = el.dataset.key;
    if (key) {
      state.readingEn[key] = !state.readingEn[key];
      render();
    }
    return;
  }
  if (action === "toggle-all-bubbles") {
    const base = el.dataset.base || "";
    const count = Number(el.dataset.count) || 0;
    const keys = Array.from({ length: count }, (_, i) => `${base}:${i}`);
    const allOn = keys.length > 0 && keys.every((k) => Boolean(state.readingEn[k]));
    keys.forEach((k) => { state.readingEn[k] = !allOn; });
    render();
    return;
  }
  if (action === "toggle-passage-en") {
    const key = el.dataset.key;
    if (key) {
      state.readingEn[key] = el.dataset.lang === "en";
      render();
    }
    return;
  }
  if (action === "ftree-mode") {
    const mode = el.dataset.mode === "chart" ? "chart" : "stacked";
    const sheet = el.closest(".ftree-sheet");
    if (sheet) {
      sheet.dataset.mobileView = mode;
      sheet.querySelectorAll("[data-action='ftree-mode']").forEach((btn) => {
        const active = btn.dataset.mode === mode;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }
    return;
  }
  if (action === "preview-flip") {
    state.preview.flipped = !state.preview.flipped;
    render({ focus: "[data-action='preview-flip']" });
    return;
  }
  if (action === "preview-next") {
    if (state.preview.index + 1 < PREVIEW_CARDS.length) {
      state.preview.index += 1;
      state.preview.flipped = false;
    } else {
      state.preview.completed = true;
      try { localStorage.setItem("ilmalti.previewCompleted", "1"); } catch {}
    }
    render();
    return;
  }
  if (action === "preview-dismiss") {
    state.preview.dismissed = true;
    render();
    return;
  }
  if (action === "preview-reopen") {
    state.preview = { index: 0, flipped: false, completed: false, dismissed: false };
    render();
    return;
  }
  if (action === "scroll-top") {
    window.scrollTo({ top: 0, behavior: "smooth" });
    document.querySelector(".dash-main")?.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  if (action === "letter-info") {
    toggleLetterPopover(el.dataset.letter, el);
    return;
  }
  if (action === "letter-close") {
    closeLetterPopover();
    return;
  }
  if (action === "toggle-phonetics") {
    state.showPhonetics = !state.showPhonetics;
    try { localStorage.setItem("ilmalti.phonetics", state.showPhonetics ? "1" : "0"); } catch {}
    render({ focus: "[data-action='toggle-phonetics']" });
    return;
  }
  if (action === "reset-local") {
    if (window.confirm("Clear all locally saved lesson scores and preview progress?")) {
      try {
        localStorage.removeItem("ilmalti.v1");
        localStorage.removeItem("ilmalti.previewCompleted");
      } catch {}
      state.preview = { index: 0, flipped: false, completed: false, dismissed: false };
      render();
    }
    return;
  }
  if (action === "set-pace") {
    try { localStorage.setItem("ilmalti.pace", el.dataset.pace || "normali"); } catch {}
    render();
    return;
  }
  if (action === "set-emblem") {
    const em = el.dataset.emblem || "sailboat";
    saveProfileAvatar({ type: "emblem", value: em }, { toast: "Emblem updated!" });
    return;
  }
  if (action === "sandbox-key") {
    const input = document.getElementById("sandbox-input");
    if (input) {
      const ch = el.dataset.key || "";
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value = input.value.slice(0, start) + ch + input.value.slice(end);
      input.focus();
      input.setSelectionRange(start + ch.length, start + ch.length);
    }
    return;
  }
  if (action === "answer-key") {
    const input = document.getElementById("answer");
    if (input) {
      const ch = el.dataset.key || "";
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value = input.value.slice(0, start) + ch + input.value.slice(end);
      input.focus();
      input.setSelectionRange(start + ch.length, start + ch.length);
      syncLiveGap(input.value);
      input.classList.remove("is-inserted");
      void input.offsetWidth;
      input.classList.add("is-inserted");
      if (state.quiz?.note) {
        state.quiz.note = "";
        document.querySelector(".form-note")?.remove();
      }
    }
    return;
  }
  if (action === "sandbox-clear") {
    const input = document.getElementById("sandbox-input");
    if (input) {
      input.value = "";
      input.focus();
    }
    return;
  }
  if (action === "export-json") {
    const data = JSON.stringify(loadStore(), null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "luzzu-progress.json";
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  if (action === "pick-passage") {
    const targetIdx = Number(el.dataset.index);
    const q = state.quiz;
    if (q && !q.finished) {
      const firstQ = q.items.findIndex((it) => it.passageIndex === targetIdx);
      if (firstQ !== -1) {
        q.index = firstQ;
        q.picked = null;
        q.checked = false;
        q.note = "";
        state.resetMainScroll = true;
        render();
      }
    }
    return;
  }
  if (action === "pick") {
    pickOption(Number(el.dataset.index));
    return;
  }
  if (action === "check-choice") {
    checkChoice();
    return;
  }
  if (action === "next") {
    nextItem();
    return;
  }
  if (action === "still" || action === "knew") {
    rateCard(action === "still");
    return;
  }
  if (action === "retry") {
    startSection(state.section);
    window.scrollTo(0, 0);
    state.resetMainScroll = true;
    render();
    return;
  }
  if (action === "face") {
    state.faceFirst = el.dataset.face === "en" ? "en" : "mt";
    state.flipped = false;
    render();
    return;
  }
  if (action === "record-close") {
    if (state.quiz) state.quiz.record = { mode: "closed", error: "" };
    render();
    return;
  }
  if (action === "delete-ask") {
    state.authMode = "delete-account";
    state.signupOpen = true;
    state.authMessage = null;
    render({ modalOnly: true });
    return;
  }
  if (action === "delete-cancel") {
    state.deleteState = "idle";
    render();
    return;
  }
  if (action === "delete-confirm") {
    void deleteRecord();
    return;
  }
  if (action === "direction") {
    if (!state.quiz || state.quiz.index > 0 || state.quiz.checked) return;
    state.direction = el.dataset.dir === "to-en" ? "to-en" : "to-mt";
    startSection("translate");
    render();
  }
}

function onSubmit(event) {
  const form = event.target.closest("form[data-action]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.action === "check-text") {
    checkText(new FormData(form).get("answer"));
    return;
  }
  if (form.dataset.action.startsWith("admin-") && window.LuzzuAdmin?.handleSubmit(form)) {
    return;
  }
  if (form.dataset.action === "share") void shareScore(form);
  if (form.dataset.action === "auth-signin") void signInWithEmail(form);
  if (form.dataset.action === "auth-forgot") void sendPasswordReset(form);
  if (form.dataset.action === "auth-complete-oauth") void completeOAuthProfile(form);
  if (form.dataset.action === "auth-update-password") void updatePassword(form);
  if (form.dataset.action === "auth-mfa-verify") void verifyMfaSignIn(form);
  if (form.dataset.action === "auth-delete-account") void deleteAccountFromModal(form);
  if (form.dataset.action === "mfa-confirm-enroll") void confirmMfaEnroll(form);
  if (form.dataset.action === "record") void createRecord(form, "result");
  if (form.dataset.action === "record-progress") void createRecord(form, "progress");
}

function onKeydown(event) {
  if (event.key === "Enter" && event.target?.matches?.("#admin-user-search, #admin-log-search, #admin-archive-search")) {
    event.preventDefault();
    window.LuzzuAdmin?.handleAction("admin-apply-filters", event.target, event);
    return;
  }
  if (event.key === "Escape" && state.signupOpen) {
    if (!state.authBusy) {
      state.signupOpen = false;
      state.authMessage = null;
      render({ modalOnly: true });
    }
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const typing = event.target.closest("input, textarea");
  const quiz = state.quiz;
  if (!quiz || quiz.finished) return;
  const item = quiz.items[quiz.index];
  if (!item || item.kind !== "choice") return;
  if (!typing && !quiz.checked) {
    const key = event.key.toLowerCase();
    let index = -1;
    if (/^[1-9]$/.test(event.key)) index = Number(event.key) - 1;
    const letter = "abcdefghi".indexOf(key);
    if (letter >= 0) index = letter;
    if (index >= 0 && index < item.options.length) {
      event.preventDefault();
      pickOption(index);
      return;
    }
  }
  if (event.key === "Enter" && !typing) {
    event.preventDefault();
    if (quiz.checked) nextItem();
    else checkChoice();
  }
}

function cloudConfig() {
  const url = String(state.config?.supabaseUrl || "").trim();
  const key = String(state.config?.supabaseAnonKey || "").trim();
  if (!/^https:\/\//i.test(url) || key.length < 20) return null;
  return { url, key };
}

const PENDING_PROFILE_KEY = "ilmalti.pendingProfile";
const AUTH_RETURN_HASH_KEY = "ilmalti.authReturnHash";

let supabaseClient = null;
let authListenerBound = false;
let authProvidersPromise = null;

function authRedirectUrl() {
  return `${window.location.origin}${window.location.pathname}`;
}

async function fetchAuthProviders() {
  if (state.authProviders) return state.authProviders;
  const config = cloudConfig();
  if (!config) return null;
  if (!authProvidersPromise) {
    authProvidersPromise = fetch(`${config.url.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: config.key },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        state.authProviders = data?.external && typeof data.external === "object" ? data.external : {};
        return state.authProviders;
      })
      .catch(() => {
        state.authProviders = {};
        return state.authProviders;
      });
  }
  return authProvidersPromise;
}

async function cloud() {
  const config = cloudConfig();
  if (!config) return null;
  if (!supabaseClient) {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    supabaseClient = createClient(config.url, config.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "implicit",
        storageKey: "mh.auth",
      },
    });
  }
  if (!authListenerBound && supabaseClient) {
    authListenerBound = true;
    supabaseClient.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        state.isRecoverySession = true;
        state.authMode = "reset-password";
        state.signupOpen = true;
        state.authMessage = null;
        if (!state.loading) render({ modalOnly: true, focus: "#auth-new-password" });
      }
    });
  }
  return supabaseClient;
}

function parseAuthUrlParams() {
  const search = new URLSearchParams(window.location.search || "");
  const rawHash = (window.location.hash || "").replace(/^#/, "");
  const hashIsAuth = /^(access_token|refresh_token|error|error_code|error_description|type|token_hash|code)=/.test(rawHash)
    || /[&](access_token|error_description|type)=/.test(rawHash);
  const hash = hashIsAuth ? new URLSearchParams(rawHash) : new URLSearchParams();
  const get = (k) => search.get(k) || hash.get(k) || "";
  return {
    code: get("code"),
    tokenHash: get("token_hash"),
    type: get("type"),
    accessToken: get("access_token"),
    error: get("error"),
    errorCode: get("error_code"),
    errorDescription: get("error_description"),
    hasCallback: Boolean(get("code") || get("token_hash") || get("access_token") || hashIsAuth),
  };
}

function personName(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function splitFullName(fullName, given, family) {
  const g = personName(given);
  const f = personName(family);
  if (g && f) return { firstName: g, lastName: f };
  const parts = personName(fullName).split(" ").filter(Boolean);
  if (parts.length >= 2) {
    return { firstName: g || parts[0], lastName: f || parts.slice(1).join(" ") };
  }
  return { firstName: g || parts[0] || "", lastName: f || "" };
}

function providerLabel(user) {
  const raw = String(user?.app_metadata?.provider || "").toLowerCase();
  if (raw === "google") return "Google";
  if (raw === "apple") return "Apple";
  if (raw === "facebook") return "Facebook";
  if (raw === "github") return "GitHub";
  if (raw === "email") return "Email";
  return "";
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function readPendingProfile() {
  try {
    return JSON.parse(localStorage.getItem(PENDING_PROFILE_KEY) || "null");
  } catch {
    return null;
  }
}

function writePendingProfile(profile) {
  try {
    if (profile) localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(profile));
    else localStorage.removeItem(PENDING_PROFILE_KEY);
  } catch {}
}

function captureAuthDraft() {
  const modal = document.getElementById("signup-modal-body");
  if (!modal) return;
  const first = modal.querySelector("[name='first_name']")?.value;
  const last = modal.querySelector("[name='last_name']")?.value;
  const email = modal.querySelector("[name='email']")?.value;
  const gdpr = modal.querySelector("[name='gdpr']");
  if (typeof first === "string") state.authDraft.firstName = first;
  if (typeof last === "string") state.authDraft.lastName = last;
  if (typeof email === "string") state.authDraft.email = email;
  if (gdpr) state.authDraft.gdpr = gdpr.checked === true;
}

let turnstileScriptLoaded = false;
let turnstileWidgetId = null;

function mountTurnstileIfNeeded() {
  const siteKey = String(state.config?.turnstileSiteKey || "").trim();
  if (!siteKey) return;
  const slot = document.getElementById("auth-turnstile");
  if (!slot || slot.dataset.mounted === "1") return;
  slot.dataset.mounted = "1";
  state.turnstileToken = "";
  const doRender = () => {
    if (!window.turnstile || !document.getElementById("auth-turnstile")) return;
    try {
      turnstileWidgetId = window.turnstile.render("#auth-turnstile", {
        sitekey: siteKey,
        theme: "light",
        callback: (token) => { state.turnstileToken = token || ""; },
        "expired-callback": () => { state.turnstileToken = ""; },
        "error-callback": () => { state.turnstileToken = ""; },
      });
    } catch {}
  };
  if (window.turnstile) {
    doRender();
    return;
  }
  if (!turnstileScriptLoaded) {
    turnstileScriptLoaded = true;
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.defer = true;
    s.onload = doRender;
    document.head.appendChild(s);
  }
}

function resetTurnstile() {
  state.turnstileToken = "";
  if (window.turnstile && turnstileWidgetId != null) {
    try { window.turnstile.reset(turnstileWidgetId); } catch {}
  }
}

function captchaOptions() {
  const siteKey = String(state.config?.turnstileSiteKey || "").trim();
  if (!siteKey || !state.turnstileToken) return {};
  return { captchaToken: state.turnstileToken };
}

async function logSecurityEvent(eventType, severity = "info", actorEmail = "", details = {}) {
  try {
    const client = await cloud();
    if (!client) return;
    if (eventType === "auth_signin_failed") {
      await client.rpc("log_failed_signin", {
        p_email: actorEmail || null,
        p_reason: String(details?.reason || "invalid_credentials").slice(0, 120),
      });
      return;
    }
    await client.rpc("log_event", {
      p_event_type: eventType,
      p_severity: severity,
      p_actor_email: actorEmail || state.account?.email || null,
      p_details: details || {},
    });
  } catch {}
}

async function fetchLearnerRow(client, userId) {
  let { data, error } = await client
    .from("learners")
    .select("id, first_name, last_name, email, role, status, gdpr_accepted")
    .eq("id", userId)
    .maybeSingle();
  // Backward-compatible fallback if user hasn't run the new schema.sql migration yet
  if (error && /role|status|column/i.test(String(error.message || ""))) {
    const fallback = await client
      .from("learners")
      .select("id, first_name, last_name, email, gdpr_accepted")
      .eq("id", userId)
      .maybeSingle();
    data = fallback.data;
    error = fallback.error;
  }
  return { row: data, error };
}

async function refreshMfaStatus(client) {
  state.mfaEnrolled = false;
  state.mfaFactorId = "";
  try {
    const { data } = await client.auth.mfa.listFactors();
    const verified = (data?.totp || []).find((f) => f.status === "verified");
    if (verified) {
      state.mfaEnrolled = true;
      state.mfaFactorId = verified.id;
    }
  } catch {}
}

async function checkNeedsMfa(client) {
  try {
    const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.nextLevel === "aal2" && aal?.currentLevel !== "aal2") {
      const { data: factors } = await client.auth.mfa.listFactors();
      const totp = (factors?.totp || []).find((f) => f.status === "verified");
      if (totp) return totp.id;
    }
  } catch {}
  return "";
}

async function startMfaEnroll() {
  if (state.mfaBusy || !state.account) return;
  state.mfaBusy = "enroll";
  state.mfaError = "";
  render();
  try {
    const client = await cloud();
    // Clean up any abandoned unverified factors first
    const { data: existing } = await client.auth.mfa.listFactors();
    for (const f of (existing?.totp || [])) {
      if (f.status === "unverified") {
        await client.auth.mfa.unenroll({ factorId: f.id }).catch(() => null);
      }
    }
    const { data, error } = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Luzzu Authenticator",
    });
    if (error) throw error;
    state.mfaEnrollData = {
      id: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
    };
  } catch (err) {
    state.mfaError = authError(err);
  }
  state.mfaBusy = "";
  render();
}

async function cancelMfaEnroll() {
  const id = state.mfaEnrollData?.id;
  state.mfaEnrollData = null;
  state.mfaError = "";
  render();
  if (id) {
    try {
      const client = await cloud();
      if (client) await client.auth.mfa.unenroll({ factorId: id });
    } catch {}
  }
}

async function confirmMfaEnroll(form) {
  if (state.mfaBusy || !state.mfaEnrollData) return;
  const code = String(new FormData(form).get("code") || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) {
    state.mfaError = "Enter the 6-digit code from your authenticator app.";
    render();
    return;
  }
  state.mfaBusy = "verify";
  state.mfaError = "";
  render();
  try {
    const client = await cloud();
    const { data: ch, error: chErr } = await client.auth.mfa.challenge({ factorId: state.mfaEnrollData.id });
    if (chErr) throw chErr;
    const { error: verErr } = await client.auth.mfa.verify({
      factorId: state.mfaEnrollData.id,
      challengeId: ch.id,
      code,
    });
    if (verErr) throw verErr;
    state.mfaEnrolled = true;
    state.mfaFactorId = state.mfaEnrollData.id;
    state.mfaEnrollData = null;
    void logSecurityEvent("auth_mfa_enrolled", "info", state.account?.email);
    showToast("2-Step Verification enabled!");
  } catch (err) {
    state.mfaError = authError(err);
  }
  state.mfaBusy = "";
  render();
}

async function disableMfa() {
  if (state.mfaBusy || !state.mfaFactorId) return;
  if (!window.confirm("Disable 2-Step Verification (2FA) on your account?")) return;
  state.mfaBusy = "disable";
  state.mfaError = "";
  render();
  try {
    const client = await cloud();
    const { error } = await client.auth.mfa.unenroll({ factorId: state.mfaFactorId });
    if (error) throw error;
    state.mfaEnrolled = false;
    state.mfaFactorId = "";
    void logSecurityEvent("auth_mfa_unenrolled", "warn", state.account?.email);
    showToast("2-Step Verification disabled");
  } catch (err) {
    state.mfaError = authError(err);
  }
  state.mfaBusy = "";
  render();
}

async function verifyMfaSignIn(form) {
  if (state.authBusy || !state.mfaChallengeFactorId) return;
  const code = String(new FormData(form).get("code") || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) {
    state.authMessage = { tone: "error", text: "Enter the 6-digit code from your authenticator app." };
    render({ modalOnly: true, focus: "#auth-mfa-code" });
    return;
  }
  state.authBusy = "Verifying 2FA code…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    const { data: ch, error: chErr } = await client.auth.mfa.challenge({ factorId: state.mfaChallengeFactorId });
    if (chErr) throw chErr;
    const { error: verErr } = await client.auth.mfa.verify({
      factorId: state.mfaChallengeFactorId,
      challengeId: ch.id,
      code,
    });
    if (verErr) throw verErr;
    state.mfaChallengeFactorId = "";
    state.authBusy = "";
    state.signupOpen = false;
    state.authMode = "signin";
    state.authMessage = null;
    await restoreAccount();
    void logSecurityEvent("auth_mfa_verified", "info", state.account?.email);
    render();
    showToast(`Signed in as ${state.account?.firstName || "Learner"}!`);
    return;
  } catch (err) {
    state.authBusy = "";
    state.authMessage = { tone: "error", text: authError(err) };
    render({ modalOnly: true, focus: "#auth-mfa-code" });
  }
}

async function deleteAccountFromModal(form) {
  if (state.authBusy || !state.account) return;
  const confirmed = form.querySelector("[name='confirm_delete']")?.checked === true;
  const reason = String(new FormData(form).get("reason") || "user_requested").trim();
  if (!confirmed) {
    state.authMessage = { tone: "error", text: "Please tick the confirmation box before archiving and deleting your account." };
    render({ modalOnly: true, focus: "#record-status" });
    return;
  }
  state.authBusy = "Archiving & deleting account…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    let { error } = await client.rpc("archive_my_record", { p_reason: reason });
    // Fallback to zero-arg archive_my_record() if older SQL function is still deployed
    if (error && /could not find the function/i.test(String(error.message || ""))) {
      const fb = await client.rpc("archive_my_record");
      error = fb.error;
    }
    if (error) throw error;
    await client.auth.signOut();
    window.LuzzuAdmin?.reset();
    state.account = null;
    state.remoteScores = null;
    state.mfaEnrolled = false;
    state.mfaFactorId = "";
    state.mfaEnrollData = null;
    state.pendingOAuthUser = null;
    state.signupOpen = false;
    state.authBusy = "";
    state.authMode = "signin";
    state.authMessage = null;
    state.deleteState = "done";
    if (state.route.view === "admin") location.hash = "#/";
    render();
    showToast("Your account was archived and removed.");
    return;
  } catch (err) {
    state.authBusy = "";
    state.authMessage = { tone: "error", text: authError(err) };
    render({ modalOnly: true, focus: "#record-status" });
  }
}

function setAccount(row, user) {
  if (!row?.gdpr_accepted) {
    state.account = null;
    return;
  }
  const meta = user?.user_metadata || {};
  const googleAvatar = meta.avatar_url || meta.picture || "";
  state.account = {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    role: row.role === "admin" ? "admin" : "learner",
    status: row.status === "suspended" ? "suspended" : "active",
    provider: providerLabel(user),
    googleAvatar: /^https:\/\//i.test(googleAvatar) ? googleAvatar : "",
  };
  // Adopt cloud avatar or Google profile photo if this browser has no saved avatar for this account yet
  try {
    const key = avatarStorageKey(row.id);
    if (!localStorage.getItem(key)) {
      const cloudAv = meta.luzzu_avatar;
      if (cloudAv && cloudAv.type && cloudAv.value) {
        localStorage.setItem(key, JSON.stringify(cloudAv));
      } else if (state.account.googleAvatar) {
        localStorage.setItem(key, JSON.stringify({ type: "url", value: state.account.googleAvatar }));
      }
    }
  } catch {}
}

async function syncRemoteToLocal(client, userId) {
  try {
    const { data, error } = await client
      .from("scores")
      .select("lesson_id, lesson_title, section, percent, stars, completed_at")
      .eq("learner_id", userId)
      .order("completed_at", { ascending: true });
    if (error || !Array.isArray(data)) return;
    state.remoteScores = data;
    if (!data.length) return;
    const store = loadStore();
    let changed = false;
    data.forEach((row) => {
      const entry = lessonEntry(store, row.lesson_id);
      const cur = entry.sections[row.section];
      const pct = Number(row.percent) || 0;
      const stars = Number(row.stars) || 0;
      if (!cur || pct > (cur.bestPercent ?? -1)) {
        entry.sections[row.section] = {
          bestPercent: pct,
          bestStars: Math.max(stars, cur?.bestStars || 0),
          bestAt: row.completed_at || cur?.bestAt || new Date().toISOString(),
          attempts: Math.max(1, cur?.attempts || 0),
        };
        changed = true;
      }
    });
    if (changed) writeStore(store);
  } catch {}
}

async function ensureLearnerRow(client, user, profile) {
  const { row: existing } = await fetchLearnerRow(client, user.id);

  if (existing?.gdpr_accepted) {
    setAccount(existing, user);
    writePendingProfile(null);
    return;
  }

  const { error: profileError } = await client.from("learners").insert({
    id: user.id,
    first_name: profile.firstName,
    last_name: profile.lastName,
    email: profile.email,
    gdpr_accepted: true,
    gdpr_accepted_at: new Date().toISOString(),
  });
  if (profileError) throw profileError;
  setAccount({
    id: user.id,
    first_name: profile.firstName,
    last_name: profile.lastName,
    email: profile.email,
    role: "learner",
    status: "active",
    gdpr_accepted: true,
  }, user);
  const rows = localBestRows(user.id);
  if (rows.length) {
    await client.from("scores").insert(rows).catch(() => null);
  }
  state.remoteScores = null;
  writePendingProfile(null);
}

async function restoreAccount(prefetchedAuthUrl) {
  // Capture URL auth params BEFORE cloud() / Supabase initialize() can strip window.location.hash!
  const authUrl = prefetchedAuthUrl || parseAuthUrlParams();
  state.account = null;
  state.remoteScores = null;
  state.pendingOAuthUser = null;
  const client = await cloud();
  if (!client) return;
  // Prefetch enabled providers silently — never trigger an extra modal re-render!
  void fetchAuthProviders();

  const isRecovery = authUrl.type === "recovery" || state.isRecoverySession;
  if (isRecovery) state.isRecoverySession = true;

  const cleanAuthUrl = () => {
    let returnHash = window.location.hash;
    if (!returnHash || !returnHash.startsWith("#/")) {
      try { returnHash = sessionStorage.getItem(AUTH_RETURN_HASH_KEY) || "#/"; } catch { returnHash = "#/"; }
    }
    try { sessionStorage.removeItem(AUTH_RETURN_HASH_KEY); } catch {}
    try { history.replaceState(null, "", `${window.location.pathname}${returnHash}`); } catch {}
  };

  if (authUrl.error || authUrl.errorDescription) {
    cleanAuthUrl();
    const expired = authUrl.errorCode === "otp_expired" || /expired|invalid/i.test(authUrl.errorDescription || authUrl.error);
    state.isRecoverySession = false;
    state.authMode = expired ? "forgot" : "signin";
    state.signupOpen = true;
    state.authMessage = {
      tone: "error",
      text: expired
        ? "That link has expired or was already used. Enter your email below to request a fresh reset link."
        : authError({ message: authUrl.errorDescription || authUrl.error }),
    };
    return;
  }

  // Explicitly support token_hash (?token_hash=...&type=recovery|signup) and PKCE ?code=... links
  let callbackError = null;
  if (authUrl.tokenHash && authUrl.type) {
    try {
      const { error } = await client.auth.verifyOtp({
        token_hash: authUrl.tokenHash,
        type: authUrl.type,
      });
      if (error) callbackError = error;
    } catch (e) {
      callbackError = e;
    }
  } else if (authUrl.code) {
    try {
      const { data: existing } = await client.auth.getSession();
      if (!existing?.session) {
        const { error } = await client.auth.exchangeCodeForSession(authUrl.code);
        if (error) callbackError = error;
      }
    } catch (e) {
      callbackError = e;
    }
  }

  const { data } = await client.auth.getSession();
  const user = data?.session?.user;

  if (authUrl.hasCallback) cleanAuthUrl();

  if (!user) {
    if (callbackError || isRecovery) {
      state.isRecoverySession = false;
      state.authMode = "forgot";
      state.signupOpen = true;
      state.authMessage = {
        tone: "error",
        text: /verifier/i.test(String(callbackError?.message || ""))
          ? "Please open the reset link in the same browser you requested it from, or request a fresh link below."
          : authError(callbackError || { message: "That password reset link is invalid or expired. Request a new one below." }),
      };
    }
    return;
  }

  const recoveryActive = isRecovery || state.isRecoverySession;
  if (recoveryActive) {
    state.authMode = "reset-password";
    state.signupOpen = true;
    state.authMessage = null;
  }

  // Enforce 2FA challenge if user has MFA enrolled and session is still AAL1
  if (!recoveryActive) {
    const challengeFactor = await checkNeedsMfa(client);
    if (challengeFactor) {
      state.mfaChallengeFactorId = challengeFactor;
      state.authMode = "mfa-verify";
      state.signupOpen = true;
      state.authMessage = null;
      return;
    }
  }

  const { row, error } = await fetchLearnerRow(client, user.id);

  if (!error && row?.status === "suspended") {
    void logSecurityEvent("auth_suspended_blocked", "warn", row.email);
    await client.auth.signOut();
    state.authMode = "signin";
    state.signupOpen = true;
    state.authMessage = { tone: "error", text: "This account has been suspended by an administrator." };
    return;
  }

  if (!error && row?.gdpr_accepted) {
    setAccount(row, user);
    await Promise.all([
      syncRemoteToLocal(client, user.id),
      refreshMfaStatus(client),
    ]);
    if (authUrl.hasCallback && !recoveryActive) {
      const prov = providerLabel(user);
      void logSecurityEvent(prov === "Google" ? "auth_signin_google" : "auth_signin_email", "info", row.email, { provider: prov || "Email" });
      showToast(`Signed in as ${row.first_name}!`);
    }
    return;
  }

  // If user just confirmed email after signing up with GDPR consent, create their learner row automatically
  const pending = readPendingProfile();
  if (pending?.gdprAccepted && pending.firstName && pending.lastName && user.email && pending.email?.toLowerCase() === user.email.toLowerCase()) {
    try {
      await ensureLearnerRow(client, user, {
        firstName: pending.firstName,
        lastName: pending.lastName,
        email: user.email,
      });
      await syncRemoteToLocal(client, user.id);
      if (authUrl.hasCallback && !recoveryActive) showToast(`Welcome, ${pending.firstName}!`);
      return;
    } catch {}
  }

  // Incomplete anonymous session from older flow — sign out cleanly
  if (user.is_anonymous) {
    await client.auth.signOut();
    return;
  }

  // If this is a password reset session, stay in reset-password mode first; otherwise prompt profile completion
  if (!recoveryActive) {
    state.pendingOAuthUser = user;
    state.authMode = "complete-oauth";
    state.signupOpen = true;
    state.authMessage = null;
  }
}

function lessonTitleFor(id) {
  const meta = (state.index?.lessons || []).find((lesson) => Number(lesson.id) === Number(id));
  return meta?.title || state.lesson?.title || `Lesson ${id}`;
}

function localBestRows(learnerId) {
  const store = loadStore();
  const rows = [];
  Object.entries(store.lessons || {}).forEach(([id, entry]) => {
    Object.entries(entry.sections || {}).forEach(([section, row]) => {
      if (row?.bestPercent == null) return;
      rows.push({
        learner_id: learnerId,
        lesson_id: Number(id),
        lesson_title: lessonTitleFor(id),
        section,
        percent: row.bestPercent,
        stars: row.bestStars,
        completed_at: row.bestAt || new Date().toISOString(),
      });
    });
  });
  return rows;
}

function authError(error, providerName) {
  const text = String(error?.message || "");
  const code = String(error?.code || "");
  if (/unsupported provider|provider is not enabled/i.test(text)) {
    const label = providerName ? `${providerName[0].toUpperCase()}${providerName.slice(1)}` : "That social";
    return `${label} sign-in isn't enabled yet in your Supabase project (Authentication → Providers). Turn it on there, or continue with email below.`;
  }
  if (/invalid login credentials/i.test(text)) {
    return "Incorrect email or password. Try again, or click Forgot password.";
  }
  if (/email not confirmed/i.test(text)) {
    return "Please check your inbox and confirm your email address before signing in.";
  }
  if (/user already registered|already exists/i.test(text) || code === "23505" || /duplicate/i.test(text)) {
    return "An account with that email already exists. Switch to Sign in to access your saved progress.";
  }
  if (/pwned|compromised|leaked|breached/i.test(text)) {
    return "That password has appeared in a known data breach. Please choose a stronger, unique password.";
  }
  if (/captcha/i.test(text)) {
    return "Please complete the human verification check and try again.";
  }
  if (/totp|mfa|factor|invalid.*code|otp/i.test(text)) {
    return "Invalid or expired verification code. Check your authenticator app and try again.";
  }
  if (/password.*6|password.*8|weak password/i.test(text)) {
    return "Please choose a stronger password (at least 8 characters).";
  }
  if (/rate limit|too many requests|for security purposes/i.test(text)) {
    return "Too many attempts right now — please wait a moment and try again.";
  }
  if (/signups not allowed|signup.*disabled/i.test(text)) {
    return "Email sign-up is currently disabled in Supabase Authentication settings.";
  }
  if (/anonymous/i.test(text)) {
    return "The score is still saved on this device. Please sign in or create an account to sync.";
  }
  return text || "Something went wrong. Your progress is still saved on this device.";
}

function recordError(error) {
  return authError(error);
}

async function signInWithSocial(provider) {
  if (state.authBusy) return;
  captureAuthDraft();
  const label = provider === "google" ? "Google" : provider;
  state.authBusy = `Connecting to ${label}…`;
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const providers = await fetchAuthProviders();
    if (providers && Object.keys(providers).length && providers[provider] !== true) {
      throw new Error("Unsupported provider: provider is not enabled");
    }
    const client = await cloud();
    if (!client) throw new Error("Cloud account configuration is missing.");
    try { sessionStorage.setItem(AUTH_RETURN_HASH_KEY, window.location.hash || "#/"); } catch {}
    const { data, error } = await client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: authRedirectUrl(),
        queryParams: provider === "google" ? { prompt: "select_account" } : undefined,
      },
    });
    if (error) throw error;
    if (data?.url) {
      window.location.assign(data.url);
      return;
    }
    throw new Error("Could not start Google sign-in.");
  } catch (error) {
    state.authBusy = "";
    state.authMessage = { tone: "error", text: authError(error, provider) };
    render({ modalOnly: true, focus: "#record-status" });
  }
}

async function signInWithEmail(form) {
  if (state.authBusy) return;
  const fd = new FormData(form);
  const email = String(fd.get("email") || "").trim().slice(0, 120);
  const password = String(fd.get("password") || "");
  state.authDraft.email = email;
  if (!validEmail(email)) {
    state.authMessage = { tone: "error", text: "Please enter a valid email address." };
    render({ modalOnly: true, focus: "#auth-email" });
    return;
  }
  if (password.length < 6) {
    state.authMessage = { tone: "error", text: "Please enter your password (at least 6 characters)." };
    render({ modalOnly: true, focus: "#auth-password" });
    return;
  }
  state.authBusy = "Signing you in…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    if (!client) throw new Error("Cloud account configuration is missing.");
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
      options: captchaOptions(),
    });
    resetTurnstile();
    if (error) throw error;
    const user = data?.user;
    if (!user) throw new Error("Sign in could not be completed.");

    const challengeFactor = await checkNeedsMfa(client);
    if (challengeFactor) {
      state.mfaChallengeFactorId = challengeFactor;
      state.authMode = "mfa-verify";
      state.signupOpen = true;
      state.authMessage = null;
      state.authBusy = "";
      render({ modalOnly: true, focus: "#auth-mfa-code" });
      return;
    }

    const { row } = await fetchLearnerRow(client, user.id);

    if (row?.status === "suspended") {
      void logSecurityEvent("auth_suspended_blocked", "warn", row.email);
      await client.auth.signOut();
      throw new Error("This account has been suspended by an administrator.");
    }

    if (row?.gdpr_accepted) {
      setAccount(row, user);
      await Promise.all([
        syncRemoteToLocal(client, user.id),
        refreshMfaStatus(client),
      ]);
      void logSecurityEvent("auth_signin_email", "info", row.email, { role: row.role || "learner" });
      state.signupOpen = false;
      state.authMessage = null;
      state.authBusy = "";
      state.deleteState = "idle";
      state.authDraft = { firstName: "", lastName: "", email: "", gdpr: false };
      if (state.quiz?.finished && state.quiz.record?.mode === "ask") {
        void saveAttempt();
      }
      render();
      showToast(`Signed in as ${row.first_name}!`);
      return;
    }

    const pending = readPendingProfile();
    if (pending?.gdprAccepted && pending.firstName && pending.lastName && pending.email?.toLowerCase() === email.toLowerCase()) {
      await ensureLearnerRow(client, user, { firstName: pending.firstName, lastName: pending.lastName, email });
      await syncRemoteToLocal(client, user.id);
      state.signupOpen = false;
      state.authMessage = null;
      state.authBusy = "";
      state.deleteState = "idle";
      state.authDraft = { firstName: "", lastName: "", email: "", gdpr: false };
      if (state.quiz?.finished && state.quiz.record?.mode === "ask") {
        void saveAttempt();
      }
      render();
      showToast(`Welcome, ${pending.firstName}!`);
      return;
    }

    state.pendingOAuthUser = user;
    state.authMode = "complete-oauth";
    state.signupOpen = true;
    state.authMessage = null;
    state.authBusy = "";
    render({ modalOnly: true, focus: "#auth-first-name" });
    return;
  } catch (error) {
    resetTurnstile();
    void logSecurityEvent("auth_signin_failed", "warn", email, { reason: String(error?.message || "invalid_credentials").slice(0, 120) });
    state.authBusy = "";
    state.authMessage = { tone: "error", text: authError(error) };
    render({ modalOnly: true, focus: "#record-status" });
  }
}

async function resendConfirmationEmail() {
  if (state.authBusy) return;
  const email = String(state.authDraft?.email || "").trim();
  if (!validEmail(email)) {
    state.authMessage = { tone: "error", text: "Please enter your email again to resend confirmation." };
    render({ modalOnly: true, focus: "#record-status" });
    return;
  }
  state.authBusy = "Resending confirmation email…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    if (!client) throw new Error("Cloud account configuration is missing.");
    const { error } = await client.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: authRedirectUrl() },
    });
    if (error) throw error;
    state.authMessage = { tone: "ok", text: `Confirmation email resent to ${email}.` };
  } catch (error) {
    state.authMessage = { tone: "error", text: authError(error) };
  }
  state.authBusy = "";
  render({ modalOnly: true, focus: "#record-status" });
}

async function sendPasswordReset(form) {
  if (state.authBusy) return;
  const email = String(new FormData(form).get("email") || "").trim().slice(0, 120);
  state.authDraft.email = email;
  if (!validEmail(email)) {
    state.authMessage = { tone: "error", text: "Please enter a valid email address." };
    render({ modalOnly: true, focus: "#auth-reset-email" });
    return;
  }
  state.authBusy = "Sending reset link…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    if (!client) throw new Error("Cloud account configuration is missing.");
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: authRedirectUrl(),
      ...captchaOptions(),
    });
    resetTurnstile();
    if (error) throw error;
    void logSecurityEvent("auth_password_reset_request", "info", email);
    state.authMessage = { tone: "ok", text: `Password reset link sent to ${email}. Check your inbox!` };
  } catch (error) {
    resetTurnstile();
    state.authMessage = { tone: "error", text: authError(error) };
  }
  state.authBusy = "";
  render({ modalOnly: true, focus: "#record-status" });
}

async function updatePassword(form) {
  if (state.authBusy) return;
  const fd = new FormData(form);
  const password = String(fd.get("password") || "");
  const confirm = String(fd.get("confirm_password") || "");
  if (password.length < 8) {
    state.authMessage = { tone: "error", text: "Choose a new password with at least 8 characters." };
    render({ modalOnly: true, focus: "#auth-new-password" });
    return;
  }
  if (password !== confirm) {
    state.authMessage = { tone: "error", text: "Passwords do not match. Please type the same password in both fields." };
    render({ modalOnly: true, focus: "#auth-confirm-password" });
    return;
  }
  state.authBusy = "Updating your password…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    if (!client) throw new Error("Cloud account configuration is missing.");
    const { error } = await client.auth.updateUser({ password });
    if (error) throw error;
    void logSecurityEvent("auth_password_updated", "info", state.account?.email);
    state.isRecoverySession = false;
    state.authMode = "signin";
    state.signupOpen = false;
    state.authMessage = null;
    state.authBusy = "";
    await restoreAccount();
    render();
    showToast("Password updated!");
    return;
  } catch (error) {
    resetTurnstile();
    void logSecurityEvent("auth_signin_failed", "warn", email, { reason: String(error?.message || "invalid_credentials").slice(0, 120) });
    state.authBusy = "";
    state.authMessage = { tone: "error", text: authError(error) };
    render({ modalOnly: true, focus: "#record-status" });
  }
}

async function completeOAuthProfile(form) {
  if (state.authBusy || !state.pendingOAuthUser) return;
  const fd = new FormData(form);
  const agreed = form.querySelector("[name='gdpr']")?.checked === true;
  const firstName = personName(fd.get("first_name"));
  const lastName = personName(fd.get("last_name"));
  const email = String(fd.get("email") || state.pendingOAuthUser.email || "").trim().slice(0, 120);
  state.authDraft = { firstName, lastName, email, gdpr: agreed };
  if (!firstName || !lastName) {
    state.authMessage = { tone: "error", text: "Please enter both your first name and last name." };
    render({ modalOnly: true, focus: firstName ? "#auth-last-name" : "#auth-first-name" });
    return;
  }
  if (!validEmail(email)) {
    state.authMessage = { tone: "error", text: "Please enter a valid email address." };
    render({ modalOnly: true, focus: "#auth-email" });
    return;
  }
  if (!agreed) {
    state.authMessage = { tone: "error", text: "Please tick the privacy consent box before continuing." };
    render({ modalOnly: true, focus: "#record-status" });
    return;
  }
  state.authBusy = "Saving your profile…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    if (!client) throw new Error("Cloud account configuration is missing.");
    await ensureLearnerRow(client, state.pendingOAuthUser, { firstName, lastName, email });
    await syncRemoteToLocal(client, state.pendingOAuthUser.id);
    state.pendingOAuthUser = null;
    state.signupOpen = false;
    state.authMode = "signin";
    state.deleteState = "idle";
    state.authBusy = "";
    state.authDraft = { firstName: "", lastName: "", email: "" };
    render();
    showToast(`Welcome, ${firstName}!`);
    return;
  } catch (error) {
    resetTurnstile();
    void logSecurityEvent("auth_signin_failed", "warn", email, { reason: String(error?.message || "invalid_credentials").slice(0, 120) });
    state.authBusy = "";
    state.authMessage = { tone: "error", text: authError(error) };
    render({ modalOnly: true, focus: "#record-status" });
  }
}

async function signOutAccount() {
  if (state.authSigningOut) return;
  state.authSigningOut = true;
  const email = state.account?.email || "";
  if (state.signupOpen) {
    state.authBusy = "Signing out…";
    render({ modalOnly: true, loaderOnly: true });
  } else {
    render();
  }
  try {
    if (email) await logSecurityEvent("auth_signout", "info", email);
    const client = await cloud();
    if (client) await client.auth.signOut();
  } catch {}
  window.LuzzuAdmin?.reset();
  state.account = null;
  state.remoteScores = null;
  state.mfaEnrolled = false;
  state.mfaFactorId = "";
  state.mfaEnrollData = null;
  state.mfaChallengeFactorId = "";
  state.pendingOAuthUser = null;
  state.signupOpen = false;
  state.authMessage = null;
  state.authBusy = "";
  state.authSigningOut = false;
  state.deleteState = "idle";
  if (state.route.view === "admin") location.hash = "#/";
  render();
  showToast("Signed out");
}

async function saveAttempt() {
  const quiz = state.quiz;
  const client = await cloud();
  if (!quiz || !client || !state.account) return;
  const { error } = await client.from("scores").insert({
    learner_id: state.account.id,
    lesson_id: state.lesson.lesson_id,
    lesson_title: state.lesson.title,
    section: quiz.section,
    percent: quiz.percent,
    stars: quiz.stars,
    completed_at: new Date().toISOString(),
  });
  quiz.record = error
    ? { mode: "error", error: recordError(error) }
    : { mode: "saved", error: "" };
  state.remoteScores = null;
  render({ focus: "#record-status" });
}

async function createRecord(form, source) {
  if (state.authBusy) return;
  const fd = new FormData(form);
  const agreed = form.querySelector("[name='gdpr']")?.checked === true;
  const firstName = personName(fd.get("first_name"));
  const lastName = personName(fd.get("last_name"));
  const email = String(fd.get("email") || "").trim().slice(0, 120);
  const password = String(fd.get("password") || "");
  state.authDraft = { firstName, lastName, email, gdpr: agreed };
  const fail = (message, focusId = "#record-status") => {
    state.authMessage = { tone: "error", text: message };
    render({ modalOnly: true, focus: focusId });
  };
  if (!firstName || !lastName) {
    fail("Please enter your first name and last name.", firstName ? "#last-name" : "#first-name");
    return;
  }
  if (!validEmail(email)) {
    fail("Please enter a valid email address.", "#record-email");
    return;
  }
  if (password.length < 8) {
    fail("Please choose a password with at least 8 characters.", "#record-password");
    return;
  }
  if (!agreed) {
    fail("Please tick the privacy agreement box to create your account.");
    return;
  }
  state.authBusy = "Creating your account…";
  state.authMessage = null;
  render({ modalOnly: true, loaderOnly: true });
  try {
    const client = await cloud();
    if (!client) throw new Error("Cloud account configuration is missing.");
    try { sessionStorage.setItem(AUTH_RETURN_HASH_KEY, window.location.hash || "#/"); } catch {}
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: authRedirectUrl(),
        data: { first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}` },
        ...captchaOptions(),
      },
    });
    resetTurnstile();
    if (error) throw error;
    const user = data?.user;
    if (!user) throw new Error("Account creation could not be completed.");

    if (Array.isArray(user.identities) && user.identities.length === 0) {
      throw new Error("User already registered");
    }

    void logSecurityEvent("auth_signup", "info", email, { confirmed: Boolean(data.session) });

    if (data.session) {
      await ensureLearnerRow(client, user, { firstName, lastName, email });
      state.deleteState = "idle";
      state.signupOpen = false;
      state.authMessage = null;
      state.authBusy = "";
      state.authDraft = { firstName: "", lastName: "", email: "", gdpr: false };
      if (state.quiz?.finished && state.quiz.record?.mode === "ask") {
        state.quiz.record = { mode: "saved", error: "" };
      }
      render();
      showToast(`Welcome, ${firstName}! Your account is ready.`);
      return;
    }

    // Email confirmation enabled in Supabase — save pending profile and show confirmation step
    writePendingProfile({ firstName, lastName, email, gdprAccepted: true });
    state.authMode = "confirm-email";
    state.authMessage = null;
    state.authBusy = "";
    render({ modalOnly: true });
    return;
  } catch (error) {
    resetTurnstile();
    if (!state.account) state.account = null;
    state.authBusy = "";
    state.authMessage = { tone: "error", text: authError(error) };
    render({ modalOnly: true, focus: "#record-status" });
  }
}

function recordPanel() {
  const quiz = state.quiz;
  const record = quiz?.record;
  if (!record || record.mode === "off") return "";
  if (record.mode === "saving") {
    return `<section class="record"><div class="inline-loader"><span class="spinner is-sm" aria-hidden="true"></span><span id="record-status" tabindex="-1">Saving this score to your record…</span></div></section>`;
  }
  if (record.mode === "saved") {
    const who = state.account ? `${state.account.firstName} ${state.account.lastName}` : "your record";
    return `<section class="record"><p id="record-status" tabindex="-1">Saved to the record for ${esc(who)}. The graph is on Progress.</p></section>`;
  }
  if (record.mode === "error") {
    return `<section class="record"><p id="record-status" tabindex="-1">${esc(record.error)}</p></section>`;
  }
  if (record.mode === "closed") return "";
  return `
    <section class="record record-cta">
      <div>
        <p class="kicker">Save your progress</p>
        <h2 class="record-title">Keep this score on your account?</h2>
        <p class="meta">Sign in or create a free account to sync your progress across devices and view charts.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-primary" data-action="open-signup">Sign up</button>
        <button type="button" class="btn" data-action="open-signin">Sign in</button>
        <button type="button" class="btn" data-action="record-close">Not now</button>
      </div>
    </section>`;
}

function recordStatusHtml() {
  if (!cloudConfig()) return "";
  if (state.deleteState === "done") {
    return `<p class="record-note" id="record-status" tabindex="-1">Your record was copied to the archive and removed from the active list.</p>`;
  }
  if (!state.account) return "";
  const chart = progressChart();
  const remove = state.deleteState === "confirm"
    ? `<div class="record-note">
        <p>Delete the record for ${esc(state.account.firstName)} ${esc(state.account.lastName)}? The name, email, and scores are copied to the archive, then removed from the active list.</p>
        <div class="actions">
          <button type="button" class="btn btn-primary" data-action="delete-confirm">Delete the record</button>
          <button type="button" class="btn" data-action="delete-cancel">Keep it</button>
        </div>
      </div>`
    : `<div class="actions">
        <button type="button" class="btn" data-action="sign-out" ${state.authSigningOut ? "disabled" : ""}>${state.authSigningOut ? `<span class="spinner is-sm" aria-hidden="true"></span><span>Signing out…</span>` : `${icon("logOut", 15)}<span>Sign out</span>`}</button>
        <button type="button" class="btn" data-action="delete-ask" ${state.deleteState === "working" ? "disabled" : ""}>${state.deleteState === "working" ? `<span class="spinner is-sm" aria-hidden="true"></span><span>Removing…</span>` : "Delete my record"}</button>
      </div>
      ${typeof state.deleteState === "string" && !["idle", "confirm", "working", "done"].includes(state.deleteState) ? `<p class="form-note" id="record-status">${esc(state.deleteState)}</p>` : ""}`;
  return `
    <section class="record record-live">
      <div class="record-live-head">
        <span class="record-live-avatar" aria-hidden="true">${profileAvatarHtml(22)}</span>
        <div>
          <p class="kicker">Saved record${state.account.provider ? ` · ${esc(state.account.provider)}` : ""}</p>
          <h2 class="record-title" style="margin:0.1rem 0 0.15rem;">${esc(state.account.firstName)} ${esc(state.account.lastName)}</h2>
          <p class="meta" style="margin:0;">${esc(state.account.email)}</p>
        </div>
      </div>
      ${chart}
      ${remove}
    </section>`;
}

function progressRecordForm() {
  if (!cloudConfig() || state.account || state.deleteState === "done") return "";
  return `
    <section class="record record-cta">
      <div>
        <p class="kicker">Sync across devices</p>
        <h2 class="record-title">Save your progress with an account</h2>
        <p class="meta">If you want to keep track of your progress throughout the course of your learning, sign up or sign in to sync your scores.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-primary" data-action="open-signup">Sign up</button>
        <button type="button" class="btn" data-action="open-signin">Sign in</button>
      </div>
    </section>`;
}

function progressChart() {
  const scores = state.remoteScores;
  if (!Array.isArray(scores)) return `<p class="meta">Opening the saved scores…</p>`;
  if (!scores.length) return `<p class="meta">No saved scores yet.</p>`;
  const width = 640;
  const height = 200;
  const pad = 28;
  const ordered = [...scores].sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
  const points = ordered.map((row, index) => {
    const x = ordered.length === 1
      ? width / 2
      : pad + (index * (width - pad * 2)) / (ordered.length - 1);
    const y = pad + ((100 - Number(row.percent)) / 100) * (height - pad * 2);
    return { x, y, row };
  });
  const line = points.map((point) => `${point.x},${point.y}`).join(" ");
  const dots = points.map((point) => `<circle class="chart-dot" cx="${point.x}" cy="${point.y}" r="4"><title>${esc(point.row.lesson_title)} · ${esc(SECTION_LABEL[point.row.section] || point.row.section)} · ${esc(point.row.percent)}%</title></circle>`).join("");
  const rows = ordered.map((row) => `
    <li>
      <span>${esc(formatDate(row.completed_at))}</span>
      <span>${esc(row.lesson_title)}</span>
      <span>${esc(SECTION_LABEL[row.section] || row.section)}</span>
      <span>${esc(row.percent)}%</span>
    </li>`).join("");
  const summary = `${ordered.length} saved score${ordered.length === 1 ? "" : "s"}, from ${ordered[0].percent}% to ${ordered[ordered.length - 1].percent}%.`;
  return `
    <figure class="chart-wrap">
      <svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(summary)}">
        <line class="chart-axis" x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}"></line>
        <polyline class="chart-line" points="${line}"></polyline>
        ${dots}
      </svg>
      <figcaption class="sr">${esc(summary)}</figcaption>
    </figure>
    <ul class="chart-list">${rows}</ul>`;
}

async function loadRemoteScores() {
  if (!state.account || state.remoteScores || state.remoteLoading) return;
  state.remoteLoading = true;
  try {
    const client = await cloud();
    const { data, error } = await client
      .from("scores")
      .select("lesson_id, lesson_title, section, percent, stars, completed_at")
      .eq("learner_id", state.account.id)
      .order("completed_at", { ascending: true });
    state.remoteScores = error ? [] : (data || []);
  } catch {
    state.remoteScores = [];
  }
  state.remoteLoading = false;
  if (state.route.view === "progress") render();
}

async function deleteRecord() {
  if (state.deleteState === "working" || !state.account) return;
  state.deleteState = "working";
  render();
  try {
    const client = await cloud();
    const { error } = await client.rpc("archive_my_record");
    if (error) throw error;
    await client.auth.signOut();
    state.account = null;
    state.remoteScores = null;
    state.deleteState = "done";
  } catch {
    state.deleteState = "The record is still active. It could not be archived.";
  }
  render({ focus: "#record-status" });
}

async function boot() {
  const authUrl = parseAuthUrlParams();
  if (authUrl.type === "recovery") {
    state.loadingText = "Opening password reset…";
  } else if (authUrl.hasCallback) {
    state.loadingText = "Completing sign-in…";
  }
  render();
  try {
    const [indexResponse, configResponse, referenceResponse, glossaryResponse] = await Promise.all([
      fetch("data/index.json?v=5", { cache: "no-store" }),
      fetch("data/config.json"),
      fetch("data/reference.json?v=38", { cache: "no-store" }),
      fetch("data/glossary.json?v=3", { cache: "no-store" }).catch(() => ({ ok: false })),
      window.LuzzuGames?.ensureLoaded().catch(() => null),
    ]);
    if (!indexResponse.ok) throw new Error("index");
    state.index = await indexResponse.json();
    state.config = configResponse.ok ? await configResponse.json() : { leaderboardUrl: "", supabaseUrl: "", supabaseAnonKey: "" };
    await restoreAccount(authUrl);
    if (referenceResponse.ok) {
      try {
        const data = await referenceResponse.json();
        state.reference = Array.isArray(data.topics) ? data : null;
      } catch {
        state.reference = null;
      }
    }
    if (glossaryResponse.ok) {
      try {
        state.glossary = await glossaryResponse.json();
      } catch {
        state.glossary = {};
      }
    }
    if (!Array.isArray(state.index.lessons)) throw new Error("index");
    state.loading = false;
    await syncRoute();
  } catch (err) {
    console.error("Luzzu boot error:", err && err.stack ? err.stack : err);
    state.loading = false;
    state.bootError = "lessons";
    render();
  }
}

document.addEventListener("mousedown", (event) => {
  if (event.target.closest("[data-action='answer-key'], [data-action='sandbox-key']")) {
    event.preventDefault();
  }
});
document.addEventListener("click", onClick);
document.addEventListener("submit", onSubmit);
document.addEventListener("keydown", onKeydown);
document.addEventListener("change", (event) => {
  if (event.target.id === "avatar-file-input") {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void handleAvatarFileUpload(file);
    return;
  }
  if (event.target.name !== "gdpr") return;
  const button = event.target.form?.querySelector("[data-record-save]");
  if (button) button.disabled = !event.target.checked;
});
document.addEventListener("input", (event) => {
  if (event.target.name === "gdpr") {
    const button = event.target.form?.querySelector("[data-record-save]");
    if (button) button.disabled = !event.target.checked;
    return;
  }
  if (event.target.id === "answer") {
    syncLiveGap(event.target.value);
    return;
  }
  if (event.target.id === "ref-find") {
    filterReference(event.target.value);
    return;
  }
  if (event.target.id === "dash-search") {
    const q = event.target.value.trim().toLowerCase();
    document.querySelectorAll(".dash-card").forEach((card) => {
      const title = card.dataset.lessonTitle || "";
      card.hidden = Boolean(q && !title.includes(q));
    });
    return;
  }
  if (event.target.id !== "answer" || !state.quiz?.note) return;
  state.quiz.note = "";
  document.querySelector(".form-note")?.remove();
});
window.addEventListener("hashchange", () => {
  closeLetterPopover();
  const authUrl = parseAuthUrlParams();
  if (authUrl.hasCallback || authUrl.error) {
    void restoreAccount().then(() => render());
    return;
  }
  if (state.index) void syncRoute();
});

function syncScrollTopBtn() {
  const btn = document.getElementById("scroll-top-btn");
  if (!btn) return;
  const mainEl = document.querySelector(".dash-main");
  const y = Math.max(window.scrollY || 0, mainEl ? mainEl.scrollTop : 0);
  btn.hidden = y < 240;
}

window.addEventListener("scroll", syncScrollTopBtn, { passive: true });
document.addEventListener("scroll", syncScrollTopBtn, { passive: true, capture: true });

let activeLetterTrigger = null;

function closeLetterPopover() {
  const existing = document.getElementById("letter-popover");
  if (existing) existing.remove();
  if (activeLetterTrigger) {
    activeLetterTrigger.setAttribute("aria-expanded", "false");
    activeLetterTrigger = null;
  }
}

function toggleLetterPopover(letter, triggerEl) {
  const info = MALTESE_SOUNDS[letter];
  if (!info) return;
  const wasSame = activeLetterTrigger === triggerEl && document.getElementById("letter-popover");
  closeLetterPopover();
  if (wasSame) return;

  activeLetterTrigger = triggerEl;
  triggerEl.setAttribute("aria-expanded", "true");

  const pop = document.createElement("div");
  pop.id = "letter-popover";
  pop.className = "letter-popover";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", `Sound guide for ${letter}`);
  pop.innerHTML = `
    <div class="letter-pop-head">
      <strong class="letter-pop-char" lang="mt">${esc(letter)}</strong>
      <span class="letter-cue is-${esc(info.cue.toLowerCase())}">${esc(info.cue)}</span>
      <button type="button" class="letter-pop-close" data-action="letter-close" aria-label="Close sound guide">${icon("x", 16)}</button>
    </div>
    <p class="letter-pop-sound">${esc(info.sound)}</p>
    <ul class="letter-pop-examples">
      ${info.examples.map((ex) => `<li>${esc(ex)}</li>`).join("")}
    </ul>`;
  document.body.appendChild(pop);

  const rect = triggerEl.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  const pad = 12;
  let left = rect.left + rect.width / 2 - popRect.width / 2;
  left = Math.max(pad, Math.min(left, window.innerWidth - popRect.width - pad));
  let top = rect.bottom + 8;
  if (top + popRect.height > window.innerHeight - pad) {
    top = Math.max(pad, rect.top - popRect.height - 8);
  }
  pop.style.left = `${left + window.scrollX}px`;
  pop.style.top = `${top + window.scrollY}px`;
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeLetterPopover();
    return;
  }
  const tag = event.target?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || event.metaKey || event.ctrlKey || event.altKey) return;
  if (state.route.view !== "lesson") return;

  if (state.section === "cards" && event.key === " ") {
    event.preventDefault();
    flipCard();
    return;
  }
  const q = state.quiz;
  if (!q || q.finished) return;
  const item = q.items[q.index];
  if (item?.kind === "choice" && !q.checked && ["1", "2", "3", "4"].includes(event.key)) {
    const idx = Number(event.key) - 1;
    if (idx < (item.options || []).length) {
      event.preventDefault();
      pickOption(idx);
    }
    return;
  }
  if (event.key === "Enter" && item?.kind === "choice") {
    event.preventDefault();
    if (q.checked) nextItem();
    else checkChoice();
  }
});

document.addEventListener("click", (event) => {
  const pop = document.getElementById("letter-popover");
  if (pop && !pop.contains(event.target) && !event.target.closest("[data-action='letter-info']")) {
    closeLetterPopover();
  }
  const gloss = event.target.closest(".gloss-word");
  if (gloss) {
    if (gloss.classList.contains("is-active")) hideWordTooltip();
    else showWordTooltip(gloss);
    return;
  }
  if (!event.target.closest("#word-tooltip")) {
    hideWordTooltip();
  }
});

document.addEventListener("mouseover", (event) => {
  if (!window.matchMedia("(hover: hover)").matches) return;
  const gloss = event.target.closest(".gloss-word");
  if (gloss) showWordTooltip(gloss);
});

document.addEventListener("mouseout", (event) => {
  if (!window.matchMedia("(hover: hover)").matches) return;
  const gloss = event.target.closest(".gloss-word");
  if (gloss && !gloss.contains(event.relatedTarget)) hideWordTooltip();
});

document.addEventListener("focusin", (event) => {
  const gloss = event.target.closest(".gloss-word");
  if (gloss) showWordTooltip(gloss);
});

document.addEventListener("focusout", (event) => {
  if (event.target.closest(".gloss-word")) hideWordTooltip();
});

window.addEventListener("scroll", hideWordTooltip, true);

boot();

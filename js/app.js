import { CORE_CARDS, I18N, LESSONS, SAMPLE_TEXTS } from "./data.js";
import { analyzeCorpus, answersMatch, greekRatio, lookupGloss } from "./corpus.js";
import { buildSystemPrompt, chatComplete, defaultModel, localTutorReply, puterSignedIn, signInPuter } from "./ai.js";

const STORE = "glaux-tutor-v1";

const state = {
  view: "home",
  xp: 0,
  streak: 0,
  lastStudy: "",
  completed: [],
  corpus: null,
  chat: [],
  lesson: null,
  exerciseIndex: 0,
  selected: null,
  matched: [],
  checked: false,
  cards: [],
  cardIndex: 0,
  cardFlipped: false,
  quiz: null,
  settings: {
    uiLang: "en",
    explainLang: "en",
    level: "beginner",
    provider: "puter",
    apiKey: "",
    model: defaultModel("puter"),
  },
};

const $ = (id) => document.getElementById(id);
const t = (key) => I18N[state.settings.uiLang][key] || I18N.en[key] || key;
const loc = (value) => (typeof value === "string" ? value : value[state.settings.uiLang] || value.en);

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || "{}");
    Object.assign(state, {
      xp: saved.xp || 0,
      streak: saved.streak || 0,
      lastStudy: saved.lastStudy || "",
      completed: saved.completed || [],
      corpus: saved.corpus || null,
      chat: saved.chat || [],
      settings: { ...state.settings, ...(saved.settings || {}) },
    });
  } catch {
    /* keep defaults */
  }
}

function saveState() {
  localStorage.setItem(
    STORE,
    JSON.stringify({
      xp: state.xp,
      streak: state.streak,
      lastStudy: state.lastStudy,
      completed: state.completed,
      corpus: state.corpus,
      chat: state.chat.slice(-40),
      settings: state.settings,
    })
  );
}

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

function touchStreak() {
  const today = todayStamp();
  if (state.lastStudy === today) return;
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  state.streak = state.lastStudy === yesterday ? state.streak + 1 : 1;
  state.lastStudy = today;
}

function addXp(amount) {
  state.xp += amount;
  touchStreak();
  saveState();
  renderStats();
}

function setView(view) {
  state.view = view;
  document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
  $(`view-${view}`)?.classList.add("active");
  document.querySelectorAll(".nav button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  if (view === "practice") renderPractice();
  if (view === "tutor") {
    renderChat();
    updateAiStatus();
  }
  if (view === "library") renderLibrary();
  if (view === "home") renderHome();
}

function renderStats() {
  $("xp-pill").textContent = `${state.xp} XP`;
  $("streak-pill").textContent = `${t("streak")}: ${state.streak}`;
}

function applyI18n() {
  document.documentElement.lang = state.settings.uiLang;
  $("brand-name").textContent = t("appName");
  $("brand-tag").textContent = t("tagline");
  $("settings-btn").textContent = t("settings");
  $("continue-btn").textContent = t("continue");
  $("open-tutor-btn").textContent = state.settings.uiLang === "ru" ? "Говорить с Glaux" : "Talk to Glaux";
  $("hero-title").textContent =
    state.settings.uiLang === "ru"
      ? "Древнегреческий так, как учил бы живой репетитор."
      : "Learn Ancient Greek the way a tutor would teach it.";
  $("hero-copy").textContent =
    state.settings.uiLang === "ru"
      ? "Короткие уроки, спокойный собеседник и тексты, под стиль которых Glaux подстраивает объяснения."
      : "Short lessons, a patient conversation partner, and a Library that lets Glaux follow the style of the text you actually want to read.";
  $("active-text-label").textContent = t("activeText");
  $("leave-lesson").textContent = t("home");
  $("check-btn").textContent = t("check");
  $("next-btn").textContent = t("next");
  $("keyboard-btn").textContent = t("keyboard");
  $("send-btn").textContent = t("send");
  $("signin-btn").textContent = t("signIn");
  updateAiStatus();
  $("chat-input").placeholder = t("tutorPlaceholder");
  $("load-text-label").textContent = t("loadText");
  $("corpus-input").placeholder = t("pasteHere");
  $("upload-label").textContent = t("upload");
  $("analyze-btn").textContent = t("analyze");
  $("clear-corpus-btn").textContent = t("clearText");
  $("samples-label").textContent = t("samples");
  $("style-label").textContent = t("styleNotes");
  $("cards-label").textContent = t("practiceCards");
  $("quiz-label").textContent = t("practiceQuiz");
  $("show-card").textContent = t("showAnswer");
  $("knew-card").textContent = t("knewIt");
  $("again-card").textContent = t("again");
  $("settings-title").textContent = t("settings");
  $("puter-hint").textContent = t("puterHint");
  $("close-settings").textContent = t("close");
  document.querySelector("#settings-form .primary").textContent = t("save");
  const nav = document.querySelectorAll(".nav button");
  nav[0].textContent = t("home");
  nav[1].textContent = t("tutor");
  nav[2].textContent = t("library");
  nav[3].textContent = t("practice");
  renderStats();
}

function nextLessonId() {
  return LESSONS.find((lesson) => !state.completed.includes(lesson.id))?.id || LESSONS[LESSONS.length - 1].id;
}

function renderHome() {
  const path = $("lesson-path");
  path.innerHTML = "";
  LESSONS.forEach((lesson, index) => {
    const done = state.completed.includes(lesson.id);
    const unlocked = index === 0 || state.completed.includes(LESSONS[index - 1].id) || done;
    const card = document.createElement("article");
    card.className = `lesson-card${done ? " done" : ""}${unlocked ? "" : " locked"}`;
    card.innerHTML = `
      <div class="node">${done ? "✓" : index + 1}</div>
      <div>
        <h3>${loc(lesson.title)}</h3>
        <p>${loc(lesson.blurb)}</p>
      </div>
      <button class="${unlocked ? "primary" : "ghost"}" ${unlocked ? "" : "disabled"} type="button">
        ${unlocked ? (done ? t("continue") : t("startLesson")) : t("locked")}
      </button>
    `;
    card.querySelector("button").addEventListener("click", () => startLesson(lesson.id));
    path.appendChild(card);
  });

  if (state.corpus) {
    const custom = document.createElement("article");
    custom.className = "lesson-card";
    custom.innerHTML = `
      <div class="node">✦</div>
      <div>
        <h3>${t("customPath")}: ${state.corpus.title}</h3>
        <p>${state.corpus.dialect} · ${state.corpus.vocab.length} ${t("vocab").toLowerCase()}</p>
      </div>
      <button class="primary" type="button">${t("startReading")}</button>
    `;
    custom.querySelector("button").addEventListener("click", () => {
      setView("tutor");
      sendTutor(
        state.settings.explainLang === "ru"
          ? `Давай читать текст «${state.corpus.title}». Начни с первой строки и веди меня как репетитор.`
          : `Let us read “${state.corpus.title}”. Start with the first line and tutor me through it.`
      );
    });
    path.prepend(custom);
  }

  $("home-corpus-copy").textContent = state.corpus
    ? `${state.corpus.title} · ${state.corpus.dialect}`
    : t("noCorpus");
}

function startLesson(id) {
  const lesson = LESSONS.find((item) => item.id === id);
  if (!lesson) return;
  state.lesson = lesson;
  state.exerciseIndex = 0;
  state.checked = false;
  state.selected = null;
  state.matched = [];
  setView("lesson");
  renderExercise();
}

function currentExercise() {
  return state.lesson.exercises[state.exerciseIndex];
}

function renderExercise() {
  const exercise = currentExercise();
  $("lesson-progress").textContent = `${state.exerciseIndex + 1} / ${state.lesson.exercises.length}`;
  $("exercise-prompt").textContent = loc(exercise.prompt);
  $("exercise-feedback").textContent = "";
  $("exercise-feedback").className = "feedback";
  $("check-btn").classList.remove("hidden");
  $("next-btn").classList.add("hidden");
  state.checked = false;
  state.selected = null;
  state.matched = [];
  const body = $("exercise-body");
  body.innerHTML = "";

  if (exercise.type === "choice") {
    const wrap = document.createElement("div");
    wrap.className = "options";
    exercise.options.forEach((option) => {
      const btn = document.createElement("button");
      btn.className = "option greek";
      btn.type = "button";
      btn.textContent = option;
      btn.addEventListener("click", () => {
        if (state.checked) return;
        state.selected = option;
        wrap.querySelectorAll(".option").forEach((el) => el.classList.remove("selected"));
        btn.classList.add("selected");
      });
      wrap.appendChild(btn);
    });
    body.appendChild(wrap);
  }

  if (exercise.type === "type-greek" || exercise.type === "type-en") {
    const input = document.createElement("input");
    input.className = "answer-box greek";
    input.id = "typed-answer";
    input.placeholder = exercise.type === "type-greek" ? t("typeGreek") : t("typeEnglish");
    body.appendChild(input);
    input.focus();
  }

  if (exercise.type === "match") {
    const hint = document.createElement("p");
    hint.className = "muted";
    hint.textContent = t("matchHint");
    body.appendChild(hint);
    const grid = document.createElement("div");
    grid.className = "options";
    const left = exercise.pairs.map((pair) => pair[0]);
    const right = exercise.pairs.map((pair) => pair[1]).sort(() => Math.random() - 0.5);
    [...left, ...right].forEach((label) => {
      const btn = document.createElement("button");
      btn.className = "pair greek";
      btn.type = "button";
      btn.textContent = label;
      btn.addEventListener("click", () => onMatchClick(btn, exercise));
      grid.appendChild(btn);
    });
    body.appendChild(grid);
  }
}

function onMatchClick(btn, exercise) {
  if (state.checked || btn.classList.contains("good")) return;
  if (!state.selected) {
    state.selected = btn;
    btn.classList.add("selected");
    return;
  }
  if (state.selected === btn) {
    btn.classList.remove("selected");
    state.selected = null;
    return;
  }
  const a = state.selected.textContent;
  const b = btn.textContent;
  const ok = exercise.pairs.some(
    ([left, right]) => (left === a && right === b) || (left === b && right === a)
  );
  if (ok) {
    state.selected.classList.add("good");
    btn.classList.add("good");
    state.selected.classList.remove("selected");
    btn.classList.remove("selected");
    state.matched.push(a, b);
  } else {
    state.selected.classList.add("bad");
    btn.classList.add("bad");
    const first = state.selected;
    setTimeout(() => {
      first.classList.remove("bad", "selected");
      btn.classList.remove("bad");
    }, 450);
  }
  state.selected = null;
}

function gradeExercise() {
  const exercise = currentExercise();
  let ok = false;
  let expected = exercise.answer || "";
  if (exercise.type === "choice") {
    ok = state.selected === exercise.answer;
    document.querySelectorAll(".option").forEach((el) => {
      if (el.textContent === exercise.answer) el.classList.add("good");
      if (el.textContent === state.selected && !ok) el.classList.add("bad");
    });
  } else if (exercise.type === "type-greek" || exercise.type === "type-en") {
    const given = $("typed-answer")?.value || "";
    ok = answersMatch(given, exercise.answer);
  } else if (exercise.type === "match") {
    ok = state.matched.length >= exercise.pairs.length * 2;
    expected = exercise.pairs.map((pair) => pair.join(" = ")).join("; ");
  }
  state.checked = true;
  const feedback = $("exercise-feedback");
  feedback.textContent = ok ? t("correct") : `${t("incorrect")} ${expected}`;
  feedback.className = `feedback ${ok ? "good" : "bad"}`;
  $("check-btn").classList.add("hidden");
  $("next-btn").classList.remove("hidden");
  if (ok) addXp(10);
}

function nextExercise() {
  if (state.exerciseIndex < state.lesson.exercises.length - 1) {
    state.exerciseIndex += 1;
    renderExercise();
    return;
  }
  if (!state.completed.includes(state.lesson.id)) state.completed.push(state.lesson.id);
  addXp(20);
  saveState();
  setView("home");
}

function updateAiStatus() {
  const el = $("ai-status");
  if (!el) return;
  if (state.settings.provider !== "puter") {
    el.textContent = state.settings.apiKey ? state.settings.provider : t("puterHint");
    $("signin-btn").classList.add("hidden");
    return;
  }
  $("signin-btn").classList.toggle("hidden", puterSignedIn());
  el.textContent = puterSignedIn() ? "Puter" : t("waitingSignIn");
}

function renderChat() {
  const box = $("messages");
  box.innerHTML = "";
  const history = state.chat.length
    ? state.chat
    : [{ role: "assistant", content: t("welcomeTutor") }];
  history.forEach((msg) => {
    const bubble = document.createElement("div");
    bubble.className = `bubble ${msg.role === "user" ? "user" : "tutor"} greek`;
    bubble.textContent = msg.content;
    box.appendChild(bubble);
  });
  box.scrollTop = box.scrollHeight;
  renderChips();
}

function renderChips() {
  const chips = [
    [t("hint"), "Give me a hint, but not the full answer."],
    [t("quizMe"), "Quiz me with one short Ancient Greek question."],
    [t("parse"), "Give me one Greek form from our work and ask me to parse it."],
    [t("roleplay"), "Start a short roleplay in simple Ancient Greek."],
    [t("fromText"), "Ask me about the loaded text."],
  ];
  $("tutor-chips").innerHTML = "";
  chips.forEach(([label, prompt]) => {
    const btn = document.createElement("button");
    btn.className = "chip";
    btn.type = "button";
    btn.textContent = label;
    btn.addEventListener("click", () => sendTutor(prompt));
    $("tutor-chips").appendChild(btn);
  });
}

async function sendTutor(text) {
  const content = (text ?? $("chat-input").value).trim();
  if (!content) return;
  $("chat-input").value = "";
  if (!state.chat.length) state.chat.push({ role: "assistant", content: t("welcomeTutor") });
  state.chat.push({ role: "user", content });
  const pending = { role: "assistant", content: "…" };
  state.chat.push(pending);
  renderChat();
  $("send-btn").disabled = true;
  pending.content = state.settings.provider === "puter" && !puterSignedIn() ? t("waitingSignIn") : t("waitingAi");
  renderChat();

  if (state.settings.provider === "puter" && !puterSignedIn()) {
    try {
      await signInPuter();
    } catch (error) {
      pending.content = `${localTutorReply(content, state)}\n\n(${t("waitingSignIn")})`;
      $("send-btn").disabled = false;
      saveState();
      renderChat();
      updateAiStatus();
      console.warn(error);
      return;
    }
  }

  const messages = [
    {
      role: "system",
      content: buildSystemPrompt({
        settings: state.settings,
        corpus: state.corpus,
        lessonTitle: state.lesson ? loc(state.lesson.title) : "",
      }),
    },
    ...state.chat.filter((msg) => msg !== pending).map((msg) => ({ role: msg.role, content: msg.content })),
  ];

  try {
    const reply = await chatComplete(messages, state.settings, (partial) => {
      pending.content = partial || "…";
      renderChat();
    });
    pending.content = reply?.trim() || localTutorReply(content, state);
    addXp(4);
  } catch (error) {
    pending.content = `${localTutorReply(content, state)}\n\n(${t("aiError")})`;
    console.warn(error);
  } finally {
    $("send-btn").disabled = false;
    saveState();
    renderChat();
  }
}

function renderLibrary() {
  $("sample-list").innerHTML = "";
  SAMPLE_TEXTS.forEach((sample) => {
    const row = document.createElement("div");
    row.className = "sample";
    row.innerHTML = `<span>${sample.title}</span>`;
    const btn = document.createElement("button");
    btn.className = "ghost";
    btn.type = "button";
    btn.textContent = t("analyze");
    btn.addEventListener("click", () => {
      $("corpus-input").value = sample.text;
      useCorpus(sample.title, sample.text, sample.dialectHint);
    });
    row.appendChild(btn);
    $("sample-list").appendChild(row);
  });
  renderProfile();
}

function renderProfile() {
  const box = $("corpus-profile");
  if (!state.corpus) {
    box.innerHTML = `<p class="muted">${t("noCorpus")}</p>`;
    return;
  }
  const vocab = state.corpus.vocab
    .map(
      (item) =>
        `<div class="vocab-item"><span class="greek">${item.form}</span><span>${item.gloss || "—"} · ${item.count}</span></div>`
    )
    .join("");
  box.innerHTML = `
    <p><strong>${state.corpus.title}</strong></p>
    <p>${t("dialect")}: <strong>${state.corpus.dialect}</strong> (${state.corpus.confidence})</p>
    <p class="muted">${state.corpus.notes.join(" ")}</p>
    <h3>${t("vocab")}</h3>
    <div class="vocab-list">${vocab}</div>
  `;
}

function useCorpus(title, text, hint) {
  $("library-status").textContent = t("analyzing");
  if (greekRatio(text) < 0.45) {
    $("library-status").textContent = t("needGreek");
    return;
  }
  state.corpus = analyzeCorpus(title, text, hint);
  saveState();
  $("library-status").textContent = `${state.corpus.title} · ${state.corpus.dialect}`;
  renderProfile();
  renderHome();
  buildDeck();
}

function buildDeck() {
  if (state.corpus?.vocab?.length) {
    state.cards = state.corpus.vocab.map((item) => [
      item.form,
      item.gloss || lookupGloss(item.form) || "from your text",
    ]);
  } else {
    state.cards = CORE_CARDS.slice();
  }
  state.cardIndex = 0;
  state.cardFlipped = false;
}

function renderPractice() {
  if (!state.cards.length) buildDeck();
  showCard();
  makeQuiz();
}

function showCard() {
  const card = state.cards[state.cardIndex] || ["—", t("emptyPractice")];
  $("card-front").textContent = card[0];
  $("card-back").textContent = card[1];
  $("card-back").classList.toggle("hidden", !state.cardFlipped);
}

function nextCard() {
  if (!state.cards.length) return;
  state.cardIndex = (state.cardIndex + 1) % state.cards.length;
  state.cardFlipped = false;
  showCard();
}

function makeQuiz() {
  const deck = state.cards.length ? state.cards : CORE_CARDS;
  const item = deck[Math.floor(Math.random() * deck.length)];
  const options = [item[1]];
  while (options.length < 4 && options.length < deck.length) {
    const gloss = deck[Math.floor(Math.random() * deck.length)][1];
    if (!options.includes(gloss)) options.push(gloss);
  }
  options.sort(() => Math.random() - 0.5);
  state.quiz = { answer: item[1], prompt: item[0] };
  $("quiz-prompt").innerHTML = `<span class="greek">${item[0]}</span>`;
  $("quiz-feedback").textContent = "";
  $("quiz-options").innerHTML = "";
  options.forEach((option) => {
    const btn = document.createElement("button");
    btn.className = "option";
    btn.type = "button";
    btn.textContent = option;
    btn.addEventListener("click", () => {
      const ok = option === state.quiz.answer;
      btn.classList.add(ok ? "good" : "bad");
      $("quiz-feedback").textContent = ok ? t("correct") : `${t("incorrect")} ${state.quiz.answer}`;
      $("quiz-feedback").className = `feedback ${ok ? "good" : "bad"}`;
      if (ok) addXp(6);
      setTimeout(makeQuiz, 800);
    });
    $("quiz-options").appendChild(btn);
  });
}

function renderKeyboard() {
  const keys = [
    "α", "β", "γ", "δ", "ε", "ζ", "η", "θ",
    "ι", "κ", "λ", "μ", "ν", "ξ", "ο", "π",
    "ρ", "σ", "ς", "τ", "υ", "φ", "χ", "ψ",
    "ω", "ά", "έ", "ή", "ί", "ό", "ύ", "ώ",
    "ἀ", "ἁ", "ὰ", "ᾶ", "ᾳ", "ϊ", "ϋ", "·",
    "\u0301", "\u0300", "\u0342", "\u0313", "\u0314", "\u0345", " ", "⌫",
  ];
  const board = $("keyboard");
  board.innerHTML = "";
  keys.forEach((key) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = key === " " ? "␣" : key === "\u0301" ? "´" : key === "\u0300" ? "`" : key === "\u0342" ? "῀" : key === "\u0313" ? "᾿" : key === "\u0314" ? "῾" : key === "\u0345" ? "ͺ" : key;
    btn.addEventListener("click", () => insertKey(key));
    board.appendChild(btn);
  });
}

function insertKey(key) {
  const input = $("chat-input");
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  if (key === "⌫") {
    input.value = input.value.slice(0, Math.max(0, start - 1)) + input.value.slice(end);
    input.focus();
    return;
  }
  const next = (input.value.slice(0, start) + key + input.value.slice(end)).normalize("NFC");
  input.value = next;
  input.focus();
}

function fillSettingsForm() {
  $("ui-lang").value = state.settings.uiLang;
  $("explain-lang").value = state.settings.explainLang;
  $("level").value = state.settings.level;
  $("provider").value = state.settings.provider;
  $("api-key").value = state.settings.apiKey;
  $("model").value = state.settings.model || defaultModel(state.settings.provider);
}

function bind() {
  document.querySelectorAll(".nav button").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });
  $("continue-btn").addEventListener("click", () => startLesson(nextLessonId()));
  $("open-tutor-btn").addEventListener("click", () => setView("tutor"));
  $("leave-lesson").addEventListener("click", () => setView("home"));
  $("check-btn").addEventListener("click", gradeExercise);
  $("next-btn").addEventListener("click", nextExercise);
  $("send-btn").addEventListener("click", () => sendTutor());
  $("signin-btn").addEventListener("click", async () => {
    $("ai-status").textContent = t("waitingSignIn");
    try {
      await signInPuter();
    } catch (error) {
      console.warn(error);
    }
    updateAiStatus();
  });
  $("chat-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") sendTutor();
  });
  $("keyboard-btn").addEventListener("click", () => $("keyboard").classList.toggle("open"));
  $("analyze-btn").addEventListener("click", () => {
    const text = $("corpus-input").value.trim();
    const title = text.split("\n")[0].slice(0, 42) || "Loaded text";
    useCorpus(title, text);
  });
  $("clear-corpus-btn").addEventListener("click", () => {
    state.corpus = null;
    $("corpus-input").value = "";
    $("library-status").textContent = "";
    saveState();
    renderLibrary();
    renderHome();
    buildDeck();
  });
  $("file-input").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $("corpus-input").value = text;
    useCorpus(file.name.replace(/\.[^.]+$/, ""), text);
  });
  $("show-card").addEventListener("click", () => {
    state.cardFlipped = true;
    showCard();
  });
  $("knew-card").addEventListener("click", () => {
    addXp(3);
    nextCard();
  });
  $("again-card").addEventListener("click", nextCard);
  $("settings-btn").addEventListener("click", () => {
    fillSettingsForm();
    $("settings-drawer").classList.add("open");
  });
  $("close-settings").addEventListener("click", () => $("settings-drawer").classList.remove("open"));
  $("provider").addEventListener("change", () => {
    $("model").value = defaultModel($("provider").value);
  });
  $("settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    state.settings = {
      uiLang: $("ui-lang").value,
      explainLang: $("explain-lang").value,
      level: $("level").value,
      provider: $("provider").value,
      apiKey: $("api-key").value.trim(),
      model: $("model").value.trim() || defaultModel($("provider").value),
    };
    saveState();
    applyI18n();
    renderHome();
    renderLibrary();
    renderChat();
    updateAiStatus();
    $("settings-drawer").classList.remove("open");
  });
}

function init() {
  loadState();
  applyI18n();
  renderKeyboard();
  bind();
  buildDeck();
  renderHome();
  renderLibrary();
  renderChat();
  updateAiStatus();
}

init();

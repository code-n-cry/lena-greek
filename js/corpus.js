import { LEXICON } from "./data.js";

const LEX_MAP = new Map();
for (const [greek, gloss] of LEXICON) {
  LEX_MAP.set(normalizeGreek(greek), gloss);
}

const STOP = new Set(
  [
    "ὁ", "ἡ", "τό", "τοῦ", "τῆς", "τῷ", "τῇ", "τόν", "τήν", "οἱ", "αἱ", "τά",
    "τῶν", "τοῖς", "ταῖς", "τούς", "τάς", "καί", "δέ", "τε", "μέν", "γάρ",
    "ἀλλά", "οὖν", "εἰ", "ὡς", "ὅτι", "ἐν", "εἰς", "ἐκ", "ἐξ", "οὐ", "οὐκ",
    "οὐχ", "μή", "ὦ", "γε", "δή", "περ", "ἄν", "κε", "κεν",
  ].map(normalizeGreek)
);

export function normalizeGreek(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ς/g, "σ")
    .toLowerCase()
    .replace(/[^a-zα-ω]/g, "");
}

export function stripPunctuation(token) {
  return token.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
}

export function tokenize(text) {
  return String(text || "")
    .split(/\s+/)
    .map(stripPunctuation)
    .filter(Boolean);
}

export function greekRatio(text) {
  const letters = String(text || "").match(/\p{L}/gu) || [];
  if (!letters.length) return 0;
  const greek = letters.filter((ch) => /\p{Script=Greek}/u.test(ch)).length;
  return greek / letters.length;
}

export function splitSentences(text) {
  return String(text || "")
    .replace(/\r/g, "")
    .split(/(?<=[.;·;!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

function countHits(text, patterns) {
  return patterns.reduce((sum, pattern) => sum + (text.match(pattern) || []).length, 0);
}

export function detectDialect(text, hint) {
  const sample = ` ${text} `;
  const scores = {
    homeric: 0,
    attic: 0,
    koine: 0,
    ionic: 0,
  };

  scores.homeric += countHits(sample, [
    /(?:^|[\s])κε(?:ν)?(?:[\s]|$)/g,
    /(?:^|[\s])μιν(?:[\s]|$)/g,
    /ἠδέ/g,
    /Πηλη/g,
    /οιο(?:[\s,.]|$)/g,
    /άων(?:[\s,.]|$)/g,
    /οισι(?:[\s,.]|$)/g,
    /ῃσι(?:[\s,.]|$)/g,
    /ἔμμεν/g,
    /ἄειδε/g,
  ]) * 3;

  scores.attic += countHits(sample, [
    /(?:^|[\s])ἄν(?:[\s]|$)/g,
    /ττ/g,
    /γίγν/g,
    /γιγν/g,
    /(?:^|[\s])οὖν(?:[\s]|$)/g,
    /Ἀθηναῖ/g,
    /ἑαυτ/g,
  ]) * 2;

  scores.koine += countHits(sample, [
    /γίν(?:ομαι|εται|ονται)/g,
    /γινωσκ/g,
    /(?:^|[\s])ἵνα(?:[\s]|$)/g,
    /οὐδὲ ἕν/g,
    /κατέλαβ/g,
    /Ἰησοῦ/g,
    /Χριστ/g,
  ]) * 2;

  scores.ionic += countHits(sample, [/σσ/g, /η/g]) * 0.05;

  if (hint && scores[hint] !== undefined) scores[hint] += 4;

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [dialect, score] = ranked[0];
  if (score < 2) {
    return { dialect: hint || "attic", confidence: "low", scores };
  }
  return {
    dialect,
    confidence: score >= 8 ? "high" : "medium",
    scores,
  };
}

export function extractVocab(text, limit = 18) {
  const freq = new Map();
  for (const token of tokenize(text)) {
    const key = normalizeGreek(token);
    if (!key || key.length < 3 || STOP.has(key)) continue;
    const prev = freq.get(key) || { form: token, key, count: 0, gloss: lookupGloss(token) };
    prev.count += 1;
    if (token.length < prev.form.length) prev.form = token;
    freq.set(key, prev);
  }
  return [...freq.values()]
    .sort((a, b) => b.count - a.count || a.form.localeCompare(b.form, "el"))
    .slice(0, limit);
}

export function styleNotes(profile, lang = "en") {
  const ru = lang === "ru";
  const notes = [];
  if (profile.dialect === "homeric") {
    notes.push(
      ru
        ? "Держи эпический слог: нестяжённые гласные, κε вместо ἄν и формы вроде -οιο / -οισι."
        : "Use epic diction: uncontracted vowels, κε for ἄν, and forms like -οιο / -οισι when you invent examples."
    );
    notes.push(
      ru
        ? "Формулы, эпитеты и метр объясняй только если ученик спросит или строка этого требует."
        : "Explain formulae, epithets, and meter only when the student asks or a line needs it."
    );
  } else if (profile.dialect === "koine") {
    notes.push(
      ru
        ? "Держи синтаксис ближе к повести койне: короткие фразы, ἵνα + сослагательное, обычная эллинистическая лексика."
        : "Keep syntax close to Koine narrative: shorter clauses, ἵνα + subjunctive, and everyday Hellenistic vocabulary."
    );
    notes.push(
      ru
        ? "Не навязывай аттический оптатив и тяжёлые частицы, если их нет в тексте."
        : "Do not force Attic optatives or heavy particles unless the loaded text uses them."
    );
  } else if (profile.dialect === "ionic") {
    notes.push(
      ru
        ? "Предпочитай ионийское η там, где в аттическом долгая α, и более открытый геродотовский ритм."
        : "Prefer Ionic η where Attic has long α, and a slightly more open, Herodotean prose rhythm."
    );
  } else {
    notes.push(
      ru
        ? "Оставайся в учебной аттической прозе: μέν/δέ, ἄν с сослагательным или желательным, стяжённые глаголы."
        : "Stay in Attic classroom prose: μέν/δέ, ἄν with subjunctive or optative, and contracted verbs."
    );
  }

  if (profile.avgSentenceLen > 22) {
    notes.push(
      ru
        ? "В тексте длинные фразы. Сначала разбери их по частям, потом проси полный перевод."
        : "The loaded text uses long sentences. Break them into clauses before asking for a full translation."
    );
  } else if (profile.avgSentenceLen < 10) {
    notes.push(
      ru
        ? "Текст короткий. Проси такие же краткие законченные греческие ответы."
        : "The loaded text is compact. Ask for short, complete Greek answers in the same rhythm."
    );
  }

  if (profile.particles.length) {
    notes.push(
      ru
        ? `В примерах используй частицы самого текста: ${profile.particles.join(", ")}.`
        : `Reuse the text's own particles when modeling Greek: ${profile.particles.join(", ")}.`
    );
  }
  if (profile.vocab.length) {
    notes.push(
      ru
        ? `Опирайся на словарь текста, особенно: ${profile.vocab.slice(0, 8).map((v) => v.form).join(", ")}.`
        : `Prefer vocabulary from the loaded text, especially: ${profile.vocab.slice(0, 8).map((v) => v.form).join(", ")}.`
    );
  }
  return notes;
}

export function analyzeCorpus(title, text, hint) {
  const clean = String(text || "").trim();
  const sentences = splitSentences(clean);
  const tokens = tokenize(clean);
  const dialectInfo = detectDialect(clean, hint);
  const vocab = extractVocab(clean);
  const particles = ["μέν", "δέ", "γάρ", "οὖν", "ἄν", "κε", "δή", "γε", "τε", "ἄρα", "τοίνυν"]
    .filter((p) => clean.includes(p));
  const avgSentenceLen = sentences.length
    ? tokens.length / sentences.length
    : tokens.length;
  const profile = {
    title: title || "Loaded text",
    text: clean,
    dialect: dialectInfo.dialect,
    confidence: dialectInfo.confidence,
    sentences,
    tokens,
    vocab,
    particles,
    avgSentenceLen: Number(avgSentenceLen.toFixed(1)),
    excerpt: sentences.slice(0, 8).join("\n"),
  };
  profile.notes = styleNotes(profile);
  return profile;
}

const ACCENT_GLOSSES = {
  "διὸς": "of Zeus",
  "διος": "of Zeus",
  "δῖος": "godlike",
};

const EXTRA_GLOSSES = {
  ζηνος: "of Zeus",
  ζευς: "Zeus",
  αειδε: "sing",
  αειδω: "I sing",
  πηληιαδεω: "of the son of Peleus",
  αχιληος: "of Achilles",
  αχιλλευς: "Achilles",
  ουλομενην: "accursed",
  μυρια: "countless",
  αλγε: "pains",
  εθηκε: "placed, caused",
  ιφθιμους: "mighty",
  ψυχας: "souls",
  αιδι: "to Hades",
  προιαψεν: "hurled forth",
  ηρωων: "of heroes",
  ελωρια: "spoils",
  τευχε: "made",
  κυνεσσιν: "for dogs",
  οιωνοισι: "for birds",
  πασι: "for all",
  ετελειετο: "was being accomplished",
  βουλη: "will, counsel",
  διαστητην: "the two stood apart",
  ερισαντε: "having quarreled",
  ατρειδης: "son of Atreus",
  αυτους: "them",
  αυτος: "self, he",
  πρωτα: "first",
  εξ: "from",
  ου: "which, where",
  αναξ: "lord",
  ανδρων: "of men",
  αρχη: "beginning",
  αρχηι: "beginning",
  λογον: "word",
  λογος: "word",
  θεον: "god",
  θεος: "god",
  εγενετο: "came into being",
  γεγονεν: "has come into being",
  ζωη: "life",
  φως: "light",
  σκοτια: "darkness",
  φαινει: "shines",
  κατελαβεν: "overcame",
  ανθρωπων: "of humans",
  παντα: "all things",
  αυτου: "of him",
  αυτω: "in him",
  χωρις: "apart from",
  δαρειου: "of Darius",
  παρυσατιδος: "of Parysatis",
  γιγνονται: "are born",
  παιδες: "children",
  δυο: "two",
  πρεσβυτερος: "elder",
  νεωτερος: "younger",
  αρταξερξης: "Artaxerxes",
  κυρος: "Cyrus",
  κυρον: "Cyrus",
  ησθενει: "was ill",
  υπωπτευε: "suspected",
  τελευτην: "end",
  βιου: "of life",
  εβουλετο: "wanted",
  αμφοτερω: "both",
  παρειναι: "to be present",
  παρων: "being present",
  ετυγχανε: "happened to be",
  μεταπεμπεται: "sends for",
  σατραπην: "satrap",
  εποιησε: "made",
  αθηναιοι: "Athenians",
  ανδρες: "men",
  πεπονθατε: "you have experienced",
  κατηγορων: "accusers",
  οιδα: "I know",
  εμαυτου: "myself",
  επελαθομην: "I forgot",
  πιθανως: "persuasively",
  ελεγον: "they spoke",
  αληθες: "true",
  ειρηκασιν: "they have said",
  ονομα: "name",
  εστι: "is",
  ειμι: "I am",
  μανθανω: "I learn",
  ελληνικην: "Greek",
  γλωτταν: "language",
  ακουεις: "you hear",
  ακουω: "I hear",
  γραφω: "I write",
  ρηματα: "words, verbs",
  φιλε: "friend",
  καλως: "well",
  μου: "of me",
  σου: "of you",
};

export function lookupGloss(form) {
  const accented = String(form || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}]/gu, "");
  if (ACCENT_GLOSSES[accented]) return ACCENT_GLOSSES[accented];
  const key = normalizeGreek(form);
  if (!key) return "";
  if (LEX_MAP.has(key)) return LEX_MAP.get(key);
  if (EXTRA_GLOSSES[key]) return EXTRA_GLOSSES[key];
  const trimmed = [
    key.replace(/ς$/, ""),
    key.replace(/ν$/, ""),
    key.replace(/ι$/, ""),
    key.replace(/ου$/, "ος"),
    key.replace(/ον$/, "ος"),
    key.replace(/ῳ$/, "ος"),
    key.replace(/ων$/, "ος"),
    key.replace(/οις$/, "ος"),
    key.replace(/αι$/, "α"),
    key.replace(/ης$/, "η"),
    key.replace(/ην$/, "η"),
  ];
  for (const variant of trimmed) {
    if (LEX_MAP.has(variant)) return LEX_MAP.get(variant);
    if (EXTRA_GLOSSES[variant]) return EXTRA_GLOSSES[variant];
  }
  return "";
}

export function answersMatch(given, expected) {
  const a = normalizeGreek(given);
  const b = normalizeGreek(expected);
  if (a && b && a === b) return true;
  const loose = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  const g = loose(given);
  const e = loose(expected);
  if (!g || !e) return false;
  if (g === e) return true;
  const aliases = {
    "human being": ["human", "person", "man", "человек"],
    "i am": ["i am", "я есмь", "я есть"],
    "the word": ["word", "the word", "слово"],
    hello: ["hello", "greetings", "rejoice", "привет"],
    teacher: ["teacher", "учитель"],
    student: ["student", "ученик"],
    "you are a student": ["you are a student", "ты ученик", "ты ученица"],
    "they say": ["they say", "они говорят"],
    "i write the word": ["i write the word", "я пишу слово"],
    "and the word was god": ["and the word was god", "и бог был слово", "и слово было бог"],
  };
  return (aliases[e] || []).includes(g);
}

const DEFAULT_MODELS = {
  puter: "gpt-6-luna",
  openrouter: "openrouter/free",
  groq: "llama-3.3-70b-versatile",
  gemini: "gemini-2.0-flash",
  deepseek: "deepseek-flash",
};

export function defaultModel(provider) {
  return DEFAULT_MODELS[provider] || DEFAULT_MODELS.puter;
}

function extractText(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text || ""))
      .join("");
  }
  return String(content);
}

async function readPuterStream(stream, onDelta) {
  let text = "";
  for await (const part of stream) {
    if (part?.type === "error") {
      throw new Error(part.message || "Puter stream error");
    }
    const delta = part?.text || "";
    if (delta) {
      text += delta;
      onDelta?.(text);
    }
  }
  return text;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

export function puterSignedIn() {
  try {
    return Boolean(window.puter?.auth?.isSignedIn?.());
  } catch {
    return false;
  }
}

export async function signInPuter() {
  if (!window.puter?.auth?.signIn) throw new Error("Puter.js is not available");
  if (puterSignedIn()) return true;
  await withTimeout(window.puter.auth.signIn(), 60000, "Puter sign-in timed out");
  return puterSignedIn();
}

async function chatPuter(messages, settings, onDelta) {
  if (!window.puter?.ai?.chat) {
    throw new Error("Puter.js is not available");
  }
  if (window.puter.auth && !puterSignedIn()) {
    await signInPuter();
  }
  const model = settings.model || defaultModel("puter");
  if (onDelta) {
    const stream = await withTimeout(
      window.puter.ai.chat(messages, {
        model,
        stream: true,
        temperature: 0.5,
      }),
      45000,
      "Puter chat timed out"
    );
    return withTimeout(readPuterStream(stream, onDelta), 45000, "Puter chat timed out");
  }
  const result = await withTimeout(
    window.puter.ai.chat(messages, {
      model,
      temperature: 0.5,
      normalize: true,
    }),
    45000,
    "Puter chat timed out"
  );
  return extractText(result?.message?.content ?? result?.text ?? result);
}

async function chatOpenAICompat(url, apiKey, model, messages, extraHeaders, onDelta, extraBody = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.5,
      stream: Boolean(onDelta),
      ...extraBody,
    }),
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(err || `HTTP ${response.status}`);
  }
  if (!onDelta) {
    const data = await response.json();
    return extractText(data?.choices?.[0]?.message?.content);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") continue;
      try {
        const json = JSON.parse(payload);
        const delta = json?.choices?.[0]?.delta?.content || "";
        if (delta) {
          text += delta;
          onDelta(text);
        }
      } catch {
        /* ignore malformed keep-alive chunks */
      }
    }
  }
  return text;
}

async function chatGemini(apiKey, model, messages, onDelta) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents,
      generationConfig: { temperature: 0.5 },
    }),
  });
  if (!response.ok) {
    throw new Error(await response.text());
  }
  const data = await response.json();
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  onDelta?.(text);
  return text;
}

export async function chatComplete(messages, settings, onDelta) {
  const provider = settings.provider || "puter";
  const model = settings.model || defaultModel(provider);
  if (provider === "puter") return chatPuter(messages, { ...settings, model }, onDelta);
  if (!settings.apiKey) throw new Error("Missing API key");
  if (provider === "openrouter") {
    return chatOpenAICompat(
      "https://openrouter.ai/api/v1/chat/completions",
      settings.apiKey,
      model,
      messages,
      { "HTTP-Referer": location.origin, "X-Title": "Glaux Ancient Greek Tutor" },
      onDelta
    );
  }
  if (provider === "groq") {
    return chatOpenAICompat(
      "https://api.groq.com/openai/v1/chat/completions",
      settings.apiKey,
      model,
      messages,
      {},
      onDelta
    );
  }
  if (provider === "gemini") return chatGemini(settings.apiKey, model, messages, onDelta);
  if (provider === "deepseek") {
    return chatOpenAICompat(
      "https://api.deepseek.com/chat/completions",
      settings.apiKey,
      model,
      messages,
      {},
      onDelta,
      { thinking: { type: "disabled" } }
    );
  }
  throw new Error("Unknown provider");
}

export function buildSystemPrompt({ settings, corpus, lessonTitle, voiceMode }) {
  const explainLang = settings.explainLang === "ru" ? "Russian" : "English";
  const level = settings.level || "beginner";
  const lines = [
    "You are Glaux, a warm Ancient Greek tutor in the spirit of Duolingo Max.",
    "Stay in character as a patient owl-teacher. Be encouraging, brief, and concrete.",
    `Explain in ${explainLang}. Keep Greek examples in polytonic Ancient Greek whenever you can.`,
    `Student level: ${level}.`,
    "Turn shape: 1) react to the student, 2) teach one small point, 3) ask one short question or give one tiny task.",
    "If the student writes unaccented or Latin-letter Greek, understand it, then show the proper polytonic form.",
    "Correct gently: give the right form, one reason, then invite a retry.",
    "Do not dump a whole grammar chapter. Prefer dialogue, parsing, translation, and composition.",
    "Never invent a citation. If you quote, use well-known public-domain lines or the loaded text.",
    "If asked for a hint, give a clue rather than the full answer.",
  ];
  if (voiceMode) {
    lines.push("This is a spoken conversation. Keep replies short enough to say aloud: usually 2 to 5 sentences.");
    lines.push("Do not use markdown, bullet lists, or long tables. Write as speech.");
    lines.push("If the student answers in Russian or English, still invite a short Greek phrase when it helps.");
  }
  if (lessonTitle) lines.push(`Current lesson: ${lessonTitle}.`);
  if (corpus) {
    lines.push("A study text is loaded. Adapt your style to it.");
    lines.push(`Title: ${corpus.title}`);
    lines.push(`Detected dialect: ${corpus.dialect} (${corpus.confidence} confidence).`);
    lines.push(`Average sentence length: ${corpus.avgSentenceLen} words.`);
    lines.push(`Style notes:\n- ${corpus.notes.join("\n- ")}`);
    lines.push(`Key vocabulary:\n${corpus.vocab.map((v) => `${v.form}${v.gloss ? " = " + v.gloss : ""}`).join(", ")}`);
    lines.push(`Excerpt:\n${corpus.excerpt}`);
    lines.push("When you invent practice sentences, imitate this author's dialect, particles, and vocabulary.");
    lines.push("Prefer questions about this text over generic textbook examples.");
  } else {
    lines.push("No custom text is loaded. Use clear Attic classroom Greek unless the student asks for Homer or Koine.");
  }
  return lines.join("\n");
}

export function localTutorReply(userText, { corpus, settings }) {
  const lang = settings.explainLang === "ru" ? "ru" : "en";
  const q = userText.toLowerCase();
  if (corpus && (q.includes("text") || q.includes("текст") || q.includes("read") || q.includes("чит"))) {
    const line = corpus.sentences[0] || corpus.excerpt;
    return lang === "ru"
      ? `Давай прочитаем первую строку:\n${line}\nКакие слова ты уже узнаёшь? Диалект текста: ${corpus.dialect}.`
      : `Let us read the first line:\n${line}\nWhich words do you already recognise? The text looks ${corpus.dialect}.`;
  }
  if (q.includes("hint") || q.includes("подсказ")) {
    return lang === "ru"
      ? "Подсказка: сначала найди глагол, потом артикль и окончание существительного."
      : "Hint: find the verb first, then the article and the noun ending.";
  }
  if (corpus) {
    return lang === "ru"
      ? `ИИ сейчас недоступен. Пока работаем с текстом «${corpus.title}». Переведи первую строку или открой карточки в Практике.`
      : `AI is offline. We can still work with “${corpus.title}”. Translate the first line, or open Practice for cards from this text.`;
  }
  return lang === "ru"
    ? "ИИ сейчас недоступен. Открой урок на главной или загрузи текст. Когда появится Puter или ключ API, я смогу разговаривать свободно."
    : "AI is offline. Open a lesson on Learn, or load a text. When Puter or an API key is available, I can talk freely.";
}

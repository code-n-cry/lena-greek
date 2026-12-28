const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

let recognition = null;
let mediaRecorder = null;
let mediaStream = null;
let chunks = [];
let currentAudio = null;
let speaking = false;

export function canListen() {
  return Boolean(SpeechRecognition || navigator.mediaDevices?.getUserMedia);
}

export function canSpeak() {
  return Boolean(window.speechSynthesis || window.puter?.ai?.txt2speech);
}

function pickVoice(langPrefix) {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  return (
    voices.find((voice) => voice.lang?.toLowerCase().startsWith(langPrefix) && voice.localService) ||
    voices.find((voice) => voice.lang?.toLowerCase().startsWith(langPrefix)) ||
    null
  );
}

function speakBrowser(text, lang) {
  return new Promise((resolve, reject) => {
    if (!window.speechSynthesis) {
      reject(new Error("speechSynthesis unavailable"));
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    const prefix = lang.slice(0, 2).toLowerCase();
    const voice = pickVoice(prefix);
    if (voice) utter.voice = voice;
    utter.rate = 0.96;
    utter.onend = () => resolve();
    utter.onerror = (event) => reject(event.error || new Error("tts failed"));
    window.speechSynthesis.speak(utter);
  });
}

async function speakPuter(text, lang) {
  if (!window.puter?.ai?.txt2speech) throw new Error("Puter TTS unavailable");
  const options =
    lang.startsWith("ru")
      ? { provider: "openai", model: "gpt-4o-mini-tts", voice: "alloy", instructions: "Speak clear Russian, warm and calm, like a tutor." }
      : lang.startsWith("el")
        ? { provider: "openai", model: "gpt-4o-mini-tts", voice: "alloy", instructions: "Read the Ancient Greek carefully and slowly." }
        : { provider: "openai", model: "gpt-4o-mini-tts", voice: "alloy", instructions: "Speak clear English, warm and calm, like a tutor." };
  const audio = await window.puter.ai.txt2speech(text.slice(0, 2800), options);
  currentAudio = audio;
  await audio.play();
  await new Promise((resolve) => {
    audio.onended = resolve;
    audio.onerror = resolve;
  });
}

export function stopSpeaking() {
  speaking = false;
  window.speechSynthesis?.cancel();
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
}

function splitSpeakable(text) {
  const clean = String(text || "")
    .replace(/[*_`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const parts = [];
  const re = /[\u0370-\u03FF\u1F00-\u1FFF]+(?:[^\u0370-\u03FF\u1F00-\u1FFFa-zA-Zа-яА-ЯёЁ]*[\u0370-\u03FF\u1F00-\u1FFF]+)*/g;
  let last = 0;
  let match;
  while ((match = re.exec(clean))) {
    if (match.index > last) parts.push({ text: clean.slice(last, match.index).trim(), greek: false });
    parts.push({ text: match[0].trim(), greek: true });
    last = match.index + match[0].length;
  }
  if (last < clean.length) parts.push({ text: clean.slice(last).trim(), greek: false });
  return parts.filter((part) => part.text);
}

export async function speakText(text, explainLang = "ru") {
  stopSpeaking();
  speaking = true;
  const mainLang = explainLang === "ru" ? "ru-RU" : "en-US";
  const parts = splitSpeakable(text);
  try {
    for (const part of parts) {
      if (!speaking) break;
      const lang = part.greek ? "el-GR" : mainLang;
      try {
        if (window.puter?.auth?.isSignedIn?.()) {
          await speakPuter(part.text, lang);
        } else {
          await speakBrowser(part.text, lang);
        }
      } catch {
        await speakBrowser(part.text, part.greek ? mainLang : lang);
      }
    }
  } finally {
    speaking = false;
    currentAudio = null;
  }
}

export function stopListening() {
  try {
    recognition?.stop();
  } catch {
    /* already stopped */
  }
  recognition = null;
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
}

async function listenWithPuter({ lang, onPartial, onFinal, onError }) {
  if (!navigator.mediaDevices?.getUserMedia) {
    onError?.(new Error("microphone unavailable"));
    return;
  }
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  chunks = [];
  mediaRecorder = new MediaRecorder(mediaStream);
  mediaRecorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  mediaRecorder.onstop = async () => {
    mediaStream?.getTracks().forEach((track) => track.stop());
    mediaStream = null;
    const blob = new Blob(chunks, { type: mediaRecorder.mimeType || "audio/webm" });
    try {
      if (!window.puter?.ai?.speech2txt) throw new Error("Puter STT unavailable");
      if (window.puter.auth && !window.puter.auth.isSignedIn?.()) {
        await window.puter.auth.signIn();
      }
      onPartial?.("…");
      const result = await window.puter.ai.speech2txt(blob, {
        language: lang.slice(0, 2),
        response_format: "text",
      });
      const text = typeof result === "string" ? result : result?.text || "";
      onFinal?.(text.trim());
    } catch (error) {
      onError?.(error);
    }
  };
  mediaRecorder.start();
}

export async function startListening({ lang = "ru-RU", onPartial, onFinal, onError }) {
  stopListening();
  stopSpeaking();
  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      let interim = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += piece;
        else interim += piece;
      }
      if (interim) onPartial?.(interim);
      if (finalText) onFinal?.(finalText.trim());
    };
    recognition.onerror = (event) => onError?.(new Error(event.error || "recognition error"));
    recognition.onend = () => {
      recognition = null;
    };
    recognition.start();
    return "browser";
  }
  await listenWithPuter({ lang, onPartial, onFinal, onError });
  return "puter";
}

export function finishPuterListen() {
  if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop();
}

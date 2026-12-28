# Glaux — Ancient Greek tutor

A Duolingo-style Ancient Greek tutor that runs entirely in the browser. Chat with a patient tutor, follow a short lesson path, and load any Greek text so the lessons and explanations adapt to that author's dialect and style.

Live site: [https://code-n-cry.github.io/lena-greek/](https://code-n-cry.github.io/lena-greek/)

## What it does

- Guided lessons: alphabet, articles, `εἰμί`, present verbs, noun cases, and first readings
- Conversational AI tutor with hints, parsing, translation, and roleplay
- Library: paste or upload a Greek text (`.txt`, `.md`)
- Style adaptation: detects Homeric, Attic, or Koine habits and reuses the loaded vocabulary
- Practice: flashcards and quizzes from the core lexicon or from your text
- Works on GitHub Pages with no backend

## AI setup

The default provider is [Puter.js](https://docs.puter.com/AI/). On the first tutor message the site asks you to sign in to Puter. New accounts receive free credits, and usage is billed to the signed-in user rather than to this repository.

You can also paste your own key in Settings:

- OpenRouter
- Groq
- Google Gemini

Keys stay in `localStorage` on your device. Do not commit keys to this repository.

Without AI, lessons, the alphabet, sample texts, and local practice still work.

## Local preview

```bash
python -m http.server 8080
```

Then open `http://127.0.0.1:8080`.

## Publish

This repository is served from the `main` branch root via GitHub Pages.

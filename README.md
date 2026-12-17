# Creative Journal

[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

I wanted a personal tracker that feels good to use, not another checklist. The idea comes from the memory jar: every week you write a note on a sticky paper, fold it and drop it into an empty jar. At the end of each month you take a few out and read them, and at the end of the year you empty the whole jar and look back at everything. That makes journaling more engaging and a little nostalgic.

Creative Journal is that jar, built digitally. It is a calm 3D room with a glass jar on a desk. I write my week on a sticky note, pick its colour (red for a tough week, yellow for an okay week, green for a great week), and watch it fold up and drop into the jar. An AI analyzer that I trained for this project sorts every note into life areas and keeps track of my wins, goals and mood. It runs in the browser, with no API key.

![The room](docs/screenshots/hero.png)

## What it does

- **A 3D room built entirely in code:** white walls with panelling, a window with blue sky and slowly drifting clouds, curtains, a wooden desk with the glass jar, a wall clock that shows the real time, and a flower pot on its own side table. No downloaded 3D models.
- **Five yellow sticky notes on the wall** with my reminders in royal-blue handwriting: *Never ever give up*, *Just do it*, *Remember the goal*, *Just manifest everything*, *Control and delay the impulses for 10 minutes*. Tapping one shows it full size.
- **A real breeze:** a steady breeze with gusts now and then, and no drawn wind lines. You see it in what it moves: the curtains billow and ripple, the corners of the wall notes lift, and the plant's stems and leaves sway. Each of these moves on its own spring, so it lags behind a gust and settles by itself. Things further from the window react later, a faint beam of sunlight comes through the window, and dust drifts in it.
- **Writing a note:** the **New journal +** button unfolds a white sticky note in two folds. The three colours sit above the note, and the paper fades to the one I pick. While I write, the AI shows which life areas the note is about and suggests a colour from my words.
- **Dropping it in:** the note folds back up. The cork is lifted off and laid on the desk, the folded note is carried over to the jar, and it falls in with gravity and settles on the pile. A small tag on the jar counts the notes.
- **AI insights:** 8 life areas (study, projects, career, health, hobbies and chess, people, mind and feelings, habits and discipline), mood, and the sentences that are wins, goals, struggles or gratitude. The insights panel shows:
  - a strip of the year's weeks, each coloured by that week's notes
  - what my notes are about
  - mood by month
  - goals I set and whether a later win followed them up
  - where the hard moments came from
- **Monthly review:** that month's notes float out of the jar and spread out as cards to read, edit or delete (with undo).
- **Year review, "Empty the jar":** the jar tips over its edge until it is almost lying on its side, and the notes slide out onto the desk. Then I get the whole year: summary, week colours and all notes grouped by month. Closing it puts every note back and the cork goes back on. Nothing is deleted.
- **Mindscape view:** the same idea as my [Mindscape Studio](https://github.com/LakshanGA-DEV/mindscape-studio-) project. My writing becomes a 3D map that assembles itself: glowing hubs for life areas, notes as small squares, threads between notes that share ideas, and a "Play my year" walkthrough that travels through the notes in order.
- **Claude as an extra option:** when the page is opened on claude.ai, Claude can read the notes too (the on-device model stays as the backup) and can write an honest month or year reflection. Elsewhere these options are hidden, and everything else still works.
- **Saving:** notes are kept in the browser and, when signed in on claude.ai, in my private storage there. There is also a copy-and-paste backup.

| Writing a note | Insights | Year review |
|---|---|---|
| ![Editor](docs/screenshots/editor.png) | ![Insights](docs/screenshots/insights.png) | ![Year review](docs/screenshots/year-review.png) |

| Mindscape | Phone |
|---|---|
| ![Mindscape](docs/screenshots/mindscape.png) | ![Phone](docs/screenshots/phone-editor.png) |

## The AI analyzer

I wanted the AI to run offline with no API key, so I first looked for something ready-made. Hugging Face has zero-shot models that run in the browser (for example `Xenova/mobilebert-uncased-mnli`). The page is hosted on claude.ai, though, and those pages cannot download files from other websites, so I trained a small model of my own instead.

| Part | What it is |
|---|---|
| Features | Hashed words, word pairs and letter chunks (3–4 letters, so typos still match), plus a 64-number word-meaning vector made from the compressed spaCy word vectors I built for Mindscape Studio, plus "how close is this word to these keywords" features for each life area and for win, goal and struggle cue words |
| Model | Three logistic-regression heads (life area, mood, sentence type), trained with scikit-learn and exported as 8-bit weights (350 KB, plus 2.7 MB of word vectors stored as base64 text for the page) |
| Browser | `app/model.js`, a plain JavaScript copy of the Python feature code. A parity test checks that it gives the same probabilities as Python (largest difference: about 1e-15) |
| Notes | A note is split into sentences and clauses; life areas take the strongest clause, mood is the length-weighted average, and wins, goals and struggles are the sentences the model is at least 50% sure about |

### How well it works

Training data is 520 journal sentences written for this project. The test set is 128 separate sentences, written in a different, casual style with slang and missing punctuation. Its SHA-256 hash is recorded so it can't be quietly changed.

| Prediction | Accuracy on the test set | With typos | Baseline |
|---|---|---|---|
| Life area (8 classes) | **91.4%** | 83.6% | 82.0% for keyword counting, 12.5% for always guessing one class |
| Mood (positive, steady, heavy) | **83.6%** | 75.0% | 38.3% for always guessing the most common mood |
| Sentence type (win, goal, struggle, reflection, gratitude) | **78.1%** | 70.3% | 27.3% for always guessing the most common type |

- **Notes with two topics:** both life areas are found in 69.6% of them.
- **First run (version 1.0):** 91.4%, 82.8% and 75.8%. I then fixed words typed without apostrophes ("couldnt") and scored the test set a second time, so treat the second run as a slightly less clean measurement.
- **GoEmotions:** I also tried adding Google's GoEmotions dataset (Reddit comments) to train mood. It made mood accuracy worse in cross-validation (71.2% against 79.6%), so it is not used.

Reports: [evaluation](reports/eval_report.json), [first evaluation](reports/eval_report_v1.0.json), [training and model selection](reports/training_report.json).

## How this was built: AI-assisted, human-directed

This project was built **with AI assistance**. Being clear about that matters to me, because I want it to be obvious which parts are my own work.

| Part of the work | Who did it |
|---|---|
| The idea: a memory jar for weekly journal notes, monthly and yearly reviews, the room, the jar, the three colours and what they mean, the five quotes, the wind and the moving plant, the unfolding note, the AI analyzer, and reusing the Mindscape idea | Me |
| Choosing the direction: on-device AI with no API key and Claude as an extra option, any number of notes, a private Claude page, approving the plan | Me |
| Writing the 3D scene, the app code, the training and evaluation scripts, the training and test sentences, the tests and the first draft of this README | AI-assisted: Claude (Anthropic) |
| The word vectors | spaCy's `en_core_web_md`, compressed in my Mindscape Studio project |
| Making sure it works | A parity test between Python and JavaScript, plus 85 browser checks. The project does not rely on trusting the AI's output |

If I rewrite or extend parts of the code myself, I will list them here so it stays clear what is independent work and what was AI-assisted.

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| 3D | three.js 0.186 (bundled in `app/vendor/three`, so the page needs no CDN) | Every model is built in code: lathe-turned glass jar with real transmission, shape-cut wall with a window opening, bendable plant stems, cloth-like curtains, clouds made from fractal noise |
| Motion | Damped springs driven by a noise-based breeze; gravity for falling notes | Movement lags, overshoots a little and settles, like real objects, at any frame rate |
| App | One HTML page with plain JavaScript modules | Simple to host as a claude.ai page or any static host |
| AI | Python (scikit-learn, NumPy, SciPy) for training, plain JavaScript for running | Small, fast (about 0.6 ms per note), no network |
| Storage | `localStorage`, plus the claude.ai artifact database when signed in | Notes survive reloads and can sync between devices |
| Tests | Playwright in headless Chrome, Node for parity | Drives the real page like a user would |

## Run it locally

```bash
python3 -m http.server 8000 --directory app      # open http://localhost:8000
```

three.js is bundled with the app; only the Google fonts come from the internet (the page falls back to system fonts without them). Notes are saved in the browser.

## Retrain the analyzer

```bash
pip install -r requirements.txt
python3 ml/train.py        # chooses settings by 5-fold cross-validation, writes app/model/journal-model.json
python3 ml/evaluate.py     # scores the sealed test set once, writes reports/eval_report.json
```

## Tests

```bash
npm install && pip install -r requirements.txt && playwright install chromium
node tests/test_parity.mjs        # browser model == Python model
python3 tests/test_app.py         # set CHROME_PATH if Chrome is not at /usr/bin/google-chrome
```

`test_app.py` covers:
- every panel and view opening and closing with its own button, with an empty jar and with notes, on a laptop and on a phone, including that nothing covers the close button
- the note unfolding white and standing out from the dimmed room (5.7:1 contrast)
- every paper colour and its text contrast (7.6:1 or more)
- the AI tags, dropping a note in, the lid closing again, and reloading
- the unsent draft coming back
- insights, monthly review, delete and undo, year review, Mindscape and settings
- keyboard focus staying inside dialogs
- a 60 fps smoothness probe through two wind gusts (no jumps in the curtain, quote notes or plant)
- a phone-size screen: tapping the sticky pad, the jar and the wall quotes, dragging to look around, and the year review
- a short phone screen, where the editor scrolls so every part stays reachable
- the jar staying upright when nothing is happening

Last run: 85 / 85 passed, and the parity test passed.

## Project layout

```
app/          the app: index.html, js/scene.js (3D room), js/main.js, js/mindscape.js, model.js, model/, vendor/three (three.js, MIT)
ml/           training data, sealed test set, word vectors, feature code, train.py, evaluate.py, export_vectors.py
reports/      training and evaluation results
tests/        Playwright checks, parity test, test harness
docs/         screenshots
```

## Changes

- **1.1:**
  - The Mindscape view could not be closed when the jar was empty (a message layer sat over the buttons). This is fixed, and every panel's close button is now tested.
  - Motion moved from cartoon to real-world: no wind lines, spring-based plant and curtains, gravity drops, natural clouds, sunlight and dust, a quartz-style clock.
  - The year review now tips the jar properly, with the notes inside it.
  - The editor stays usable with a phone keyboard open.

## Limitations

- **The test sentences were written with AI help, not taken from my real notes.** Real accuracy will probably be lower. I plan to label some of my own notes later for an honest check.
- **The model reads wording, not meaning.** It can miss a second topic in one sentence, and sarcasm or mixed feelings can confuse the mood.
- **Goal follow-up is a word-overlap rule.** A goal counts as done when a later win shares key words with it.
- **Smoothness was measured on a software GPU** by stepping the animation, not on a real phone or laptop GPU. Weaker phones get a lighter glass and lower resolution automatically.
- **Claude features only work on claude.ai,** and send the note text to Claude when you use them.
- **Pure yellow and white are close in brightness.** The yellow wall notes stand out from the white wall by colour and shadow, not by brightness alone.

## License

Original project code is available under the [MIT License](LICENSE). Third-party components keep their own licenses: three.js (MIT), the word vectors from spaCy's `en_core_web_md` (MIT), and the Caveat, Kalam and Nunito fonts (SIL Open Font License, loaded from Google Fonts). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

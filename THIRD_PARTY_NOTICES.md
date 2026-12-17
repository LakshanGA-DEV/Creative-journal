# Third-party notices

| Component | Used for | License | Where |
|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) 0.186.1 | 3D rendering, OrbitControls, RoundedBoxGeometry, RoomEnvironment | MIT | `app/vendor/three/`: the build plus the three add-ons used, unmodified, with its license in `LICENSE.txt` |
| spaCy [`en_core_web_md`](https://github.com/explosion/spacy-models) word vectors | Word-meaning features of the analyzer | MIT | `ml/vectors.bin` (and `app/model/vectors.b64.txt`, the same file as base64 text): PCA-compressed to 64 numbers per word and stored as 8-bit values in my Mindscape Studio project, reused here |
| [Caveat](https://fonts.google.com/specimen/Caveat), [Kalam](https://fonts.google.com/specimen/Kalam), [Nunito](https://fonts.google.com/specimen/Nunito) | Handwriting on the wall notes and the journal paper, interface text | SIL Open Font License 1.1 | Loaded from Google Fonts at runtime; tests use the same fonts from the `@fontsource` npm packages |

GoEmotions (Google Research) was tried for the mood head during development and dropped because it lowered accuracy; it is not included or used.

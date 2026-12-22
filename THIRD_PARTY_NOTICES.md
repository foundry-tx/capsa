# Third-party notices

Capsa is released under the MIT License (see `LICENSE`). It bundles and depends on the open-source components below.
Their full license texts are in the [`licenses/`](licenses) folder and are shipped with every packaged build.

| Component | Used for | License | Text |
|---|---|---|---|
| [Electron](https://www.electronjs.org/) (includes Chromium and Node.js) | The desktop shell | MIT (Chromium and its dependencies carry their own licenses, listed in `LICENSES.chromium.html` inside each packaged build) | [electron-MIT](licenses/electron-MIT.txt) |
| [ThumbHash](https://github.com/evanw/thumbhash) by Evan Wallace | Blurred picture previews (`renderer/vendor/thumbhash.js`) | MIT | [thumbhash-MIT](licenses/thumbhash-MIT.txt) |
| [pdf.js](https://github.com/mozilla/pdf.js) | Reading PDFs and the in-app reader, including its viewer components and icons (`renderer/vendor/pdfjs`, `renderer/vendor/pdfjs/web`) | Apache-2.0 | [pdfjs-Apache-2.0](licenses/pdfjs-Apache-2.0.txt) |
| pdf.js standard fonts | PDF rendering | Foxit and Liberation licenses | [foxit](licenses/pdfjs-font-foxit.txt), [liberation](licenses/pdfjs-font-liberation.txt) |
| pdf.js WebAssembly parts (OpenJPEG, JBIG2, QCMS, QuickJS) | PDF image decoding and scripting | Their own licenses, shipped next to the files in `renderer/vendor/pdfjs/wasm/` | `LICENSE_*` files in that folder |
| [jsQR](https://github.com/cozmo/jsQR) | Reading QR codes in pictures | Apache-2.0 | [jsqr-Apache-2.0](licenses/jsqr-Apache-2.0.txt) |
| [Tesseract.js](https://github.com/naptha/tesseract.js) | Offline text recognition (OCR) | Apache-2.0 | [tesseract.js-Apache-2.0](licenses/tesseract.js-Apache-2.0.txt) |
| `@tesseract.js-data/eng` | English OCR language data | MIT (as declared by the package) | package metadata |
| [Human](https://github.com/vladmandic/human) | Detecting people and objects in pictures | MIT | [human-MIT](licenses/human-MIT.txt) |
| `@vladmandic/human-models` (BlazeFace, CenterNet) | Models for the above | MIT (as declared by the package) | [human-models-MIT](licenses/human-models-MIT.txt) |
| FaceRes (from [vladmandic/human-models](https://github.com/vladmandic/human-models), made from the HSE_FaceRec_tf model) | Optional: telling whether two faces look alike, to suggest a name you gave before. Off until switched on in Settings | MIT for the repository. The upstream model's own licence still needs checking, see below | [human-models-MIT](licenses/human-models-MIT.txt) |
| [transformers.js](https://github.com/huggingface/transformers.js) | Runs the smart-search models in the window (`renderer/vendor/ai`) | Apache-2.0 | [transformers.js-Apache-2.0](licenses/transformers.js-Apache-2.0.txt) |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | Runs the models (WebAssembly) | MIT | [onnxruntime-web-MIT](licenses/onnxruntime-web-MIT.txt) |
| [SigLIP base patch16-224](https://huggingface.co/google/siglip-base-patch16-224) (Google; quantized ONNX conversion by Xenova) | Understanding pictures and short phrases | Apache-2.0 | [siglip-Apache-2.0](licenses/siglip-Apache-2.0.txt) |
| [CLIP ViT-B/32](https://github.com/openai/CLIP) word list (`vocab.json` only, no model) | Dictionary for correcting misspelled searches | MIT | [clip-MIT](licenses/clip-MIT.txt) |
| [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) (quantized ONNX conversion by Xenova) | Understanding sentences | Apache-2.0 | [all-MiniLM-L6-v2-Apache-2.0](licenses/all-MiniLM-L6-v2-Apache-2.0.txt) |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv4 detection and recognition models, packaged for ONNX by `@gutenye/ocr-models` | Reading text in pictures | Apache-2.0 (models), MIT (package) | [paddleocr-Apache-2.0](licenses/paddleocr-Apache-2.0.txt) |
| Inter | Interface font | SIL Open Font License 1.1 | [font-inter](licenses/font-inter-OFL-1.1.txt) |
| Newsreader | Reading font | SIL Open Font License 1.1 | [font-newsreader](licenses/font-newsreader-OFL-1.1.txt) |
| Instrument Serif | Display font | SIL Open Font License 1.1 | [font-instrument-serif](licenses/font-instrument-serif-OFL-1.1.txt) |
| Nunito Sans | Interface font | SIL Open Font License 1.1 | [font-nunito-sans](licenses/font-nunito-sans-OFL-1.1.txt) |
| Caveat | Handwriting font | SIL Open Font License 1.1 | [font-caveat](licenses/font-caveat-OFL-1.1.txt) |

Fonts come from the [Fontsource](https://fontsource.org/) packages; the Open Font License allows bundling and redistribution
as long as the license text travels with the fonts, which is why it is included here.

## Please double-check before a public release

- The face and object **model files** (`renderer/vendor/human/models`) are declared MIT by the npm package. Confirm the
  upstream licenses of the BlazeFace and CenterNet models themselves.
- **FaceRes** (`faceres.json`, `faceres.bin`, 7 MB) comes from the `vladmandic/human-models` repository (MIT, commit `a4bcf70`), which says it was
  generated from `HSE-asavchenko/HSE_FaceRec_tf`. Confirm that project's licence and the licence of the data it was trained on before a public release.
  Face matching uses it only when the user switches it on.
- The English OCR language data is declared MIT by its package. Confirm against the upstream Tesseract data license.
- **Smart-search model files** are downloaded by `npm run models`, not stored in git. Confirm each model's license on its own page
  (SigLIP: Apache-2.0, MiniLM: Apache-2.0, PP-OCRv4: Apache-2.0) and note that the training data of SigLIP and MiniLM is not covered by those licenses.
  The Apache-2.0 files in `licenses/` are the standard license text; add each upstream project's own copyright line before release.
  Image-text models like SigLIP are known to reproduce social biases (for example in how it matches people or occupations to words); Capsa only uses it to rank
  your own pictures against your own search words, but say so if you describe it.
- Re-run a license scan (for example `npx license-checker --production`) whenever dependencies change.

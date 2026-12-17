"""Writes app/model/vectors.b64.txt: the word vectors as base64 text, because claude.ai pages only serve text and media files."""
import base64, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
open(os.path.join(ROOT, "app", "model", "vectors.b64.txt"), "w").write(base64.b64encode(open(os.path.join(ROOT, "ml", "vectors.bin"), "rb").read()).decode())

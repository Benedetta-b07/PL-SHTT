#!/usr/bin/env python3
"""
Split raw_md/cau_hoi_on_tap.md into batches of at most 40 MCQ questions each:
  data/chapters/batch_01.json, batch_02.json, ...
Each item has structure:
  { id, chapter, question, options: {A, B, C, D}, answer: "", explanation: "" }
"""

from __future__ import annotations

import html
import json
import math
import re
import sys
from pathlib import Path

BATCH_SIZE = 40


def preprocess_text(raw_text: str) -> str:
    """Clean markdown/OCR artifacts while keeping question & option delimiters intact."""
    lines = raw_text.splitlines()
    cleaned_lines: list[str] = []
    for line in lines:
        s = html.unescape(line).strip()
        if not s:
            continue
        # Skip image references or title banner
        if re.match(r"^!\[[^\]]*\]\([^)]*\)$", s):
            continue
        if re.match(r"^##\s+CÂU HỎI ÔN TẬP", s, re.IGNORECASE):
            continue
        # Strip leading markdown heading / list markers
        s = re.sub(r"^#{1,6}\s+", "", s)
        s = re.sub(r"^[-*•]\s+", "", s)
        # Unescape numbered markdown escapes
        s = s.replace("\\.", ".")
        cleaned_lines.append(s)
    return "\n".join(cleaned_lines)


def parse_options(block_body: str) -> tuple[str, dict[str, str]]:
    """
    Extract (question_text, {A, B, C, D}) from a single question block.
    Handles options on separate lines, concatenated on the same line, or
    out-of-order (e.g. A -> C -> B -> D from 2-column PDF layouts).
    """
    flat = re.sub(r"\s+", " ", block_body).strip()

    # Find all candidate option markers: A., B., C., D. (or A), A:)
    # Must be preceded by start-of-string or whitespace/punctuation
    marker_re = re.compile(r"(?:^|(?<=[\s:?.!\"”]))([ABCD])\s*[.):]\s+")
    raw_matches = list(marker_re.finditer(flat))

    # Pick the first occurrence of each letter A, B, C, D (avoiding false matches like "Điều A." inside text if already seen)
    seen: dict[str, re.Match] = {}
    for m in raw_matches:
        letter = m.group(1)
        # Skip false positives like "Cả A và B" (no dot after A, already handled by [.):])
        if letter not in seen:
            seen[letter] = m

    if not seen:
        return flat, {"A": "", "B": "", "C": "", "D": ""}

    # Sort found markers by their position in the text
    ordered = sorted(seen.items(), key=lambda kv: kv[1].start())
    q_text = flat[: ordered[0][1].start()].strip()

    options: dict[str, str] = {"A": "", "B": "", "C": "", "D": ""}
    for i, (letter, m) in enumerate(ordered):
        start = m.end()
        end = ordered[i + 1][1].start() if i + 1 < len(ordered) else len(flat)
        options[letter] = flat[start:end].strip()

    return q_text, options


def split_questions(raw_text: str) -> list[dict]:
    cleaned = preprocess_text(raw_text)

    # Match every "Câu N." or "Câu N:" or "Câu N " (where N is 1..999)
    # Require start of text or whitespace/punctuation before "Câu"
    cau_re = re.compile(r"(?:^|(?<=[\s\n]))Câu\s+(\d+)\s*[.:]?\s+", re.MULTILINE)
    matches = list(cau_re.finditer(cleaned))

    # Filter out false positives where "Câu N" appears inside prose (e.g., if number jumps wildly)
    # Keep sequentially increasing or valid unique question numbers 1..700
    valid_matches: list[re.Match] = []
    seen_nums: set[int] = set()
    for m in matches:
        num = int(m.group(1))
        if num in seen_nums:
            # Check if this duplicate has options right after it, otherwise skip
            continue
        seen_nums.add(num)
        valid_matches.append(m)

    questions: list[dict] = []
    for idx, m in enumerate(valid_matches):
        num = int(m.group(1))
        start = m.end()
        end = valid_matches[idx + 1].start() if idx + 1 < len(valid_matches) else len(cleaned)
        body = cleaned[start:end].strip()
        q_text, options = parse_options(body)
        questions.append({
            "id": f"q{num:03d}",
            "chapter": 0,
            "question": q_text,
            "options": options,
            "answer": "",
            "explanation": "",
        })

    return questions


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    repo_root = Path(__file__).resolve().parent.parent
    input_path = repo_root / "raw_md" / "cau_hoi_on_tap.md"
    out_dir = repo_root / "data" / "chapters"
    out_dir.mkdir(parents=True, exist_ok=True)

    raw_text = input_path.read_text(encoding="utf-8")
    questions = split_questions(raw_text)

    # Remove old batch_*.json files before writing fresh ones
    for old in out_dir.glob("batch_*.json"):
        old.unlink()

    num_batches = math.ceil(len(questions) / BATCH_SIZE)
    for b in range(num_batches):
        chunk = questions[b * BATCH_SIZE : (b + 1) * BATCH_SIZE]
        batch_path = out_dir / f"batch_{b + 1:02d}.json"
        batch_path.write_text(
            json.dumps(chunk, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    # Quality check
    incomplete = [
        q["id"]
        for q in questions
        if not q["question"] or any(not q["options"].get(k) for k in ("A", "B", "C", "D"))
    ]
    print(f"Tổng số câu hỏi bóc được : {len(questions)}")
    print(f"Tổng số file batch tạo ra: {num_batches} (tối đa {BATCH_SIZE} câu/file)")
    print(f"Số câu thiếu phương án A/B/C/D hoặc đề bài: {len(incomplete)}")
    if incomplete:
        print("Danh sách câu cần kiểm tra:", incomplete[:30])
    return 0


if __name__ == "__main__":
    sys.exit(main())

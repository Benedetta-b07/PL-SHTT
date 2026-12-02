#!/usr/bin/env python3
"""
Parse 3 Markdown study sources in raw_md/ into data/theory.js (`const THEORY_DATA = [...]`):
  1. group="slide"   : Lý thuyết tổng hợp (Slide BG PL VÀ SỞ HỮU TRÍ TUỆ.2025...)
  2. group="outline" : Đề cương trọng tâm (Đề cương PLDC.md)
  3. group="cases"   : Bài tập tình huống (BT Tình huống Pháp luật đại cương - CLB HTHT.md)
"""

from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

IMG_RE = re.compile(r"^!\[[^\]]*\]\([^)]*\)$")
IMG_REF_RE = re.compile(r"^!\[[^\]]*\]\[[^\]]+\]$")
IMG_DEF_RE = re.compile(r"^\[[^\]]+\]:\s*data:image/", re.IGNORECASE)
LATEX_NOISE_RE = re.compile(r"^\$\$.*\$\$$")
PAGE_NUM_RE = re.compile(r"^\d{1,3}$")
BOILERPLATE_HEADING_RE = re.compile(
    r"^(?:BÀI GIẢNG MÔN|LỊCH SỬ CÁC HỌC THUYẾT|HỌC VIỆN CÔNG NGHỆ BƯU CHÍNH|PHÁP LUẬT\s*&\s*SỞ HỮU TRÍ TUỆ|ôn thật kỹ nhé)",
    re.IGNORECASE,
)


def clean_line(raw: str) -> str:
    s = html.unescape(raw).strip()
    if not s:
        return ""
    if IMG_RE.match(s) or IMG_REF_RE.match(s) or IMG_DEF_RE.match(s):
        return ""
    if LATEX_NOISE_RE.match(s) or PAGE_NUM_RE.match(s):
        return ""
    if s in {"一", "l", "I", "|", "-"}:
        return ""
    # Normalize slide bullet symbols
    s = re.sub(r"^-\s*[❖▪•►➢➤✓✔]+\s*", "- ", s)
    s = re.sub(r"^[❖▪•►➢➤✓✔]+\s*", "- ", s)
    s = re.sub(r"^\\-\s*", "- ", s)
    s = re.sub(r"^(\d+)\\\.\s*", r"\1. ", s)
    s = re.sub(r"^\+\s+", "- ", s)
    return s.strip()


def clean_block(raw_lines: list[str]) -> str:
    out: list[str] = []
    for raw in raw_lines:
        s = clean_line(raw)
        if not s:
            if out and out[-1] != "":
                out.append("")
            continue
        if s.startswith("## "):
            h = s[3:].strip()
            if BOILERPLATE_HEADING_RE.match(h) or len(h) <= 2:
                continue
            s = f"**{h}**"
        out.append(s)
    while out and out[0] == "":
        out.pop(0)
    while out and out[-1] == "":
        out.pop()
    # Join paragraphs cleanly
    blocks: list[list[str]] = []
    cur: list[str] = []
    for line in out:
        if line == "":
            if cur:
                blocks.append(cur)
                cur = []
        else:
            cur.append(line)
    if cur:
        blocks.append(cur)
    return "\n\n".join("\n".join(b) for b in blocks)


def parse_slide_bg(md_text: str) -> list[dict]:
    """Split Slide BG into 8 thematic modules and clean sections."""
    lines = md_text.splitlines()
    # Locate exact line indices for each major module
    module_specs = [
        ("slide-1", 1, "Chuyên đề 1", "Lý luận chung về Nhà nước", r"^##\s+1\.1\s+Lý luận chung về nhà nước"),
        ("slide-2", 2, "Chuyên đề 2", "Lý luận chung về Pháp luật, QPPL, QHPL & VPPL", r"^##\s+1\.2\s+Những vấn đề lý luận chung về pháp luật"),
        ("slide-3", 3, "Chuyên đề 3", "Luật Hiến pháp & Bộ máy Nhà nước Việt Nam", r"^##\s+Luật Hiến pháp Việt Nam"),
        ("slide-4", 4, "Chuyên đề 4", "Luật Hành chính & Phòng, chống tham nhũng", r"^##\s+Luật hành chính Việt Nam"),
        ("slide-5", 5, "Chuyên đề 5", "Luật Dân sự & Tố tụng dân sự", r"^##\s+LUẬT DÂN SỰ"),
        ("slide-6", 6, "Chuyên đề 6", "Luật Hình sự & Tố tụng hình sự", r"^##\s+LUÀT HÈNHSU"),
        ("slide-7", 7, "Chuyên đề 7", "Luật Lao động", r"^##\s+ậ\s*t\s+Khái niệm:"),
        ("slide-8", 8, "Chuyên đề 8", "Luật Sở hữu trí tuệ", r"^##\s+Mục đích ban hành"),
    ]

    starts: list[tuple[int, tuple]] = []
    for spec in module_specs:
        pat = re.compile(spec[4], re.IGNORECASE)
        found_idx = None
        for idx, line in enumerate(lines):
            if pat.search(line.strip()):
                found_idx = idx
                break
        if found_idx is not None:
            starts.append((found_idx, spec))

    starts.sort(key=lambda x: x[0])
    chapters: list[dict] = []

    ocr_title_fixes = {
        "Mit Chi quan": "Mặt chủ quan của vi phạm pháp luật",
        "LUÀT HÈNHSU": "Khái quát Luật Hình sự",
        "LUÁT HÈNHI SU": "Đối tượng & Phương pháp điều chỉnh Luật Hình sự",
        "P LIEE": "Tội phạm trong Luật Hình sự",
        "ậ t Khái niệm:": "Khái niệm Luật Lao động",
        "ăn cứ phát sinh quyền SHTT": "Căn cứ phát sinh quyền Sở hữu trí tuệ",
        "Chring6 Lat tha  t tag den p": "Luật Dân sự & Tố tụng dân sự",
    }

    for i, (start_idx, spec) in enumerate(starts):
        end_idx = starts[i + 1][0] if i + 1 < len(starts) else len(lines)
        chunk = lines[start_idx:end_idx]
        mod_id, mod_num, mod_label, mod_title, _ = spec

        sections: list[dict] = []
        cur_title: str | None = None
        cur_lines: list[str] = []

        def flush_sec() -> None:
            nonlocal cur_title, cur_lines
            body = clean_block(cur_lines)
            if cur_title and body:
                # Merge if same title as previous section
                if sections and sections[-1]["title"].lower() == cur_title.lower():
                    sections[-1]["content"] = (sections[-1]["content"] + "\n\n" + body).strip()
                else:
                    sec_num = len(sections) + 1
                    sections.append({
                        "id": f"{mod_id}-sec-{sec_num}",
                        "number": sec_num,
                        "title": cur_title,
                        "content": body,
                    })
            cur_title = None
            cur_lines = []

        for raw in chunk:
            s = html.unescape(raw).strip()
            if s.startswith("## "):
                h = s[3:].strip()
                if BOILERPLATE_HEADING_RE.match(h) or len(h) <= 2:
                    continue
                h = ocr_title_fixes.get(h, h)
                h = re.sub(r"^[❖▪•]+\s*", "", h).strip()
                if cur_title is not None and not clean_block(cur_lines):
                    # Combine consecutive headings or replace generic one
                    cur_title = h
                else:
                    flush_sec()
                    cur_title = h
            else:
                if cur_title is None:
                    cur_title = "Tổng quan"
                cur_lines.append(raw)

        flush_sec()
        if sections:
            chapters.append({
                "id": mod_id,
                "group": "slide",
                "number": mod_num,
                "chapterLabel": mod_label,
                "title": mod_title,
                "sections": sections,
            })

    return chapters


def parse_outline(md_text: str) -> list[dict]:
    """Parse Đề cương PLDC.md grouped by Chương."""
    lines = md_text.splitlines()
    chap_re = re.compile(r"^##\s+Chương\s+([\d\s+]+)\s*:\s*(.+)$", re.IGNORECASE)
    major_sec_re = re.compile(r"^##\s+(?:[IVX]+\.\s+.*?(\d+)\.|(\d+)\.)\s*(.+)$")

    chapters: list[dict] = []
    cur_chap: dict | None = None
    cur_sec: dict | None = None
    sec_raw: list[str] = []

    def flush_sec() -> None:
        nonlocal cur_sec, sec_raw
        if cur_chap is not None and cur_sec is not None:
            body = clean_block(sec_raw)
            if body:
                cur_sec["content"] = body
                cur_chap["sections"].append(cur_sec)
        cur_sec = None
        sec_raw = []

    for raw in lines:
        s = html.unescape(raw).strip()
        m_chap = chap_re.match(s)
        if m_chap:
            flush_sec()
            ch_label_num = m_chap.group(1).strip()
            ch_title = m_chap.group(2).strip()
            ch_num = int(re.match(r"\d+", ch_label_num).group(0))
            cur_chap = {
                "id": f"outline-{ch_num}",
                "group": "outline",
                "number": ch_num,
                "chapterLabel": f"Đề cương Chương {ch_label_num}",
                "title": ch_title,
                "sections": [],
            }
            chapters.append(cur_chap)
            cur_sec = {
                "id": f"outline-{ch_num}-sec-0",
                "number": 1,
                "title": "Mục tiêu & Khái quát trọng tâm",
                "content": "",
            }
            sec_raw = []
            continue

        if cur_chap is None:
            continue

        m_sec = major_sec_re.match(s)
        if m_sec:
            flush_sec()
            sec_title = m_sec.group(3).strip()
            sec_num = len(cur_chap["sections"]) + 1
            cur_sec = {
                "id": f"{cur_chap['id']}-sec-{sec_num}",
                "number": sec_num,
                "title": sec_title,
                "content": "",
            }
            sec_raw = []
            continue

        if cur_sec is None:
            sec_num = len(cur_chap["sections"]) + 1
            cur_sec = {
                "id": f"{cur_chap['id']}-sec-{sec_num}",
                "number": sec_num,
                "title": "Nội dung trọng tâm",
                "content": "",
            }
        sec_raw.append(raw)

    flush_sec()
    # Renumber sections cleanly starting from 1
    for ch in chapters:
        for idx, sec in enumerate(ch["sections"], 1):
            sec["number"] = idx
            sec["id"] = f"{ch['id']}-sec-{idx}"
    return chapters


def parse_cases(md_text: str) -> list[dict]:
    """
    Parse BT Tình huống Pháp luật đại cương - CLB HTHT.md into collapsible case cards
    where each exercise has `content` (đề bài) and `solution` (hướng dẫn giải).
    """
    lines = md_text.splitlines()
    dang_re = re.compile(r"^##\s+Dạng\s+(\d+)\s*:\s*(.+)$", re.IGNORECASE)
    sol_marker_re = re.compile(r"^##\s*\[Hướng dẫn giải\]", re.IGNORECASE)
    # Matches "Bài tập 2...", "## Bài tâp 1...", "## Bài tâp 6...", or numbered sub-case "1. Theo khoản..." inside Dạng 1
    baitap_re = re.compile(r"^(?:##\s*)?Bài\s+t[âậ]p\s+(\d+)\.?\s*(.*)$", re.IGNORECASE)
    subcase_re = re.compile(r"^(\d+)\.\s+(Theo\s+(?:khoản|quy định).*)$", re.IGNORECASE)

    # First split into Dạng blocks
    dang_blocks: list[tuple[int, str, list[str]]] = []
    cur_dang: tuple[int, str, list[str]] | None = None
    for raw in lines:
        s = html.unescape(raw).strip()
        m = dang_re.match(s)
        if m:
            if cur_dang:
                dang_blocks.append(cur_dang)
            cur_dang = (int(m.group(1)), m.group(2).strip(), [])
        elif cur_dang is not None:
            cur_dang[2].append(raw)
    if cur_dang:
        dang_blocks.append(cur_dang)

    chapters: list[dict] = []
    for dang_num, dang_title, block_lines in dang_blocks:
        sections: list[dict] = []
        intro_lines: list[str] = []
        in_exercises = False

        cur_ex_title: str | None = None
        cur_prob: list[str] = []
        cur_sol: list[str] = []
        in_solution = False

        def flush_ex() -> None:
            nonlocal cur_ex_title, cur_prob, cur_sol, in_solution
            if cur_ex_title:
                prob_text = clean_block(cur_prob)
                sol_text = clean_block(cur_sol)
                if prob_text or sol_text:
                    sec_num = len(sections) + 1
                    sec_obj = {
                        "id": f"case-d{dang_num}-sec-{sec_num}",
                        "number": sec_num,
                        "title": cur_ex_title,
                        "content": prob_text,
                    }
                    if sol_text:
                        sec_obj["solution"] = sol_text
                    sections.append(sec_obj)
            cur_ex_title = None
            cur_prob = []
            cur_sol = []
            in_solution = False

        def flush_intro() -> None:
            nonlocal intro_lines
            body = clean_block(intro_lines)
            if body:
                sec_num = len(sections) + 1
                sections.append({
                    "id": f"case-d{dang_num}-sec-{sec_num}",
                    "number": sec_num,
                    "title": "Phương pháp & Kiến thức nền",
                    "content": body,
                })
            intro_lines = []

        for raw in block_lines:
            s = html.unescape(raw).strip()
            if not s:
                if not in_exercises:
                    intro_lines.append(raw)
                elif in_solution:
                    cur_sol.append(raw)
                else:
                    cur_prob.append(raw)
                continue

            if sol_marker_re.match(s):
                in_solution = True
                continue

            m_bt = baitap_re.match(s)
            if m_bt:
                if not in_exercises:
                    flush_intro()
                    in_exercises = True
                else:
                    flush_ex()
                bt_num = m_bt.group(1)
                bt_rest = m_bt.group(2).strip()
                # If this is the wrapper heading "Bài tập 1. Hãy xác định..." before subcases 1..4
                if dang_num == 1 and bt_num == "1" and "Hãy xác định" in bt_rest:
                    # Wait for subcases 1..4
                    cur_ex_title = None
                else:
                    short_title = f"Bài tập {bt_num}"
                    if bt_rest and len(bt_rest) <= 75 and not bt_rest.startswith("Tình huống:"):
                        short_title = f"Bài tập {bt_num}: {bt_rest}"
                    cur_ex_title = short_title
                    if bt_rest:
                        cur_prob.append(bt_rest)
                continue

            if dang_num == 1 and in_exercises:
                m_sub = subcase_re.match(s)
                if m_sub:
                    flush_ex()
                    sub_num = m_sub.group(1)
                    cur_ex_title = f"Bài tập 1.{sub_num} – Xác định bộ phận QPPL"
                    cur_prob.append(m_sub.group(2))
                    continue

            if not in_exercises:
                intro_lines.append(raw)
            else:
                if cur_ex_title is None:
                    cur_ex_title = f"Tình huống Dạng {dang_num}"
                if in_solution:
                    cur_sol.append(raw)
                else:
                    cur_prob.append(raw)

        if not in_exercises:
            flush_intro()
        else:
            flush_ex()

        chapters.append({
            "id": f"case-dang-{dang_num}",
            "group": "cases",
            "number": dang_num,
            "chapterLabel": f"Dạng {dang_num}",
            "title": dang_title,
            "sections": sections,
        })

    return chapters


def build_all_theory(repo_root: Path) -> list[dict]:
    raw_dir = repo_root / "raw_md"
    slide_file = next(raw_dir.glob("Slide BG*.md"))
    outline_file = next(raw_dir.glob("*Đề cương*.md"))
    cases_file = next(raw_dir.glob("BT Tình huống*.md"))

    data: list[dict] = []
    slide_data = parse_slide_bg(slide_file.read_text(encoding="utf-8"))
    outline_data = parse_outline(outline_file.read_text(encoding="utf-8"))
    cases_data = parse_cases(cases_file.read_text(encoding="utf-8"))

    data.extend(slide_data)
    data.extend(outline_data)
    data.extend(cases_data)
    return data


def export_to_js(data: list[dict], output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    json_str = json.dumps(data, ensure_ascii=False, indent=2)
    js_content = (
        "// Auto-generated by scripts/parse_theory.py\n"
        "// Offline theory dataset: Slide BG + Đề cương trọng tâm + Bài tập tình huống\n"
        f"const THEORY_DATA = {json_str};\n"
    )
    output_path.write_text(js_content, encoding="utf-8")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    repo_root = Path(__file__).resolve().parent.parent
    output_path = repo_root / "data" / "theory.js"

    data = build_all_theory(repo_root)
    export_to_js(data, output_path)

    for group_key, group_name in [
        ("slide", "Lý thuyết tổng hợp (Slide BG)"),
        ("outline", "Đề cương trọng tâm"),
        ("cases", "Bài tập tình huống"),
    ]:
        items = [d for d in data if d["group"] == group_key]
        secs = sum(len(d["sections"]) for d in items)
        sols = sum(1 for d in items for s in d["sections"] if s.get("solution"))
        extra = f", {sols} bài có hướng dẫn giải đóng/mở" if group_key == "cases" else ""
        print(f"[{group_name}] {len(items)} nhóm, {secs} mục{extra}")
        for d in items:
            print(f"   - {d['chapterLabel']}: {d['title']} ({len(d['sections'])} mục)")

    print(f"\nĐã xuất thành công -> {output_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

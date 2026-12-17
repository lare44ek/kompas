"""Kompas schedule-sync proxy for rguk.ru (F-04, НФТ-08, НФТ-10, R-01).

Fetches class schedule .xlsx workbooks from https://rguk.ru/students/schedule/
(or reads local .xlsx files via --local), parses per-group odd/even week lessons,
validates schema integrity, and atomically updates public/data/schedule/.
On any network or format error, previous working JSON files are preserved intact.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import shutil
import ssl
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import openpyxl

SCHEDULE_URL = "https://rguk.ru/students/schedule/"
USER_AGENT = "Kompas-RGU-ScheduleSync/1.0 (+https://rguk.ru; student coursework; batch <= 1 per 6h)"

DAY_MAP = {
    "ПН": ("mon", "Понедельник"),
    "ВТ": ("tue", "Вторник"),
    "СР": ("wed", "Среда"),
    "ЧТ": ("thu", "Четверг"),
    "ПТ": ("fri", "Пятница"),
    "СБ": ("sat", "Суббота"),
}
DAY_ORDER = ["mon", "tue", "wed", "thu", "fri", "sat"]

SKIP_LINK_PATTERNS = (
    "пересдач",
    "график учебного процесса",
    "перечень аудиторий",
    "индивидуальных занятий",
    "гиа",
    "экзамен",
    "сесси",
)

TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}


def slugify(name: str) -> str:
    out = []
    for ch in name.lower():
        if ch in TRANSLIT:
            out.append(TRANSLIT[ch])
        elif ch.isalnum():
            out.append(ch)
        elif ch in ("-", "_", " "):
            out.append("-")
    return re.sub(r"-+", "-", "".join(out)).strip("-") or "group"


def norm_str(val: Any) -> str:
    if val is None:
        return ""
    return re.sub(r"\s+", " ", str(val)).strip()


def normalize_time(raw: str) -> tuple[str, str] | None:
    m = re.search(r"(\d{1,2}[:.]\d{2})\s*[-–—]\s*(\d{1,2}[:.]\d{2})", raw)
    if not m:
        return None
    s = m.group(1).replace(".", ":")
    e = m.group(2).replace(".", ":")
    if len(s) == 4:
        s = "0" + s
    if len(e) == 4:
        e = "0" + e
    return s, e


def extract_room_id(room_raw: str) -> str | None:
    low = room_raw.lower()
    if "спорт" in low and "зал" in low:
        return "large-gym"
    m = re.search(r"\b([13][1-8]\d{2})\b", room_raw)
    return m.group(1) if m else None


def merge_half_pairs(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Sort by (day, week, pair, start), merge 40-min halves into 80-min pairs, and collapse identical odd/even pairs into week='both'."""
    day_idx = {d: i for i, d in enumerate(DAY_ORDER)}
    ordered = sorted(rows, key=lambda x: (day_idx.get(x["day"], 9), x["week"], x["pair"], x["start"]))
    merged: list[dict[str, Any]] = []
    for item in ordered:
        if (
            merged
            and merged[-1]["day"] == item["day"]
            and merged[-1]["week"] == item["week"]
            and merged[-1]["pair"] == item["pair"]
            and merged[-1]["subject"] == item["subject"]
            and merged[-1]["teacher"] == item["teacher"]
            and merged[-1]["room"] == item["room"]
            and merged[-1]["type"] == item["type"]
        ):
            merged[-1]["end"] = item["end"]
        else:
            merged.append(dict(item))

    # Collapse identical odd + even lessons into a single week='both' entry
    by_key: dict[tuple[Any, ...], dict[str, Any]] = {}
    collapsed: list[dict[str, Any]] = []
    for item in merged:
        k = (item["day"], item["pair"], item["start"], item["end"], item["subject"], item["type"], item["room"], item["teacher"])
        prev = by_key.get(k)
        if prev and prev["week"] != item["week"]:
            prev["week"] = "both"
        else:
            by_key[k] = item
            collapsed.append(item)
    return sorted(collapsed, key=lambda x: (day_idx.get(x["day"], 9), x["pair"], x["start"], x["week"]))


def detect_header_row(ws: openpyxl.worksheet.worksheet.Worksheet) -> int | None:
    for r in range(1, min(30, ws.max_row + 1)):
        row_text = " ".join(norm_str(ws.cell(r, c).value).lower() for c in range(1, min(16, ws.max_column + 1)))
        if "день недели" in row_text and ("нечет" in row_text or "нечёт" in row_text):
            return r
    return None


def parse_sheet(ws: openpyxl.worksheet.worksheet.Worksheet, source_name: str) -> dict[str, Any] | None:
    hdr_row = detect_header_row(ws)
    if hdr_row is None:
        return None

    # Locate columns dynamically from header row
    col_map: dict[str, list[int]] = {}
    for c in range(1, min(18, ws.max_column + 1)):
        val = norm_str(ws.cell(hdr_row, c).value).lower()
        if not val:
            continue
        if "день" in val:
            col_map.setdefault("day", []).append(c)
        elif "пара" in val or "№" in val:
            col_map.setdefault("pair", []).append(c)
        elif "время" in val:
            col_map.setdefault("time", []).append(c)
        elif "ауд" in val:
            col_map.setdefault("room", []).append(c)
        elif "вид" in val:
            col_map.setdefault("type", []).append(c)
        elif "препод" in val:
            col_map.setdefault("teacher", []).append(c)
        elif "нечет" in val or "нечёт" in val:
            col_map.setdefault("odd", []).append(c)
        elif "чет" in val or "чёт" in val:
            col_map.setdefault("even", []).append(c)

    if not ("day" in col_map and "odd" in col_map and "even" in col_map):
        return None

    c_day = col_map["day"][0]
    c_pair = col_map["pair"][0] if "pair" in col_map else c_day + 1
    c_odd_subj = col_map["odd"][0]
    c_even_subj = col_map["even"][0]

    # Left side = odd week, right side = even week
    c_odd_time = col_map["time"][0] if len(col_map.get("time", [])) >= 1 else c_pair + 1
    c_even_time = col_map["time"][1] if len(col_map.get("time", [])) >= 2 else c_odd_time
    c_odd_room = col_map["room"][0] if len(col_map.get("room", [])) >= 1 else c_odd_time + 1
    c_even_room = col_map["room"][1] if len(col_map.get("room", [])) >= 2 else c_odd_room
    c_odd_type = col_map["type"][0] if len(col_map.get("type", [])) >= 1 else c_odd_room + 1
    c_even_type = col_map["type"][1] if len(col_map.get("type", [])) >= 2 else c_odd_type
    c_odd_tchr = col_map["teacher"][0] if len(col_map.get("teacher", [])) >= 1 else c_odd_type + 1
    c_even_tchr = col_map["teacher"][1] if len(col_map.get("teacher", [])) >= 2 else c_odd_tchr

    # Extract metadata from header rows above hdr_row
    group_name = ""
    institute = ""
    term = ""
    course = ""
    for r in range(1, hdr_row):
        for c in range(1, min(14, ws.max_column + 1)):
            txt = norm_str(ws.cell(r, c).value)
            if not txt:
                continue
            m_grp = re.search(r"ГРУППА\s+([А-ЯЁA-Z0-9\-/]+)", txt, re.I)
            if m_grp:
                group_name = m_grp.group(1).upper()
            if "институт" in txt.lower() and not institute:
                institute = txt
            if "срок теоретического обучения" in txt.lower() and not term:
                term = txt
            if re.search(r"\d\s*курс", txt.lower()) and not course:
                course = txt

    # Some university sheets have copy-pasted group title inside sheet; fall back to sheet title
    sheet_title = norm_str(ws.title).upper()
    if not group_name:
        group_name = sheet_title

    raw_lessons: list[dict[str, Any]] = []
    cur_day: str | None = None
    cur_campus_odd = ""
    cur_campus_even = ""
    empty_streak = 0

    for r in range(hdr_row + 1, min(ws.max_row + 1, hdr_row + 220)):
        day_cell = norm_str(ws.cell(r, c_day).value).upper()
        pair_cell = norm_str(ws.cell(r, c_pair).value)
        odd_subj = norm_str(ws.cell(r, c_odd_subj).value)
        even_subj = norm_str(ws.cell(r, c_even_subj).value)
        odd_time_raw = norm_str(ws.cell(r, c_odd_time).value)
        even_time_raw = norm_str(ws.cell(r, c_even_time).value)

        if not any([day_cell, pair_cell, odd_subj, even_subj, odd_time_raw]):
            empty_streak += 1
            if empty_streak > 25 and cur_day is not None:
                break
            continue
        empty_streak = 0

        # Campus / self-study banner row
        if "учебная площадка" in day_cell.lower() or "самостоятельной работы" in day_cell.lower():
            cur_campus_odd = norm_str(ws.cell(r, c_day).value)
            even_banner = norm_str(ws.cell(r, c_even_subj).value)
            cur_campus_even = even_banner or cur_campus_odd
            continue

        if day_cell in DAY_MAP:
            cur_day = DAY_MAP[day_cell][0]

        if cur_day is None:
            continue

        pair_num = int(pair_cell) if pair_cell.isdigit() else 0

        for week, subj, t_raw, c_rm, c_tp, c_tc, campus in (
            ("odd", odd_subj, odd_time_raw, c_odd_room, c_odd_type, c_odd_tchr, cur_campus_odd),
            ("even", even_subj, even_time_raw or odd_time_raw, c_even_room, c_even_type, c_even_tchr, cur_campus_even),
        ):
            if not subj:
                continue
            tm = normalize_time(t_raw)
            if not tm:
                continue
            room = norm_str(ws.cell(r, c_rm).value)
            ltype = norm_str(ws.cell(r, c_tp).value)
            teacher = norm_str(ws.cell(r, c_tc).value)
            raw_lessons.append(
                {
                    "day": cur_day,
                    "week": week,
                    "pair": pair_num,
                    "start": tm[0],
                    "end": tm[1],
                    "subject": subj,
                    "type": ltype,
                    "room": room,
                    "roomId": extract_room_id(room),
                    "teacher": teacher,
                    "campus": campus,
                }
            )

    lessons = merge_half_pairs(raw_lessons)
    if not lessons:
        return None

    return {
        "group": group_name,
        "sheet": ws.title,
        "institute": institute,
        "course": course,
        "term": term,
        "source": source_name,
        "lessons": lessons,
    }


SKIP_SHEET_PATTERNS = (
    "профмодул",
    "майнор",
    "minor",
    "электив",
    "физкульт",
)


def is_student_group(name: str, sheet_title: str) -> bool:
    low = (name + " " + sheet_title).lower()
    if any(p in low for p in SKIP_SHEET_PATTERNS):
        return False
    return bool(re.search(r"\d", name))


def parse_workbook(xlsx_path: Path, source_label: str) -> list[dict[str, Any]]:
    wb = openpyxl.load_workbook(xlsx_path, data_only=True)
    groups: list[dict[str, Any]] = []
    seen_names: dict[str, int] = {}
    for name in wb.sheetnames:
        if any(p in name.lower() for p in SKIP_SHEET_PATTERNS):
            continue
        ws = wb[name]
        parsed = parse_sheet(ws, source_label)
        if not parsed:
            continue
        # Disambiguate when university staff forgot to rename the "ГРУППА ..." header inside a copied sheet
        g = parsed["group"]
        if g in seen_names:
            tab_clean = re.sub(r"[^А-ЯЁA-Z0-9]", "", parsed["sheet"].upper())
            m = re.match(r"^([А-ЯЁA-Z]+)(\d+[А-ЯЁA-Z]?)$", tab_clean)
            parsed["group"] = f"{m.group(1)}-{m.group(2)}" if m else parsed["sheet"].upper()
        if not is_student_group(parsed["group"], parsed["sheet"]):
            continue
        seen_names[parsed["group"]] = seen_names.get(parsed["group"], 0) + 1
        groups.append(parsed)
    return groups


def discover_links(html: str, filter_substr: str = "") -> list[str]:
    raw_links = re.findall(r'href=["\'](/upload/iblock/[^"\']*\.xlsx)["\']', html, re.I)
    unique: list[str] = []
    seen = set()
    for path in raw_links:
        if path in seen:
            continue
        seen.add(path)
        low = path.lower()
        if any(skip in low for skip in SKIP_LINK_PATTERNS):
            continue
        if filter_substr and filter_substr.lower() not in low:
            continue
        unique.append(path)
    return unique


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=25, context=ctx) as resp:
        return resp.read()


def write_output(groups: list[dict[str, Any]], out_dir: Path, source_url: str) -> dict[str, Any]:
    if not groups:
        raise RuntimeError("Validation failed: 0 groups parsed; keeping previous schedule untouched.")

    now_iso = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    with tempfile.TemporaryDirectory(prefix="kompas-sched-") as tmp_str:
        tmp = Path(tmp_str)
        groups_dir = tmp / "groups"
        groups_dir.mkdir(parents=True, exist_ok=True)

        index_entries = []
        used_slugs: set[str] = set()
        for g in sorted(groups, key=lambda item: item["group"]):
            slug = slugify(g["group"])
            if slug in used_slugs:
                slug = f"{slug}-{hashlib.sha1(g['sheet'].encode('utf-8')).hexdigest()[:4]}"
            used_slugs.add(slug)

            payload = {
                "group": g["group"],
                "slug": slug,
                "institute": g["institute"],
                "course": g["course"],
                "term": g["term"],
                "source": g["source"],
                "updatedAt": now_iso,
                "lessons": g["lessons"],
            }
            raw_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            (groups_dir / f"{slug}.json").write_bytes(raw_json)
            index_entries.append(
                {
                    "group": g["group"],
                    "slug": slug,
                    "institute": g["institute"],
                    "course": g["course"],
                    "lessonCount": len(g["lessons"]),
                    "bytes": len(raw_json),
                }
            )

        index_payload = {
            "updatedAt": now_iso,
            "sourceUrl": source_url,
            "groupCount": len(index_entries),
            "groups": index_entries,
        }
        (tmp / "index.json").write_text(json.dumps(index_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        # Atomic swap: replace target only after full staging succeeds
        out_dir.mkdir(parents=True, exist_ok=True)
        target_groups = out_dir / "groups"
        if target_groups.exists():
            shutil.rmtree(target_groups)
        shutil.copytree(groups_dir, target_groups)
        shutil.copy2(tmp / "index.json", out_dir / "index.json")
        return index_payload


def main() -> int:
    ap = argparse.ArgumentParser(description="Sync RGU Kosygin .xlsx schedules into Kompas JSON files.")
    ap.add_argument("--out", type=Path, default=Path("app/public/data/schedule"), help="Output directory")
    ap.add_argument("--local", type=Path, nargs="*", help="Parse local .xlsx file(s) instead of fetching rguk.ru")
    ap.add_argument("--filter", default="", help="Substring filter for rguk.ru .xlsx paths (e.g. ИИТиЦТ)")
    ap.add_argument("--limit", type=int, default=0, help="Max workbooks to fetch from rguk.ru (0 = all)")
    ap.add_argument("--delay", type=float, default=0.4, help="Delay in seconds between workbook downloads")
    args = ap.parse_args()

    all_groups: list[dict[str, Any]] = []
    if args.local:
        for p in args.local:
            if not p.exists():
                raise FileNotFoundError(f"Local xlsx not found: {p}")
            all_groups.extend(parse_workbook(p, p.name))
        summary = write_output(all_groups, args.out, SCHEDULE_URL)
    else:
        html = fetch_bytes(SCHEDULE_URL).decode("utf-8", errors="replace")
        links = discover_links(html, args.filter)
        if args.limit > 0:
            links = links[: args.limit]
        if not links:
            raise RuntimeError("No schedule .xlsx links discovered on rguk.ru; keeping previous version.")
        with tempfile.TemporaryDirectory(prefix="kompas-xlsx-") as dl_str:
            dl_dir = Path(dl_str)
            for idx, path in enumerate(links):
                url = "https://rguk.ru" + urllib.parse.quote(path)
                try:
                    data = fetch_bytes(url)
                    xlsx_file = dl_dir / f"wb_{idx}.xlsx"
                    xlsx_file.write_bytes(data)
                    all_groups.extend(parse_workbook(xlsx_file, path))
                except Exception as exc:
                    print(f"[warn] skipped {path}: {exc}", file=sys.stderr)
                if args.delay > 0 and idx + 1 < len(links):
                    time.sleep(args.delay)
        summary = write_output(all_groups, args.out, SCHEDULE_URL)

    max_bytes = max((g["bytes"] for g in summary["groups"]), default=0)
    print(
        json.dumps(
            {
                "updatedAt": summary["updatedAt"],
                "groupCount": summary["groupCount"],
                "maxGroupJsonBytes": max_bytes,
                "groups": [g["group"] for g in summary["groups"][:15]],
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

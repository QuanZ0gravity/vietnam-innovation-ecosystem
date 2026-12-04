"""Kiểm tra dữ liệu: schema, trùng lặp, tham chiếu. Chạy: python tools/validate.py"""
import csv, difflib, glob, json, os, re, sys, unicodedata
import yaml
from jsonschema import Draft202012Validator, FormatChecker

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
schema = json.load(open(os.path.join(ROOT, "schema", "actor.schema.json"), encoding="utf-8"))
# FormatChecker bật kiểm tra "format": "date" (YYYY-MM-DD) trong schema
validator = Draft202012Validator(schema, format_checker=FormatChecker())
errors = []

def norm(s):
    return re.sub(r"\W+", "", (s or "").lower())

STOP = r"\b(cong ty|co phan|ctcp|tnhh|jsc|co ltd|ltd|pte|llc|inc|group|truong|the|vietnam|viet nam|investment fund|ventures?)\b"
ABBR = {r"\bdh\b": "dai hoc", r"\bdhdn\b": "dai hoc da nang", r"\bdmst\b": "doi moi sang tao", r"\bnc\b": "nghien cuu", r"\bspkt\b": "su pham ky thuat"}

def fold(s):
    s = (s or "").replace("đ", "d").replace("Đ", "D")
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)).lower()
    for k, v in ABBR.items():
        s = re.sub(k, v, s)
    s = re.sub(STOP, " ", s)
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", s).split())

def similar(a, b, ta=None, tb=None):
    """Hai tên gần giống: giống nhau trên 85% theo ký tự, hoặc trùng từ 75% trở lên.
    Lọc nhanh bằng độ dài và các giới hạn trên của difflib trước khi tính đầy đủ."""
    if not a or not b:
        return False
    ta = ta if ta is not None else set(a.split())
    tb = tb if tb is not None else set(b.split())
    if ta and tb and len(ta & tb) / len(ta | tb) >= 0.75:
        return True
    la, lb = len(a), len(b)
    if 2 * min(la, lb) / (la + lb) <= 0.85:
        return False
    sm = difflib.SequenceMatcher(None, a, b)
    return sm.real_quick_ratio() > 0.85 and sm.quick_ratio() > 0.85 and sm.ratio() > 0.85

ids, names, sites, places = {}, {}, {}, set()
for region_dir in sorted(glob.glob(os.path.join(ROOT, "data", "*"))):
    if not os.path.isdir(region_dir):
        continue
    pfile = os.path.join(region_dir, "places.yaml")
    if os.path.exists(pfile):
        places |= {p["id"] for p in (yaml.safe_load(open(pfile, encoding="utf-8")) or [])}
    for path in sorted(glob.glob(os.path.join(region_dir, "actors", "*.yaml"))):
        rel = os.path.relpath(path, ROOT)
        rec = yaml.safe_load(open(path, encoding="utf-8"))
        for e in validator.iter_errors(rec):
            errors.append(f"{rel}: {'/'.join(map(str, e.path)) or '(gốc)'}: {e.message}")
        rid = rec.get("id")
        if rid != os.path.splitext(os.path.basename(path))[0]:
            errors.append(f"{rel}: id '{rid}' phải trùng tên tệp")
        if rid in ids:
            errors.append(f"{rel}: id trùng với {ids[rid]}")
        ids[rid] = rel
        n = norm(rec.get("name", {}).get("vi"))
        if n and n in names:
            errors.append(f"{rel}: tên trùng với {names[n]} (nếu là hai tổ chức khác nhau, ghi rõ trong tên)")
        names.setdefault(n, rel)
        w = (rec.get("website") or "").lower().rstrip("/").replace("://www.", "://")
        if w and w in sites:
            errors.append(f"{rel}: website trùng với {sites[w]}")
        if w:
            sites.setdefault(w, rel)
        if rec.get("place") and rec["place"] not in places:
            errors.append(f"{rel}: place '{rec['place']}' không có trong places.yaml")

# Tên gần giống nhau: báo lỗi, trừ cặp đã được xác nhận là hai tác nhân khác nhau
allowed = set()
for region_dir in sorted(glob.glob(os.path.join(ROOT, "data", "*"))):
    nd = os.path.join(region_dir, "not-duplicates.csv")
    if os.path.exists(nd):
        for row in csv.DictReader(open(nd, encoding="utf-8")):
            allowed.add(frozenset((row["a"], row["b"])))
folded = []
for rid, rel in ids.items():
    rec = yaml.safe_load(open(os.path.join(ROOT, rel), encoding="utf-8"))
    names = [rec.get("name", {}).get("vi")] + (rec.get("alt_names") or [])
    fn = [fold(n) for n in names if n]
    folded.append((rid, rel, [(x, set(x.split())) for x in fn]))
for i, (ia, ra, na) in enumerate(folded):
    for ib, rb, nb in folded[i + 1:]:
        if frozenset((ia, ib)) in allowed:
            continue
        if any(similar(x, y, tx, ty) for x, tx in na for y, ty in nb):
            errors.append(f"{ra}: có thể trùng với {rb}. Nếu là một, hãy gộp hồ sơ; nếu khác nhau, thêm cặp id vào not-duplicates.csv")

for region_dir in sorted(glob.glob(os.path.join(ROOT, "data", "*"))):
    rfile = os.path.join(region_dir, "relations.csv")
    if os.path.exists(rfile):
        for i, row in enumerate(csv.DictReader(open(rfile, encoding="utf-8")), start=2):
            for side in ("from", "to"):
                if row[side] not in ids:
                    errors.append(f"{os.path.relpath(rfile, ROOT)}:{i}: '{row[side]}' không tồn tại")

# sự kiện
import datetime as _dt
_ev_ids = {}
for _f in sorted(glob.glob(os.path.join(ROOT, "data", "*", "events.yaml"))):
    _rel = os.path.relpath(_f, ROOT)
    for _k, _ev in enumerate(yaml.safe_load(open(_f, encoding="utf-8")) or [], 1):
        for _req in ("id", "title", "start", "venue", "organizer", "source"):
            if not _ev.get(_req):
                errors.append(f"{_rel}#{_k}: thiếu '{_req}'")
        try:
            _s = _dt.date.fromisoformat(str(_ev.get("start"))); _e = _dt.date.fromisoformat(str(_ev.get("end") or _ev.get("start")))
            if _e < _s: errors.append(f"{_rel}#{_k}: ngày kết thúc trước ngày bắt đầu")
        except Exception:
            errors.append(f"{_rel}#{_k}: ngày phải có dạng YYYY-MM-DD")
        if _ev.get("id") in _ev_ids: errors.append(f"{_rel}#{_k}: id sự kiện trùng với {_ev_ids[_ev['id']]}")
        _ev_ids[_ev.get("id")] = _rel
        for _o in _ev.get("organizer_ids") or []:
            if _o not in ids: errors.append(f"{_rel}#{_k}: organizer_ids '{_o}' không tồn tại")

opp_schema = Draft202012Validator(json.load(open(os.path.join(ROOT, "schema", "opportunity.schema.json"), encoding="utf-8")), format_checker=FormatChecker())
AGGREGATORS = ("startupdanang.vn",)
for region_dir in sorted(glob.glob(os.path.join(ROOT, "data", "*"))):
    ofile = os.path.join(region_dir, "opportunities.yaml")
    if not os.path.exists(ofile):
        continue
    rel = os.path.relpath(ofile, ROOT)
    seen = set()
    for item in yaml.safe_load(open(ofile, encoding="utf-8")) or []:
        oid = item.get("id")
        for e in opp_schema.iter_errors(item):
            errors.append(f"{rel} [{oid}]: {'/'.join(map(str, e.path)) or '(gốc)'}: {e.message}")
        _ed = str(item.get("event_date") or "")
        if len(_ed) == 10:
            try: _dt.date.fromisoformat(_ed)
            except ValueError: errors.append(f"{rel} [{oid}]: event_date '{_ed}' không phải ngày hợp lệ")
        if oid in seen:
            errors.append(f"{rel}: id '{oid}' bị trùng")
        seen.add(oid)
        for k in ("apply_url", "primary_source"):
            if any(a in (item.get(k) or "") for a in AGGREGATORS):
                errors.append(f"{rel} [{oid}]: {k} phải là trang của đơn vị tổ chức, không phải trang tổng hợp; chuyển liên kết này sang secondary_sources")
        for x in (item.get("organizer_ids") or []) + (item.get("participants") or []):
            if x not in ids:
                errors.append(f"{rel} [{oid}]: '{x}' không có trong danh bạ")

# Mọi tệp YAML khác trong data/ (số liệu tham chiếu, site.yaml…) phải đọc được, để lỗi cú pháp
# được phát hiện ở bước kiểm tra thay vì làm hỏng bước dựng trang.
for path in sorted(glob.glob(os.path.join(ROOT, "data", "**", "*.yaml"), recursive=True)):
    if os.sep + "actors" + os.sep in path:
        continue
    try:
        yaml.safe_load(open(path, encoding="utf-8"))
    except yaml.YAMLError as ex:
        errors.append(f"{os.path.relpath(path, ROOT)}: YAML không hợp lệ: {str(ex).splitlines()[0]}")

if errors:
    print(f"Có {len(errors)} lỗi:\n" + "\n".join(errors))
    sys.exit(1)
print(f"OK: {len(ids)} tác nhân, không có lỗi.")

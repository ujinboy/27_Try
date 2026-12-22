"""Build baechi17.html from 2027_정시배치표_17개교_가나다군_대입닷컴.xlsx.

usage: python tools/build_baechi17.py [xlsx_path] [-o out.html]
"""
import argparse
import json
import os
import shutil
import sys
import tempfile

import openpyxl

DEFAULT_SRC = r"D:\ujinboy\OneDrive\2027입시전략\2027_정시배치표_17개교_가나다군_대입닷컴.xlsx"
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "baechi17_template.html")
UNIVS = ["고려대", "연세대", "성균관대", "한양대", "한국외대", "중앙대", "서강대", "경희대", "서울시립대",
         "동국대", "건국대", "홍익대", "서울과기대", "숭실대", "세종대", "광운대", "국민대"]
GROUPS = ["가", "나", "다"]
# 입시요강 탭: 정시분석랩 대학 페이지 링크만 저장 (페이지 본문은 수집하지 않음)
YOGANG_BASE = "https://jungsie.com/data/univ/"
YOGANG_SLUG = {"고려대": "korea", "연세대": "yonsei", "성균관대": "skku", "한양대": "hanyang",
               "한국외대": "hufs", "중앙대": "cau", "서강대": "sogang", "경희대": "khu",
               "서울시립대": "uos", "동국대": "dongguk", "건국대": "konkuk", "홍익대": "hongik",
               "서울과기대": "seoultech", "숭실대": "soongsil", "세종대": "sejong",
               "광운대": "kwangwoon", "국민대": "kookmin"}


def open_wb(path):
    try:
        return openpyxl.load_workbook(path, data_only=True)
    except PermissionError:
        # Excel holds a lock on open files; read a temp copy instead.
        tmp = os.path.join(tempfile.gettempdir(), "baechi17_src.xlsx")
        shutil.copyfile(path, tmp)
        return openpyxl.load_workbook(tmp, data_only=True)


def parse_cell(v):
    blocks, cur = [], None
    if not v:
        return blocks
    for line in str(v).split("\n"):
        s = line.strip()
        if not s:
            continue
        if s.startswith("[") and "]" in s:
            cur = {"u": s[1:s.index("]")], "m": []}
            blocks.append(cur)
        elif cur is not None:
            cur["m"].append(s)
        else:
            raise ValueError(f"major without university header: {s!r}")
    return blocks


def read_grid(ws):
    rows = list(ws.iter_rows(values_only=True))
    cols = [str(c) for c in rows[0][1:] if c]
    labels, cells = [], []
    for r in rows[1:]:
        if not r[0]:
            continue
        labels.append(str(r[0]))
        cells.append([parse_cell(c) for c in r[1:1 + len(cols)]])
    return {"rows": labels, "cols": cols, "cells": cells}


def band_key(label):
    return -int(label.split("~")[0])


def verify(wb, grids):
    # 통합_목록: one row per (군, 구간, 대학, 모집단위)
    ref = set()
    for r in wb["통합_목록"].iter_rows(min_row=2, values_only=True):
        if r[0]:
            ref.add((r[0][0], str(r[1]), r[2], r[3]))
    got = set()
    n = 0
    for k, g in grids.items():
        for i, label in enumerate(g["rows"]):
            for cell in g["cells"][i]:
                for b in cell:
                    for m in b["m"]:
                        got.add((k, label, b["u"], m))
                        n += 1
    if got != ref or n != len(ref):
        print("missing:", sorted(ref - got)[:10], "extra:", sorted(got - ref)[:10], file=sys.stderr)
        raise SystemExit(f"verify failed: grid {n} entries vs 통합_목록 {len(ref)}")
    unknown = {u for _, _, u, _ in got} - set(UNIVS)
    if unknown:
        raise SystemExit(f"verify failed: unknown universities {unknown}")
    # 대학x군_요약: unit counts per university per 군
    for r in wb["대학x군_요약"].iter_rows(min_row=2, values_only=True):
        if r[0] not in UNIVS:
            continue
        for gi, k in enumerate(GROUPS):
            want = r[1 + gi * 2]
            want = 0 if want in (None, "-") else int(want)
            have = sum(1 for e in got if e[0] == k and e[2] == r[0])
            if want != have:
                raise SystemExit(f"verify failed: {r[0]} {k}군 summary {want} vs grid {have}")
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src", nargs="?", default=DEFAULT_SRC)
    ap.add_argument("-o", "--out", default=os.path.join(REPO, "baechi17.html"))
    a = ap.parse_args()

    wb = open_wb(a.src)
    grids = {k: read_grid(wb[f"{k}군_그리드"]) for k in GROUPS}
    n = verify(wb, grids)
    bands = sorted({r for g in grids.values() for r in g["rows"]}, key=band_key)
    yogang = [{"u": u, "url": YOGANG_BASE + YOGANG_SLUG[u]} for u in UNIVS]
    data = {"univs": UNIVS, "groups": GROUPS, "bands": bands, "G": grids, "yogang": yogang}
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    with open(TEMPLATE, encoding="utf-8") as f:
        page = f.read()
    page = page.replace("__DATA__", js).replace("__SOURCE__", os.path.basename(a.src))
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print(f"ok: {n} units, {len(bands)} bands -> {a.out}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

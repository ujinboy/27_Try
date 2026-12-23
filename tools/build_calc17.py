"""Build calc17.html (정시 환산 계산기). 성적 데이터는 포함하지 않는다.

usage: python tools/build_calc17.py [-o out.html]
inputs: tools/calc17_engine.js, tools/calc17_template.html, tools/byeonpyo/*.json
"""
import argparse
import json
import os
import sys

TOOLS = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(TOOLS)
BP = os.path.join(TOOLS, "byeonpyo")
UNIVS = ["고려대", "연세대", "성균관대", "한양대", "한국외대", "중앙대", "서강대", "경희대", "서울시립대",
         "동국대", "건국대", "홍익대", "서울과기대", "숭실대", "세종대", "광운대", "국민대"]


def load(name, key="table"):
    with open(os.path.join(BP, name), encoding="utf-8") as f:
        d = json.load(f)
    return d[key]


def check_full(t, name):
    assert sorted(int(k) for k in t) == list(range(101)), f"{name}: 0~100 전 구간이 아님"
    assert all(t[str(p)] > t[str(p - 1)] for p in range(1, 101)), f"{name}: 단조증가 아님"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("-o", "--out", default=os.path.join(REPO, "calc17.html"))
    a = ap.parse_args()

    tables = {
        "khu": load("khu.json"),
        "konkuk": load("konkuk.json"),
        "unified": load("unified.json", "general_social_science"),
        "hufs_partial": load("hufs_partial.json"),
        "stdmax": load("stdmax2027.json", "max"),
        "hufs": load("hufs2027.json"),
        "chungang_ga": load("chungang_ga.json"),
        "chungang_na_da": load("chungang_na_da.json"),
        "korea": load("korea.json"),
        "yonsei": load("yonsei.json"),
        "sungsil": load("sungsil.json"),
    }
    for k in ("khu", "konkuk", "unified", "hufs", "chungang_ga", "chungang_na_da", "korea", "yonsei", "sungsil"):
        check_full(tables[k], k)
    data = {"univs": UNIVS, "tables": tables}
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    with open(os.path.join(TOOLS, "calc17_engine.js"), encoding="utf-8") as f:
        engine = f.read()
    with open(os.path.join(TOOLS, "calc17_template.html"), encoding="utf-8") as f:
        page = f.read()
    page = page.replace("__ENGINE__", engine.replace("</", "<\\/")).replace("__DATA__", js)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print("ok ->", a.out, len(page), "bytes")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

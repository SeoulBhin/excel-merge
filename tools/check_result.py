"""화면에서 받은 엑셀을 openpyxl 로 읽어 정답표와 한 칸씩 비교한다. 엔진 코드는 쓰지 않는다."""
import datetime as dt
import json
import pathlib
import sys

from openpyxl import load_workbook

truth = json.loads((pathlib.Path(__file__).parent.parent / "samples/expected.json").read_text(encoding="utf-8"))
wb = load_workbook(sys.argv[1], read_only=True)


def rows(name):
    it = wb[name].iter_rows(values_only=True)
    head = next(it)
    return [dict(zip(head, r)) for r in it]


def text(v):
    return "" if v is None else v.date().isoformat() if isinstance(v, dt.datetime) else str(v)


place = lambda r: (r["원본 파일"], r["원본 줄"])
got = {place(r): r for r in rows("결과")}
review = {place(r) for r in rows("확인할 목록")}
dup = {place(r) for r in rows("변경 로그") if r["구분"] == "중복 제거"}
lost = wrong = 0
for e in truth["rows"]:
    k = (e["file"], e["row"])
    where = {"result": got, "review": review, "duplicate": dup}[e["want"]]
    if k not in where:
        lost += 1
    elif e["want"] == "result":
        wrong += sum(text(got[k][f]) != str(v) for f, v in zip(truth["fields"], e["cells"]))
extra = len(got) + len(review) + len(dup) - len(truth["rows"])
print(f"받은 파일: 결과 {len(got)} + 중복 {len(dup)} + 확인 {len(review)} | 잘못 놓인 행 {lost} | 틀린 셀 {wrong} | 남는 행 {extra}")
sys.exit(bool(lost or wrong or extra))

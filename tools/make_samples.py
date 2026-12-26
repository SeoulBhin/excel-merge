"""채점용 예시 파일을 만든다. 정답을 먼저 정한 뒤 파일마다 다르게 어지럽힌다.
엔진(SheetJS)과 다른 라이브러리(openpyxl)로 써서 서로를 확인하게 한다. 이름·번호는 전부 가짜."""
import csv
import datetime as dt
import json
import pathlib
import random

from openpyxl import Workbook
from openpyxl.styles import Font

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIELDS = ["date", "order", "branch", "name", "phone", "item", "qty", "amount", "memo"]
KO = dict(date="주문일", order="주문번호", branch="지점", name="고객명", phone="연락처", item="상품명", qty="수량", amount="금액", memo="비고")

D = {
    "iso": lambda d: d.isoformat(),
    "dot": lambda d: f"{d.year}.{d.month}.{d.day}",
    "dotsp": lambda d: f"{d.year}. {d.month}. {d.day}.",
    "slash": lambda d: d.strftime("%Y/%m/%d"),
    "ko": lambda d: f"{d.year}년 {d.month}월 {d.day}일",
    "compact": lambda d: d.strftime("%Y%m%d"),
    "cell": lambda d: d,
}
P = {
    "dash": lambda p: f"{p[:3]}-{p[3:7]}-{p[7:]}",
    "plain": lambda p: p,
    "space": lambda p: f"{p[:3]} {p[3:7]} {p[7:]}",
    "dot": lambda p: f"{p[:3]}.{p[3:7]}.{p[7:]}",
    "intl": lambda p: f"+82 {p[1:3]}-{p[3:7]}-{p[7:]}",
    "num": lambda p: int(p),
}
N = {
    "num": lambda n: n,
    "comma": lambda n: f"{n:,}",
    "won": lambda n: f"{n:,}원",
    "sign": lambda n: f"₩{n:,}",
    "text": lambda n: str(n),
}

# 파일마다 다른 버릇: (파일, 열 이름, 열 순서, 제목 줄 수, 날짜, 전화, 금액, 특징)
STYLES = [
    ("01_강남.xlsx", {}, FIELDS, 0, "iso", "dash", "num", set()),
    ("02_부산.xlsx", dict(date="주문일자", phone="휴대폰", amount="판매금액"), FIELDS[::-1], 2, "dot", "plain", "won", {"total"}),
    ("03_대구.csv", dict(date="주문 일자", name="성함", item="품명"), FIELDS, 0, "slash", "num", "comma", {"cp949"}),
    ("04_인천.xlsx", dict(phone="전화번호", memo="메모"), FIELDS, 1, "cell", "space", "num", {"blank"}),
    ("05_광주.xlsx", dict(amount="금액(원)", item="제품명"), FIELDS[2:] + FIELDS[:2], 0, "ko", "dot", "sign", {"merge"}),
    ("06_대전.csv", dict(date="주문날짜", branch="매장명"), FIELDS, 0, "compact", "dash", "text", {"bom"}),
    ("07_울산.xlsx", dict(phone="핸드폰", qty="주문수량"), FIELDS, 3, "dotsp", "intl", "comma", {"total", "space"}),
    ("08_수원.xlsx", dict(name="이름"), FIELDS, 0, "cell", "num", "num", {"repeat"}),
    ("09_제주.xlsx", dict(order="주문ID", memo="특이사항"), FIELDS, 1, "iso", "dash", "won", {"space", "blank"}),
    ("10_세종.xlsx", dict(branch="점포명", amount="매출액"), FIELDS, 0, "slash", "plain", "text", {"total"}),
]
# 사람이 봐야 하는 값: 엔진이 고치면 틀린 것
BAD = [("date", "26.12.01"), ("date", "3/4/2026"), ("date", "2026-02-30"), ("date", "미정"), ("amount", "1,20"), ("amount", "1.2만"),
       ("amount", "(3,000)"), ("phone", "010-123-456"), ("phone", "010-1111-2222 / 010-3333-4444"), ("qty", "3박스"), ("item", "#N/A")]


def build(out: pathlib.Path, styles, per_file: int, seed: int, n_dup: int, n_conflict: int, n_bad: int):
    out.mkdir(parents=True, exist_ok=True)
    rnd = random.Random(seed)
    serial = 0

    def fresh(branch):
        nonlocal serial
        serial += 1
        qty = rnd.randint(1, 20)
        return dict(
            date=dt.date(2026, 1, 1) + dt.timedelta(days=rnd.randrange(360)), order=f"A-{serial:06d}", branch=branch,
            name=rnd.choice("김이박최정강조윤장임") + rnd.choice("민서지현도윤하은준우") + rnd.choice("준아호연우진영수"),
            phone=f"010{rnd.randrange(2000, 9999)}{rnd.randrange(10000):04d}", item=rnd.choice(["머그컵", "노트", "볼펜 세트", "에코백", "달력 2027"]),
            qty=qty, amount=qty * rnd.choice([1500, 3200, 12000, 45000]), memo=rnd.choice(["", "", "", "선물 포장", "문 앞에 두기"]))

    plan = [[dict(row=fresh(s[0][3:5]), want="result") for _ in range(per_file)] for s in styles]
    pool = [(f, i) for f in range(len(styles)) for i in range(per_file)]
    rnd.shuffle(pool)
    for _ in range(n_bad):  # 읽을 수 없는 값
        f, i = pool.pop()
        plan[f][i] = dict(row=plan[f][i]["row"], want="review", bad=BAD[_ % len(BAD)])
    for _ in range(n_dup):  # 앞 파일의 행을 뒤 파일에 똑같이 한 번 더
        a, b = sorted((pool.pop(), pool.pop()))
        plan[b[0]][b[1]] = dict(row=dict(plan[a[0]][a[1]]["row"]), want="duplicate")
    for _ in range(n_conflict):  # 주문번호는 같은데 수량이 다른 행
        a, b = sorted((pool.pop(), pool.pop()))
        plan[a[0]][a[1]]["want"] = "review"
        plan[b[0]][b[1]] = dict(row={**plan[a[0]][a[1]]["row"], "qty": plan[a[0]][a[1]]["row"]["qty"] + 1}, want="review")

    expected = []
    for (file, names, order, title, ds, ps, ns, traits), rows in zip(styles, plan):
        # 세로 병합은 지점이 이어질 때만 같은 값이다. 중복으로 들어온 다른 지점 행에서 끊는다
        grid, no = [], 0
        for t in range(title):
            grid.append([["2026년 주문 내역"], ["작성: 담당자"], []][t])
        head = [names.get(f, KO[f]) for f in order]
        grid.append(head)
        where = []
        for i, e in enumerate(rows):
            r = e["row"]
            cells = dict(r, date=D[ds](r["date"]), phone=P[ps](r["phone"]), amount=N[ns](r["amount"]))
            if "space" in traits and i % 7 == 0:
                cells["name"] = f"  {r['name']} "
            if "bad" in e:
                cells[e["bad"][0]] = e["bad"][1]
            if "blank" in traits and i % 50 == 49:
                grid.append([])
            if "repeat" in traits and i and i % 300 == 0:
                grid.append(head)
            grid.append([cells[f] if cells[f] != "" else None for f in order])
            where.append(len(grid))
            truth = dict(r, date=r["date"].isoformat(), phone=P["dash"](r["phone"]))
            expected.append(dict(file=file, row=len(grid), want=e["want"], cells=[truth[f] for f in FIELDS]))
        if "total" in traits:
            tail = [None] * len(order)
            tail[0], tail[order.index("amount")] = "합 계", sum(e["row"]["amount"] for e in rows)
            if order.index("amount") == 0:
                tail[1] = "합 계"
            grid.append(tail)
            expected.append(dict(file=file, row=len(grid), want="review", cells=None))

        if file.endswith(".csv"):
            enc = "cp949" if "cp949" in traits else "utf-8-sig"
            with open(out / file, "w", encoding=enc, newline="") as fp:
                csv.writer(fp).writerows([["" if c is None else c for c in g] or [""] * len(order) for g in grid])
            continue
        wb = Workbook()
        ws = wb.active
        ws.title = "주문"
        for y, g in enumerate(grid, 1):
            for x, c in enumerate(g, 1):
                if c is not None:
                    cell = ws.cell(y, x, c)
                    if isinstance(c, dt.date):
                        cell.number_format = "yyyy-mm-dd"
        for x in range(1, len(order) + 1):
            ws.cell(title + 1, x).font = Font(bold=True)
            ws.column_dimensions[ws.cell(title + 1, x).column_letter].width = 16
        if "merge" in traits:
            x = order.index("branch") + 1
            i = 0
            while i < len(where):
                j = i
                while j + 1 < len(where) and j - i < 9 and rows[j + 1]["row"]["branch"] == rows[i]["row"]["branch"]:
                    j += 1
                if j > i:
                    ws.merge_cells(start_row=where[i], end_row=where[j], start_column=x, end_column=x)
                i = j + 1
        wb.save(out / file)
    return dict(fields=[KO[f] for f in FIELDS], rows=expected)


bench = build(ROOT / "samples", STYLES, 1000, 18, n_dup=300, n_conflict=40, n_bad=110)
(ROOT / "samples" / "expected.json").write_text(json.dumps(bench, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
build(ROOT / "public" / "demo", [STYLES[0], STYLES[1], STYLES[2], STYLES[6]], 30, 7, n_dup=4, n_conflict=2, n_bad=5)
print("정답 행", len(bench["rows"]))

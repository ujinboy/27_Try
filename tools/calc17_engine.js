/* 2027 정시 환산 엔진. 브라우저/Node 공용. 성적 데이터는 포함하지 않는다. */
(function (root) {
  "use strict";

  var KMAX = 139;   // 국어·수학 최고 표준점수 (한국외대·한양대 식에서 사용)
  var LEVEL = { OK: "확정", RANGE: "범위", EST: "추정", NEED: "입력 필요", WAIT: "준비 중" };

  function trunc6(x) { return Math.floor(x * 1e6 + 1e-9) / 1e6; }
  function round3(x) { return Math.round(x * 1000 + 1e-9) / 1000; }
  function g(arr, grade) { return arr[Math.min(9, Math.max(1, grade)) - 1]; }

  // 완전한 표(0~100)에서 값을 조회
  function look(T, pct) { return T[String(pct)]; }
  // 일부 구간만 있는 표에서 [하한, 상한] 조회. 변표는 단조증가이므로 인접 구간 값 사이에 있다.
  function lookRange(P, pct) {
    var keys = Object.keys(P).map(Number).sort(function (a, b) { return a - b; });
    if (P[String(pct)] !== undefined) return [P[String(pct)], P[String(pct)], true];
    var lo = null, hi = null;
    keys.forEach(function (k) { if (k < pct) lo = k; });
    for (var i = keys.length - 1; i >= 0; i--) if (keys[i] > pct) hi = keys[i];
    if (lo === null || hi === null) return null;
    return [P[String(lo)], P[String(hi)], false];
  }

  function validate(inp) {
    var err = [];
    function num(v, lo, hi) { return typeof v === "number" && isFinite(v) && v >= lo && v <= hi; }
    if (!inp || !inp.kor || !inp.mat || !inp.inquiry || inp.inquiry.length < 2) return ["입력값이 없습니다."];
    if (!num(inp.kor.std, 50, 200)) err.push("국어 표준점수");
    if (!num(inp.mat.std, 50, 200)) err.push("수학 표준점수");
    if (!num(inp.eng && inp.eng.grade, 1, 9)) err.push("영어 등급");
    if (!num(inp.his && inp.his.grade, 1, 9)) err.push("한국사 등급");
    inp.inquiry.slice(0, 2).forEach(function (q, i) {
      if (!num(q.pct, 0, 100) || q.pct % 1 !== 0) err.push("탐구" + (i + 1) + " 백분위(0~100 정수)");
    });
    return err;
  }

  function hasStd(inp) {
    return inp.inquiry.slice(0, 2).every(function (q) { return typeof q.std === "number" && isFinite(q.std) && q.std > 0; });
  }
  function sci(q) { return q.type === "과학탐구"; }
  function advMath(inp) { return inp.mat.subject === "미적분" || inp.mat.subject === "기하"; }

  /* 경희대: Y = 국·수 표준×비율 + 탐구2 변표합×비율, 수능반영점수 = Y/2×6 + 영어 + 한국사 */
  function khu(inp, D) {
    var T = D.tables.khu, q = inp.inquiry;
    var ENG = [0, 0, -2, -4, -8, -12, -18, -24, -30], HIS = [0, 0, 0, 0, -2, -4, -8, -14, -20];
    var cfg = [["인문", 0.40, 0.25, 0.35, false], ["사회", 0.35, 0.35, 0.30, false], ["자연", 0.25, 0.40, 0.35, true]];
    return cfg.map(function (c) {
      var bonus = 0;
      if (c[4]) q.forEach(function (x) { if (sci(x)) bonus += 4; });
      var t = look(T, q[0].pct) + look(T, q[1].pct) + bonus;
      var Y = inp.kor.std * c[1] + inp.mat.std * c[2] + t * c[3];
      var s = Y / 2 * 6 + g(ENG, inp.eng.grade) + g(HIS, inp.his.grade);
      return { u: "경희대", unit: c[0] + "계열", lo: s, hi: s, max: 600, level: LEVEL.OK,
        note: c[4] ? "과탐 응시 시 과목당 +4점 가산(자유전공학부는 가산 없음)" : "" };
    });
  }

  /* 건국대: Σ(지표×비율)×1000/200 - 한국사. 소수 넷째 자리 반올림 */
  function konkuk(inp, D) {
    var T = D.tables.konkuk, q = inp.inquiry;
    var ENG = [200, 197, 194, 190, 185, 180, 170, 160, 150];
    var HIS = [0, 0, 0, 0, -1, -1.75, -3, -4.25, -5];
    var t = look(T, q[0].pct) + look(T, q[1].pct);
    function sc(w) {
      return round3((inp.kor.std * w[0] + inp.mat.std * w[1] + t * w[2] + g(ENG, inp.eng.grade) * w[3]) * 1000 / 200 + g(HIS, inp.his.grade));
    }
    var A = sc([0.40, 0.30, 0.20, 0.10]), B = sc([0.30, 0.40, 0.20, 0.10]);
    return [
      { u: "건국대", unit: "언어중심(A)", lo: A, hi: A, max: 1000, level: LEVEL.OK, note: "국40 수30 탐20 영10" },
      { u: "건국대", unit: "수리중심(B)", lo: B, hi: B, max: 1000, level: LEVEL.OK, note: "국30 수40 탐20 영10" },
      { u: "건국대", unit: "KU자유전공학부", lo: Math.max(A, B), hi: Math.max(A, B), max: 1000, level: LEVEL.OK, note: "A·B 중 높은 점수" }
    ];
  }

  /* 국민대: 탐구는 변표 없이 표준점수 합. [Σ(표준×반영점수)+영어배점×2×영어반영점수]×1000/(200×Σ반영점수) - 한국사 */
  function kookmin(inp, D) {
    var q = inp.inquiry;
    var rows = [["인문·자유전공(A)·미래융합(A)", 400, 300, 100, 200, false, ""],
                ["자연·자유전공(B)·미래융합(B)", 300, 400, 100, 200, true, "수학(미적분·기하)·과탐 과목당 표준점수 5% 가산"],
                ["미래융합전공(C)", 500, 0, 200, 300, false, "수학 미반영"]];
    var ENG = [100, 98, 95, 90, 85, 80, 75, 70, 0], HIS = [0, 0, 0, 0, -0.2, -0.4, -0.6, -0.8, -1.0];
    if (!hasStd(inp)) {
      return rows.map(function (r) { return { u: "국민대", unit: r[0], lo: null, hi: null, max: 1000, level: LEVEL.NEED, note: "탐구 표준점수 입력 필요(변표 미사용)" }; });
    }
    return rows.map(function (r) {
      var mat = inp.mat.std * (r[5] && advMath(inp) ? 1.05 : 1);
      var tsum = 0;
      q.slice(0, 2).forEach(function (x) { tsum += x.std * (r[5] && sci(x) ? 1.05 : 1); });
      var sumW = r[1] + r[2] + r[3] + r[4];
      var s = (inp.kor.std * r[1] + mat * r[2] + tsum * r[4] + g(ENG, inp.eng.grade) * 2 * r[3]) * 1000 / (200 * sumW) + g(HIS, inp.his.grade);
      return { u: "국민대", unit: r[0], lo: s, hi: s, max: 1000, level: LEVEL.OK, note: r[6] };
    });
  }

  /* 한국외대: 변표 일부 구간만 확보 -> 인접 구간 값으로 범위 산출 */
  function hufs(inp, D) {
    var P = D.tables.hufs_partial, q = inp.inquiry, TMAX = 69.24;
    var HIS = [0, 0, 0, 0.2, 0.4, 0.6, 0.8, 1, 2];
    var ENG = { 20: [200, 198, 194, 188, 180, 170, 150, 120, 0], 15: [150, 148.5, 145.5, 141, 135, 127.5, 112.5, 90, 0] };
    var cfg = [["인문A", 0.30, 0.30, 20, 0.20], ["인문B", 0.30, 0.35, 15, 0.20], ["자연", 0.20, 0.35, 15, 0.30]];
    var r0 = lookRange(P, q[0].pct), r1 = lookRange(P, q[1].pct);
    if (!r0 || !r1) return cfg.map(function (c) { return { u: "한국외대", unit: c[0], lo: null, hi: null, max: 1000, level: LEVEL.NEED, note: "변표 구간 밖" }; });
    var exact = r0[2] && r1[2];
    return cfg.map(function (c) {
      function at(tsum) {
        return trunc6(inp.kor.std / KMAX * c[1] * 1000) + trunc6(inp.mat.std / KMAX * c[2] * 1000) +
          trunc6(tsum / (TMAX * 2) * c[4] * 1000) + g(ENG[c[3]], inp.eng.grade) - g(HIS, inp.his.grade);
      }
      var lo = at(r0[0] + r1[0]), hi = at(r0[1] + r1[1]);
      return { u: "한국외대", unit: c[0], lo: lo, hi: hi, max: 1000, level: exact ? LEVEL.OK : LEVEL.RANGE,
        note: exact ? "" : "한국외대 변표 중 해당 백분위 값 미확보: 인접 구간 값으로 범위 표시" };
    });
  }

  /* 한양대(서울): 산출식 미공지. 요강 비율·영어·한국사표 + 통합표 최고점 기준 추정(수능 900점 스케일) */
  function hanyang(inp, D) {
    var T = D.tables.unified, q = inp.inquiry, TMAX = 69.24;
    var ENGN = [100, 98, 94, 88, 80, 70, 58, 44, 28], ENGH = [100, 96, 90, 82, 72, 60, 46, 30, 12];
    var cfg = [["자연계열", 0.25, 0.40, 0.25, ENGN, 4], ["인문계열", 0.35, 0.30, 0.25, ENGH, 3], ["상경·의류·실내건축·인터칼리지", 0.35, 0.35, 0.20, ENGH, 3]];
    var t = look(T, q[0].pct) + look(T, q[1].pct);
    return cfg.map(function (c) {
      var s = inp.kor.std / KMAX * c[1] * 900 + inp.mat.std / KMAX * c[2] * 900 + t / (TMAX * 2) * c[3] * 900 +
        g(c[4], inp.eng.grade) * 0.9 - Math.max(0, inp.his.grade - c[5]) * 0.09;
      return { u: "한양대", unit: c[0], lo: s, hi: s, max: 900, level: LEVEL.EST,
        note: "한양대 서울 산출식·변표·탐구 가산은 수능 발표 후 공지. 통합표 최고점 기준 추정. 학생부종합평가 100점 별도" };
    });
  }

  var PENDING = [
    ["고려대", "계산식 미입력, 탐구 변표 미발표"],
    ["연세대", "계산식 미입력 (변표는 발표됨, 학생부 50점 별도)"],
    ["성균관대", "계산식 미입력, 탐구 변표 미발표"],
    ["서강대", "계산식 미입력, 탐구 변표 미발표"],
    ["중앙대", "계산식 미입력, 탐구 변표 미발표"],
    ["서울시립대", "계산식 미입력, 탐구 변표 미발표"],
    ["동국대", "계산식 미입력 (통합표 적용 대학)"],
    ["홍익대", "계산식 미입력 (탐구 표준점수 직접 반영)"],
    ["서울과기대", "계산식 미입력 (국·수 전국 최고점 필요)"],
    ["숭실대", "계산식 미입력 (통합표 적용 대학)"],
    ["세종대", "계산식 미입력 (통합표 적용 대학)"],
    ["광운대", "계산식 미입력 (통합표 적용 대학)"]
  ];

  function compute(inp, D) {
    var err = validate(inp);
    if (err.length) return { errors: err, rows: [] };
    var rows = [];
    var calc = { "경희대": khu, "건국대": konkuk, "국민대": kookmin, "한국외대": hufs, "한양대": hanyang };
    D.univs.forEach(function (u) {
      if (calc[u]) rows = rows.concat(calc[u](inp, D));
      else {
        var p = PENDING.filter(function (x) { return x[0] === u; })[0];
        rows.push({ u: u, unit: "-", lo: null, hi: null, max: null, level: LEVEL.WAIT, note: p ? p[1] : "" });
      }
    });
    return { errors: [], rows: rows };
  }

  /* 성적 파일(JSON) <-> 입력 객체. 파일에는 이름·학교·수험번호 등 식별정보를 넣지 않는다. */
  var FILE_NAME = "27_try_성적파일.json";
  function numOrNull(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function fromFile(obj) {
    var s = obj && obj.suneung;
    if (!s || typeof s !== "object") throw new Error("성적 파일 형식이 아닙니다 (suneung 항목 없음).");
    function sub(x, keep) {
      x = x || {};
      return { subject: typeof x.subject === "string" ? x.subject.slice(0, 20) : "", std: numOrNull(x.std), pct: numOrNull(x.pct), grade: numOrNull(x.grade), type: x.type === "과학탐구" ? "과학탐구" : "사회탐구" };
    }
    var q = Array.isArray(s.inquiry) ? s.inquiry.slice(0, 2).map(sub) : [];
    while (q.length < 2) q.push(sub({}));
    return { kor: sub(s.kor), mat: sub(s.mat), eng: { grade: numOrNull(s.eng && s.eng.grade) }, his: { grade: numOrNull(s.his && s.his.grade) }, inquiry: q,
      record: recordFrom(obj.record) };
  }
  // 학생부(record)는 현재 계산에 쓰지 않지만, 불러온 파일을 다시 저장할 때 잃지 않도록 알려진 항목만 보존한다.
  function recordFrom(r) {
    if (!r || typeof r !== "object") return null;
    var a = r.attendance || {};
    var out = {
      graduated: typeof r.graduated === "string" ? r.graduated.slice(0, 7) : null,
      attendance: {
        unrecognized_absence: numOrNull(a.unrecognized_absence), unrecognized_late: numOrNull(a.unrecognized_late),
        unrecognized_early_leave: numOrNull(a.unrecognized_early_leave), unrecognized_result: numOrNull(a.unrecognized_result)
      },
      school_violence: typeof r.school_violence === "boolean" ? r.school_violence : null,
      rank_kor_mat_eng_avg: numOrNull(r.rank_kor_mat_eng_avg),
      career_courses: typeof r.career_courses === "string" ? r.career_courses.slice(0, 40) : null
    };
    return out;
  }
  function toFile(inp) {
    function sub(x, withType) {
      var o = { subject: x.subject || "" };
      if (withType) o.type = x.type;
      o.std = numOrNull(x.std); o.pct = numOrNull(x.pct); o.grade = numOrNull(x.grade);
      return o;
    }
    var out = {
      purpose: "2027 정시 환산 계산기 입력값 (개인식별정보 없음)",
      suneung: {
        kor: sub(inp.kor), mat: sub(inp.mat),
        eng: { grade: numOrNull(inp.eng.grade) }, his: { grade: numOrNull(inp.his.grade) },
        inquiry: inp.inquiry.slice(0, 2).map(function (x) { return sub(x, true); })
      }
    };
    if (inp.record) out.record = recordFrom(inp.record);
    return out;
  }

  var api = { compute: compute, validate: validate, fromFile: fromFile, toFile: toFile, FILE_NAME: FILE_NAME, LEVEL: LEVEL };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Calc17 = api;
})(typeof window !== "undefined" ? window : this);

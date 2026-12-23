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
    var P = D.tables.hufs, q = inp.inquiry, TMAX = 69.24;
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
      return { u: "한양대", unit: c[0], lo: s, hi: s, max: 900, level: LEVEL.WAIT,
        note: "비율·영어·한국사는 2027 요강(p.9) 확인. 탐구 변환표준점수·과목별 가산점은 수능 발표 후 공지(미발표). 통합 변표로 추정, 학생부종합평가 100점 별도" };
    });
  }

  /* 고려대: (국 + 수×w + 탐합×t) ÷ 반영합계 × 1000 − 영어감점 − 한국사감점 (요강 p.17~18, 수능 100% 전형)
     탐구 변환점수 미공지 -> 2027 통합 변표로 가정(추정). 자연·의학 과탐 과목당 변환점수 3% 가산 */
  function korea(inp, D) {
    var T = D.tables.korea, q = inp.inquiry;
    var ENG = [0, 3, 6, 9, 12, 15, 18, 21, 24], HIS = [0, 0, 0, 0, 0.2, 0.4, 0.6, 0.8, 2.0];
    var cfg = [["인문·가정교육·간호·체능", 1.0, 0.8, 560, false], ["자연·의학(가정교육·간호 제외)", 1.2, 1.0, 640, true]];
    return cfg.map(function (c) {
      var t = 0;
      q.slice(0, 2).forEach(function (x) { t += look(T, x.pct) * (c[4] && sci(x) ? 1.03 : 1); });
      var s = (inp.kor.std + inp.mat.std * c[1] + t * c[2]) / c[3] * 1000 - g(ENG, inp.eng.grade) - g(HIS, inp.his.grade);
      return { u: "고려대", unit: c[0], lo: s, hi: s, max: 1000, level: LEVEL.OK,
        note: "고려대 2027 공식 변환표준점수 적용(산출표 변환점수 시트)" + (c[4] ? ". 과탐 과목당 3% 가산" : "") };
    });
  }

  /* 동국대 (요강 p.39~40): 영역 환산 = (값 ÷ 200) × 반영총점 × 비율, 한국사 = 감점 × 수능반영비율.
     가·나군 총점 1,000(다군 일반전형은 900 + 학생부 100). 공통 변표(백분위 100 = 69.24) 적용 대학. 각 영역 소수 넷째 자리 반올림 */
  function dongguk(inp, D) {
    var T = D.tables.unified, q = inp.inquiry;
    var ENG = [200, 199, 197, 190, 180, 140, 90, 20, 0], HIS = [0, 0, 0, 0, -2, -4, -6, -8, -10];
    // [단위, 국, 수, 영, 탐, 수학 3%(미적·기하), 과탐 3%, 사탐 3%]
    var cfg = [
      ["인문·체육교육·영화영상", 0.35, 0.25, 0.15, 0.25, 0, 0, 0],
      ["자연 유형① 수학·통계·산업시스템", 0.25, 0.35, 0.15, 0.25, 1, 0, 0],
      ["자연 유형② 화학·융합환경·생명과학·가정교육", 0.25, 0.35, 0.15, 0.25, 0, 1, 0],
      ["자연 유형③ 물리·전자전기·정보통신 등", 0.25, 0.35, 0.15, 0.25, 1, 1, 0],
      ["컴퓨터·AI학부(인문)", 0.25, 0.35, 0.15, 0.25, 0, 0, 1]
    ];
    return cfg.map(function (c) {
      var mat = inp.mat.std * (c[5] && advMath(inp) ? 1.03 : 1);
      var t = 0;
      q.slice(0, 2).forEach(function (x) { t += look(T, x.pct) * (((c[6] && sci(x)) || (c[7] && !sci(x))) ? 1.03 : 1); });
      var s = round3(inp.kor.std / 200 * 1000 * c[1]) + round3(mat / 200 * 1000 * c[2]) +
        round3(g(ENG, inp.eng.grade) / 200 * 1000 * c[3]) + round3(t / 200 * 1000 * c[4]) + g(HIS, inp.his.grade);
      s = round3(s);
      return { u: "동국대", unit: c[0], lo: s, hi: s, max: 1000, level: LEVEL.OK,
        note: "가·나군 1,000점 기준(다군 일반전형은 900점+학생부 100점). 공통 변표 적용. 수학 미적·기하 3%, 과탐 3%(유형별), 사탐 3%(컴AI인문)는 해당 시만 가산" };
    });
  }

  /* 광운대 (요강 p.3~4): (국×비 + 수×비 + 영×비 + 탐합×비) [200점 기준] × 5 + 한국사 가산(1,000점 기준에 합산). 공통 변표 */
  function kwangwoon(inp, D) {
    var T = D.tables.unified, q = inp.inquiry;
    var ENG = [200, 198, 195, 190, 182, 170, 158, 146, 0], HIS = [10, 10, 10, 10, 9.8, 9.6, 9.4, 9.2, 9.0];
    var cfg = [["인문(미디어커뮤니케이션·동북아문화산업 등)", 0.30, 0.25, 0.20, 0.25, false],
               ["경영학부·국제통상학부", 0.30, 0.30, 0.20, 0.20, false],
               ["자연·자율전공(자연)", 0.20, 0.35, 0.20, 0.25, true]];
    return cfg.map(function (c) {
      var mat = inp.mat.std * (c[5] && advMath(inp) ? 1.03 : 1);
      var t = 0;
      q.slice(0, 2).forEach(function (x) { t += look(T, x.pct) * (c[5] && sci(x) ? 1.03 : 1); });
      var base = round3(inp.kor.std * c[1] + mat * c[2] + g(ENG, inp.eng.grade) * c[3] + t * c[4]);
      var s = round3(round3(base * 5) + g(HIS, inp.his.grade));
      return { u: "광운대", unit: c[0], lo: s, hi: s, max: 1000, level: LEVEL.OK,
        note: c[5] ? "수학 미적·기하 3%, 과탐 3% 가산(해당 시). 정보융합학부는 가산 없음" : "공통 변표 적용" };
    });
  }

  /* 중앙대 (요강 p.52·56): [국×비×5 + 수×비×5 + 탐합(가산 후)×비×5 + 영어가산 + 한국사가산] × 0.9 + 출결 (출결 100점)
     탐구 변표 미공지 -> 통합 변표로 가정(추정) */
  function chungang(inp, D) {
    var T = D.tables.chungang_ga, T2 = D.tables.chungang_na_da || T, q = inp.inquiry;
    var ENG = [100, 98, 95, 92, 86, 75, 64, 58, 50], HIS = [10, 10, 10, 10, 9.6, 9.2, 8.8, 8.4, 8.0];
    var cfg = [["인문대학·사범대학(사탐 5% 가산)", 0.35, 0.30, 0.35, "soc"],
               ["사회과학대학·경영경제대학·간호(인문)", 0.30, 0.40, 0.30, null],
               ["자연계열 전체(과탐 5% 가산)", 0.30, 0.35, 0.35, "sci"]];
    var at = inp.record && inp.record.attendance;
    var att = (at && typeof at.unrecognized_absence === "number") ? (at.unrecognized_absence <= 4 ? 100 : at.unrecognized_absence <= 9 ? 99.5 : 99.0) : null;
    function calcWith(tbl) {
      return cfg.map(function (c) {
        var t = 0;
        q.slice(0, 2).forEach(function (x) { t += look(tbl, x.pct) * (((c[4] === "soc" && !sci(x)) || (c[4] === "sci" && sci(x))) ? 1.05 : 1); });
        var s = round3((round3(inp.kor.std * c[1] * 5) + round3(inp.mat.std * c[2] * 5) + round3(t * c[3] * 5) +
          g(ENG, inp.eng.grade) + g(HIS, inp.his.grade)) * 0.9);
        return att === null ? s : round3(s + att);
      });
    }
    var gaScores = calcWith(T), nadaScores = calcWith(T2);
    return cfg.map(function (c, i) {
      var total = gaScores[i], nadaTotal = nadaScores[i];
      var diff = round3(nadaTotal - total);
      return { u: "중앙대", unit: c[0] + " [가·나군]", lo: total, hi: total, max: att === null ? 900 : 1000, level: LEVEL.EST,
        note: "2027 공식 변표(chungang_ga) 적용; 나군 계약정원·다군(chungang_na_da) 환산 " + nadaTotal.toFixed(3) + (diff >= 0 ? " (+" : " (") + diff.toFixed(3) + "). " +
          "계산식은 아직 요강 A·B형(국 1.1/1.3, 수 1.3/1.1, 탐 0.6) 미반영, 추정값. " +
          (att === null ? "출결 미입력: 수능 900점 기준(출결 100점 별도)" : "출결 " + att + "점 포함") };
    });
  }

  /* 서강대 (요강 p.34): A = 국×1.1 + 수×1.3, B = 국×1.3 + 수×1.1, 둘 다 + 탐합×0.6 + 영어 + 한국사. 높은 쪽 반영, 소수 둘째 자리.
     탐구 변표 미공지 -> 통합 변표로 가정(추정). 진학사 화면(서강 변표 추정 133.57)은 491.44 */
  function sogang(inp, D) {
    var T = D.tables.unified, q = inp.inquiry;
    var ENG = [100, 99.5, 98.5, 97, 95, 92.5, 89.5, 86, 82], HIS = [10, 10, 10, 10, 9.5, 9.0, 8.5, 8.0, 7.5];
    var t = look(T, q[0].pct) + look(T, q[1].pct);
    function f(a, b) { return Math.round((inp.kor.std * a + inp.mat.std * b + t * 0.6 + g(ENG, inp.eng.grade) + g(HIS, inp.his.grade)) * 100 + 1e-9) / 100; }
    var A = f(1.1, 1.3), B = f(1.3, 1.1), best = Math.max(A, B);
    return [{ u: "서강대", unit: "전 계열 (A형 " + A.toFixed(2) + " / B형 " + B.toFixed(2) + " 중 높은 점수)", lo: best, hi: best, max: null, level: LEVEL.EST,
      note: "서강대 탐구 변표 미공지: 통합 변표로 가정한 추정값. 요강에 만점 표기 없음" }];
  }

  /* 연세대 수능 950 (요강 p.18~19). 유형Ⅰ 인문: (국×1.5 + 수 + 영 + 탐합) ×950/800 / Ⅱ 자연: (국 + 수×1.5 + 영 + 탐합×1.5) ×950/900 / Ⅲ 통합: (국 + 수 + 영 + 탐합×0.5) ×950/600.
     탐 척도·사탐 3% 가산 원문 미확인. 82·96 탐 변표는 공통표 값(60.85, 66.25) 가정. 학생부 50점은 교과 행으로 별도 계산 */
  function yonsei_su(inp, D) {
    var T = D.tables.yonsei, q = inp.inquiry;
    var ENG = [100, 95, 87.5, 75, 60, 40, 25, 12.5, 5], HIS = [0, 0, 0, 0, -0.2, -0.4, -0.6, -0.8, -1.0];
    function tam(bonusSci, useBonus) {
      var t = 0;
      q.slice(0, 2).forEach(function (x) { t += look(T, x.pct) * (useBonus && (sci(x) === bonusSci) ? 1.03 : 1); });
      return t;
    }
    var kor = inp.kor.std, mat = inp.mat.std, eng = g(ENG, inp.eng.grade), his = g(HIS, inp.his.grade);
    return [
      { unit: "유형Ⅰ 인문 (사탐 3% 가산 적용)", s: (kor * 1.5 + mat + eng + tam(false, true)) * 950 / 800 + his, note: "국어 표준×1.5, 탐구 사탐 과목당 3%" },
      { unit: "유형Ⅱ 자연 (의예 제외, 과탐 3% 가산)", s: (kor + mat * 1.5 + eng + tam(true, true) * 1.5) * 950 / 900 + his, note: "수학 표준×1.5. 학생은 사탐이라 가산 없음" },
      { unit: "유형Ⅲ 통합 (상경·생활과학·간호)", s: (kor + mat + eng + tam(false, false) * 0.5) * 950 / 600 + his, note: "가산 없음" }
    ].map(function (r) {
      var s = round3(r.s);
      return { u: "연세대", unit: r.unit, lo: s, hi: s, max: 950, level: LEVEL.EST,
        note: "연세대 2027 공식 통합변환점수표 적용(수능 950점 기준, 학생부 50점 별도). " + r.note };
    });
  }

  /* 서울시립대 (요강 p.6~7): 국·수 = 표준 ÷ 139 × 배점, 영어 = 등급점수(표 그대로), 탐구 = (탐1+탐2) ÷ (변환최고 69.24×2) × 배점,
     사회(인문)·과학(자연) 2과목 모두 응시 시 탐구 점수 3% 가산. 한국사 감점. 통합 변표 가정(추정) */
  function seoulcity(inp, D) {
    var T = D.tables.unified, q = inp.inquiry, TMAX = 69.24;
    var HIS = [0, 0, 0, 0, -2, -4, -6, -8, -10];
    var cfg = [
      ["인문계열Ⅰ (경제·경영·세무 등)", 350, 350, [150, 146, 135, 120, 95, 75, 45, 15, 0], 150, "soc"],
      ["인문계열Ⅱ (행정·국문·영문 등)", 350, 250, [200, 194, 184, 160, 130, 100, 60, 20, 0], 200, "soc"],
      ["자연계열", 300, 400, [100, 97, 90, 80, 65, 50, 30, 10, 0], 200, "sci"]
    ];
    var same = q.slice(0, 2).every(function (x) { return x.type === q[0].type; });
    return cfg.map(function (c) {
      var bonus = (same && ((c[5] === "soc" && !sci(q[0])) || (c[5] === "sci" && sci(q[0])))) ? 1.03 : 1;
      var t = (look(T, q[0].pct) + look(T, q[1].pct)) * bonus;
      var s = round3(inp.kor.std / KMAX * c[1] + inp.mat.std / KMAX * c[2] + g(c[3], inp.eng.grade) + t / (TMAX * 2) * c[4] + g(HIS, inp.his.grade));
      return { u: "서울시립대", unit: c[0], lo: s, hi: s, max: 1000, level: LEVEL.EST,
        note: "탐구 변표 미공지: 통합 변표 가정(추정). " + (bonus > 1 ? "탐구 2과목 같은 계열 응시로 3% 가산 적용" : "탐구 가산 없음(2과목 동일 계열 아님)") };
    });
  }

  /* 숭실대 (요강 p.13~14, p.42~44): 국·수 = 표준 ÷ 139 × 배점, 탐구 = 변환표준점수 ÷ 69.24 × 배점(과목당), 영어 = 등급점수, 한국사 감점.
     가산: 사탐 백분위 3%/과목(인문·경상·자유인문), 과탐 3%/과목 및 수학 미적·기하 표준 7%(자연1)·5%(자연2). 공통표 대학(12/11 발표) */
  function sungsil(inp, D) {
    var T = D.tables.sungsil, q = inp.inquiry, TMAX = 69.24;
    var HIS = [0, 0, 0, 0, -2, -2.5, -3, -3.5, -4];   // 요강 p.14: 1~4 감점 없음, 5 -2, 6 -2.5, 7 -3, 8 -3.5, 9 -4
    var ENG200 = [200, 200, 197, 193, 160, 144, 120, 72, 0], ENG150 = [150, 150, 148, 145, 120, 108, 90, 54, 0];
    // [단위, 국배점, 수배점, 영어표, 탐1배점, 탐2배점, 가산유형, 수학가산%]
    var cfg = [
      ["인문계열", 350, 200, ENG200, 125, 125, "soc", 0],
      ["경상계열", 250, 350, ENG150, 125, 125, "soc", 0],
      ["자유전공학부(인문)", 300, 300, ENG150, 125, 125, "soc", 0],
      ["자연계열1", 200, 350, ENG150, 150, 150, "sci", 7],
      ["자연계열2·자유전공학부(자연)", 200, 350, ENG150, 150, 150, "sci", 5]
    ];
    function advMath2() { return advMath(inp); }
    return cfg.map(function (c, i) {
      var mat = inp.mat.std * (c[7] && advMath2() ? 1 + c[7] / 100 : 1);
      var t1 = look(T, q[0].pct) * (((c[6] === "soc" && !sci(q[0])) || (c[6] === "sci" && sci(q[0]))) ? 1.03 : 1);
      var t2 = look(T, q[1].pct) * (((c[6] === "soc" && !sci(q[1])) || (c[6] === "sci" && sci(q[1]))) ? 1.03 : 1);
      var s = round3(inp.kor.std / KMAX * c[1] + mat / KMAX * c[2] + g(c[3], inp.eng.grade) + t1 / TMAX * c[4] + t2 / TMAX * c[5] + g(HIS, inp.his.grade));
      return { u: "숭실대", unit: c[0], lo: s, hi: s, max: 1000, level: LEVEL.EST,
        note: "탐구 변환 척도(공통표 69.24) 및 가산 방식은 추정. 가산 포함 총점은 1,000 초과 가능(요강 명시)" };
    });
  }

  /* 성균관대 (요강 p.25~26, 수능 100%, 전형총점 1,000). 영어·탐구 자체 변환표가 요강에 없어 추정으로 계산한다.
     가정 1) 가·다군: 국·수 표준점수 ÷200, 탐구는 2027 통합 변표(가군 2과목 합 ÷200, 다군 상위 1과목 ÷100), 영어는 건국대 등급점수(1등급 200) ÷200
     가정 2) 나군: 국·수·탐 백분위(탐구 2과목 평균) ÷100, 영어 변환백분위 = 건국대 등급점수 ÷2
     "우수한 영역 순" 비율은 정규화한 값이 큰 영역에 높은 비율을 준다. 가산(과탐 5%·미적분 3%)은 "최대"이므로 해당 학과 지원 시 상한을 hi로 표시.
     한국사 감점 1~4 0 / 5 -1 / 6 -2 / 7 -5 / 8 -10 / 9 -20. 2026 가군 자연과학계열 컷(656/1000대)과 규모가 부합하는 척도. */
  function skku(inp, D) {
    var T = D.tables.unified, q = inp.inquiry;
    var ENGR = [200, 197, 194, 190, 185, 180, 170, 160, 150], HIS = [0, 0, 0, 0, -1, -2, -5, -10, -20];
    var e200 = g(ENGR, inp.eng.grade), his = g(HIS, inp.his.grade);
    // r: g 군, rank [높은, 낮은] 비율(%), pair 우수순 쌍("km": 국·수, "mt": 수·탐), kor/mat/tam/eng 고정 비율(%), sci 과탐 5% 학과 포함, cal 미적분 3% 학과 포함
    var ROWS = [
      { g: "가", u: "가-① 자유전공·사회과학계열", pair: "km", rank: [45, 35], tam: 10, eng: 10, sci: true, cal: true, who: "자유전공 과탐 5%, 사회과학 미적분 3%" },
      { g: "가", u: "가-② 의상·자연과학·반도체시스템·약학·글로벌AI융합", kor: 15, pair: "mt", rank: [40, 30], eng: 15, sci: true, cal: true, who: "자연과학·반도체시스템·약학·AI융합 과탐 5%, 의상학과 미적분 3%" },
      { g: "가", u: "가-③ 의예과", kor: 30, mat: 30, tam: 20, eng: 20, sci: true, cal: false, who: "과탐 5%" },
      { g: "나", u: "나-① 경영·영상·공학계열·컴퓨터공학과", pair: "km", rank: [45, 30], tam: 15, eng: 10, sci: true, cal: true, who: "공학·컴퓨터 과탐 5%, 경영학과 미적분 3%" },
      { g: "나", u: "나-② 인문과학·글로벌리더·전자전기·바이오신약·지능형SW", pair: "km", rank: [35, 30], tam: 15, eng: 20, sci: true, cal: false, who: "전자전기·바이오신약·지능형SW 과탐 5%" },
      { g: "다", u: "다-① 글로벌경제·건설환경·반도체융합·인공지능", pair: "km", rank: [45, 35], tam: 10, eng: 10, sci: true, cal: true, who: "건설환경·반도체융합·인공지능 과탐 5%, 글로벌경제 미적분 3%" },
      { g: "다", u: "다-② 글로벌경영·배터리·글로벌바이오메디컬·에너지·양자정보", pair: "km", rank: [35, 30], tam: 25, eng: 10, sci: true, cal: true, who: "배터리·글로벌바이오메디컬·에너지·양자정보 과탐 5%, 글로벌경영 미적분 3%" }
    ];
    function score(r, useSci, useCal) {
      var kv, mv, tv, ev;
      var cal = useCal && advMath(inp) ? 1.03 : 1;
      if (r.g === "나") {
        kv = inp.kor.pct / 100; mv = inp.mat.pct / 100 * cal;
        var tp = q.slice(0, 2).map(function (x) { return x.pct * (useSci && sci(x) ? 1.05 : 1); });
        tv = (tp[0] + tp[1]) / 2 / 100; ev = e200 / 2 / 100;
      } else {
        kv = inp.kor.std / 200; mv = inp.mat.std / 200 * cal;
        var tt = q.slice(0, 2).map(function (x) { return look(T, x.pct) * (useSci && sci(x) ? 1.05 : 1); });
        tv = r.g === "가" ? (tt[0] + tt[1]) / 200 : Math.max(tt[0], tt[1]) / 100; ev = e200 / 200;
      }
      var s;
      if (r.pair === undefined) s = r.kor * kv + r.mat * mv + r.tam * tv + r.eng * ev;
      else if (r.pair === "km") {
        var kh = kv >= mv;
        s = (kh ? r.rank[0] : r.rank[1]) * kv + (kh ? r.rank[1] : r.rank[0]) * mv + r.tam * tv + r.eng * ev;
      } else {
        var mh = mv >= tv;
        s = r.kor * kv + (mh ? r.rank[0] : r.rank[1]) * mv + (mh ? r.rank[1] : r.rank[0]) * tv + r.eng * ev;
      }
      return round3(s * 10 + his);
    }
    return ROWS.map(function (r) {
      var base = score(r, false, false);
      var canSci = r.sci && q.slice(0, 2).some(sci), canCal = r.cal && advMath(inp);
      var top = (canSci || canCal) ? score(r, canSci, canCal) : base;
      var how = r.g === "나" ? "나군: 백분위 반영" : r.g === "가" ? "가군: 표준점수·탐구 2과목 변표" : "다군: 표준점수·탐구 상위 1과목 변표";
      return { u: "성균관대", unit: r.u + " [" + r.g + "군]", lo: base, hi: top, max: 1000, level: LEVEL.EST,
        note: how + ". 영어·탐구 자체 변환표 미공지: 영어는 건국대 등급 비율, 탐구는 통합 변표, 국·수 ÷200 척도 가정(추정). " +
          (canSci || canCal ? "가산(최대) 해당 학과 지원 시 상한까지: " + r.who + ". " : "") + "한국사 감점 포함" };
    });
  }

  /* 세종대 (요강 p.46): 국·수 = 표준 ÷ 200 × 배점, 영어 = 등급점수 ÷ 200 × 배점, 탐구 = 2과목 변표 합 ÷ 200 × 배점, 총점 1,000 + 한국사 가산(10).
     공통 변표(12/11 발표). 자연 가산: 수학(미적·기하) 반영점수 5%/3%, 과탐 1과목당 탐구 반영점수 5%/3%(과목별 변표에 곱하는 방식으로 근사) */
  function sejong(inp, D) {
    var T = D.tables.unified, q = inp.inquiry;
    var ENGH = [200, 195, 190, 185, 170, 150, 120, 100, 0], ENGN = [200, 198, 196, 194, 170, 150, 120, 100, 0];
    var HIS = [10, 10, 10, 9.8, 9.6, 9.4, 9.2, 9.0, 8.8];
    // [단위, 국, 수, 영, 탐 비율, 영어표, 가산%, 한국사 적용]
    var cfg = [
      ["인문계열 (전 모집단위)", 0.30, 0.30, 0.20, 0.20, ENGH, 0, true],
      ["자연 (자연생명·자연과학·생명과학대)", 0.20, 0.35, 0.20, 0.25, ENGN, 5, true],
      ["자연 (IT·첨단융합·AI융합·공과대)", 0.20, 0.35, 0.20, 0.25, ENGN, 3, true],
      ["자유전공학부", 0.35, 0.35, 0.20, 0.10, ENGN, 0, true],
      ["창의소프트학부 (예체능)", 0.35, 0.35, 0.20, 0.10, ENGH, 0, false]
    ];
    return cfg.map(function (c) {
      var b = c[6] / 100;
      var mat = inp.mat.std / 200 * 1000 * c[2] * (b && advMath(inp) ? 1 + b : 1);
      var t = 0;
      q.slice(0, 2).forEach(function (x) { t += look(T, x.pct) * (b && sci(x) ? 1 + b : 1); });
      var s = inp.kor.std / 200 * 1000 * c[1] + mat + g(c[5], inp.eng.grade) / 200 * 1000 * c[3] + t / 200 * 1000 * c[4] + (c[7] ? g(HIS, inp.his.grade) : 0);
      s = round3(s);
      return { u: "세종대", unit: c[0], lo: s, hi: s, max: c[7] ? 1010 : 1000, level: LEVEL.OK,
        note: "공통 변표 적용. " + (b ? "수학(미적·기하) " + c[6] + "%, 과탐 과목당 " + c[6] + "% 가산(해당 시). " : "") + (c[7] ? "한국사 가산(최대 10) 포함" : "한국사 가산 없음") };
    });
  }

  /* 홍익대 서울 (요강 p.82~83): 수능 반영점수 = Σ(비율 × 표준점수) + 한국사 가산. 탐구 = 2과목 표준점수 합(변표 아님), 영어는 등급 환산점수(100점).
     자연: 수학(미적·기하) 표준 3%, 과탐 과목 표준 3% 가산. 미술계열: 국·수·탐 중 상위 2개 각 0.4 + 영어 0.2. 소수 넷째 자리 반올림 */
  function hongik(inp, D) {
    var q = inp.inquiry;
    var ENG = [100, 95, 88, 79, 68, 55, 40, 23, 4], HIS = [10, 10, 10, 9.9, 9.8, 9.7, 9.6, 9.5, 9.4];
    var units = ["인문계열·캠퍼스자율전공(인문·예능) [다군]", "자연계열·캠퍼스자율전공(자연·예능) [다군]", "미술계열·예술학과 [나군] (수능 부분)"];
    if (!hasStd(inp)) return units.map(function (u) { return { u: "홍익대", unit: u, lo: null, hi: null, max: null, level: LEVEL.NEED, note: "탐구 표준점수 입력 필요(변표 미사용)" }; });
    function r4(x) { return Math.round(x * 1000 + 1e-9) / 1000; }
    var eng = g(ENG, inp.eng.grade), his = g(HIS, inp.his.grade);
    var tRaw = q[0].std + q[1].std;
    var tSci = 0; q.slice(0, 2).forEach(function (x) { tSci += x.std * (sci(x) ? 1.03 : 1); });
    var matN = inp.mat.std * (advMath(inp) ? 1.03 : 1);
    var hum = r4(inp.kor.std * 0.30 + inp.mat.std * 0.30 + tRaw * 0.25 + eng * 0.15 + his);
    var nat = r4(inp.kor.std * 0.20 + matN * 0.35 + tSci * 0.30 + eng * 0.15 + his);
    var top = [inp.kor.std, inp.mat.std, tRaw].sort(function (a, b) { return b - a; });
    var art = r4(top[0] * 0.4 + top[1] * 0.4 + eng * 0.2 + his);
    return [
      { u: "홍익대", unit: units[0], lo: hum, hi: hum, max: null, level: LEVEL.OK, note: "국30 수30 탐25(표준점수 합) 영15 + 한국사 가산. 요강에 만점 표기 없음" },
      { u: "홍익대", unit: units[1], lo: nat, hi: nat, max: null, level: LEVEL.OK, note: "국20 수35 탐30 영15. 수학(미적·기하) 3%, 과탐 과목당 3% 가산(해당 시)" },
      { u: "홍익대", unit: units[2], lo: art, hi: art, max: null, level: LEVEL.OK, note: "국·수·탐 중 상위 2개 각 40 + 영어 20. 실기·서류가 있는 단위는 이 점수 외 별도" }
    ];
  }

  /* 서울과기대 (요강 p.4, p.37): [Σ(표준 ÷ 전국 최고점 × 비율) × 1000] + 한국사 감산. 영어는 가상 표준점수 ÷ 135.
     탐구 = ((탐1/최고1 + 탐2/최고2) ÷ 2) × 비율, 자연 과탐 과목 표준 7% 가산. 각 과정 소수 5자리, 한국사 제외 총점 소수 2자리 반올림.
     과목별 전국 최고점: 2027 수능 채점결과(tools/byeonpyo/stdmax2027.json) */
  function seoultech(inp, D) {
    var q = inp.inquiry, M = D.tables.stdmax || {};
    var ENG = [135, 132, 128, 120, 100, 80, 60, 30, 0], HIS = [0, 0, 0, -1, -2, -3, -4, -5, -10];
    function r5(x) { return Math.round(x * 1e5 + 1e-9) / 1e5; }
    function r2(x) { return Math.round(x * 100 + 1e-9) / 100; }
    // [단위, 국, 수, 영, 탐, 과탐가산, 수학/탐구 택1]
    var cfg = [
      ["자연계열 (공과·정보통신·에너지바이오·창의융합·ST자유전공 등)", 0.20, 0.35, 0.20, 0.25, true, false],
      ["인문계열 (영어영문·행정·경영·산업공학 인문·자유전공 인문사회)", 0.30, 0.25, 0.20, 0.25, false, false],
      ["자유전공학부 (기술경영융합대학)", 0.25, 0.30, 0.20, 0.25, false, false],
      ["산업디자인학과 (수능100% 전형)", 0.30, 0.25, 0.25, 0.20, false, false],
      ["스포츠과학과", 0.30, 0.20, 0.25, 0.25, false, false],
      ["문예창작학과 (수학·탐구 중 우수 1개)", 0.40, 0.30, 0.30, 0.30, false, true]
    ];
    var mx = q.slice(0, 2).map(function (x) { return M[subjKey(x.subject)]; });
    if (!hasStd(inp) || mx.some(function (v) { return !v; })) {
      return cfg.map(function (c) { return { u: "서울과기대", unit: c[0], lo: null, hi: null, max: 1000, level: LEVEL.NEED,
        note: "탐구 표준점수와 과목명(과목별 전국 최고점 조회용) 입력 필요" }; });
    }
    var KM = M.kor || KMAX, MM = M.mat || KMAX;
    return cfg.map(function (c) {
      var k = r5(inp.kor.std / KM * c[1]);
      var m = r5(inp.mat.std / MM * c[2]);
      var e = r5(g(ENG, inp.eng.grade) / 135 * c[3]);
      var tn = 0;
      q.slice(0, 2).forEach(function (x, i) { tn += r5(x.std * (c[5] && sci(x) ? 1.07 : 1) / mx[i]); });
      var t = r5(r5(tn / 2) * c[4]);
      var sum = c[6] ? k + Math.max(r5(inp.mat.std / MM * c[2]), r5(r5(tn / 2) * c[4])) + e : k + m + e + t;
      var s = r2(r2(sum * 1000) + g(HIS, inp.his.grade));
      return { u: "서울과기대", unit: c[0], lo: s, hi: s, max: 1000, level: LEVEL.OK,
        note: "과목별 전국 최고점(" + q[0].subject + " " + mx[0] + ", " + q[1].subject + " " + mx[1] + ") 기준. " + (c[5] ? "과탐 과목당 7% 가산(해당 시)" : "가산 없음") };
    });
  }

  // 탐구 과목명 정규화: "생활과 윤리", "생윤", "물리학1", "물리 I" 등 -> stdmax2027.json 키
  function subjKey(s) {
    if (typeof s !== "string") return "";
    var t = s.replace(/[\s·ㆍ.\-]/g, "").replace(/(II|Ⅱ|2)$/, "Ⅱ").replace(/(I|Ⅰ|1)$/, "Ⅰ");
    var alias = { "생윤": "생활과윤리", "윤사": "윤리와사상", "사문": "사회문화", "한지": "한국지리", "세지": "세계지리", "동사": "동아시아사", "정법": "정치와법" };
    if (alias[t]) return alias[t];
    var m = t.match(/^(물리|화학|생명|지구)(학|과학)?(Ⅰ|Ⅱ)$/);
    if (m) return { "물리": "물리학", "화학": "화학", "생명": "생명과학", "지구": "지구과학" }[m[1]] + m[3];
    return t;
  }

  var PENDING = [];

  function compute(inp, D) {
    var err = validate(inp);
    if (err.length) return { errors: err, rows: [] };
    var rows = [];
    var calc = { "고려대": korea, "경희대": khu, "건국대": konkuk, "국민대": kookmin, "한국외대": hufs, "한양대": hanyang,
      "동국대": dongguk, "광운대": kwangwoon, "중앙대": chungang, "서강대": sogang,
      "서울시립대": seoulcity, "숭실대": sungsil, "성균관대": skku, "세종대": sejong, "홍익대": hongik, "서울과기대": seoultech };
    D.univs.forEach(function (u) {
      if (u === "연세대") {
        yonsei_su(inp, D).forEach(function (r) { rows.push(r); });
        var y = yonsei(inp);
        if (y) rows.push({ u: "연세대", unit: "교과(학생부 50점, 교과만)", lo: y.score, hi: y.score, max: 50, level: LEVEL.OK,
          note: "교과 기본40 + 반영Ⅰ " + y.yi.toFixed(3) + " + 반영Ⅱ " + y.yii.toFixed(3) + " - 출결감점 " + y.deduct + " (미인정 환산 " + y.days + "일). 수능 950점 별도, 변표 공지 전" });
        else rows.push({ u: "연세대", unit: "교과", lo: null, hi: null, max: 50, level: LEVEL.NEED, note: "학생부 과목(courses) 입력 필요" });
      } else if (calc[u]) rows = rows.concat(calc[u](inp, D));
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
  // 학생부(record): 과목 배열(courses)과 출결·학교폭력 항목만 보존한다. 식별정보 필드는 읽지 않는다.
  function recordFrom(r) {
    if (!r || typeof r !== "object") return null;
    var a = r.attendance || {};
    var courses = Array.isArray(r.courses) ? r.courses.slice(0, 200).map(function (c) {
      return {
        sem: typeof c.sem === "string" ? c.sem.slice(0, 5) : null,
        subject: typeof c.subject === "string" ? c.subject.slice(0, 20) : "",
        credits: numOrNull(c.credits),
        category: c.category === "I" || c.category === "II" ? c.category : null,
        grade: typeof c.grade === "number" ? numOrNull(c.grade) : (typeof c.grade === "string" && /^[A-CP]$/.test(c.grade) ? c.grade : null)
      };
    }) : null;
    return {
      graduated: typeof r.graduated === "string" ? r.graduated.slice(0, 7) : null,
      attendance: {
        unrecognized_absence: numOrNull(a.unrecognized_absence), unrecognized_late: numOrNull(a.unrecognized_late),
        unrecognized_early_leave: numOrNull(a.unrecognized_early_leave), unrecognized_result: numOrNull(a.unrecognized_result)
      },
      school_violence: typeof r.school_violence === "boolean" ? r.school_violence : null,
      courses: courses,
      check: Array.isArray(r.check) ? r.check.slice(0, 10).map(function (x) { return String(x).slice(0, 120); }) : []
    };
  }

  /* 연세대 학생부 교과 50점: 기본 40 + 반영과목Ⅰ(석차등급, 이수단위 가중평균) + 반영과목Ⅱ(성취도, 이수단위 가중평균)
     - 출결 감점: 미인정 결석 합산일수 기준 (조퇴 1회=0.5일, 지각·결과 1회=0.25일)
     요강 p.40 기준. 일괄생성 대상 여부는 check에서 확인. */
  function yonsei(inp) {
    var rec = inp.record;
    if (!rec || !rec.courses || !rec.courses.length) return null;
    var I = rec.courses.filter(function (c) { return c.category === "I" && c.credits > 0 && typeof c.grade === "number"; });
    var II = rec.courses.filter(function (c) { return c.category === "II" && c.credits > 0 && typeof c.grade === "string"; });
    if (!I.length || !II.length) return null;
    var rankPts = { 1: 7, 2: 7, 3: 6, 4: 6, 5: 5, 6: 3, 7: 3, 8: 0, 9: 0 };
    var perfPts = { A: 3, B: 2, C: 0 };
    function avg(list, f) {
      var cr = 0, s = 0;
      list.forEach(function (c) { cr += c.credits; s += c.credits * f(c); });
      return s / cr;
    }
    var yi = avg(I, function (c) { return rankPts[c.grade]; });
    var yii = avg(II, function (c) { return perfPts[c.grade]; });
    var at = rec.attendance || {};
    var days = (at.unrecognized_absence || 0) + 0.5 * (at.unrecognized_early_leave || 0) +
      0.25 * ((at.unrecognized_late || 0) + (at.unrecognized_result || 0));
    var deduct = days <= 3 ? 0 : days <= 5 ? 0.5 : days <= 7 ? 0.8 : 1.0;
    var score = 40 + yi + yii - deduct;
    return { yi: yi, yii: yii, days: days, deduct: deduct, score: score };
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

// Server-side chess rules used to verify ranked games.
// Board: board[r][c], r = 0 is rank 8, c = 0 is file a. Mirrors the rules the client plays by.

const inB = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const opp = c => (c === "w" ? "b" : "w");

export function initialState() {
  const back = ["r", "n", "b", "q", "k", "b", "n", "r"];
  const b = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let c = 0; c < 8; c++) {
    b[0][c] = { color: "b", type: back[c] }; b[1][c] = { color: "b", type: "p" };
    b[6][c] = { color: "w", type: "p" }; b[7][c] = { color: "w", type: back[c] };
  }
  return { board: b, turn: "w", castling: { wK: true, wQ: true, bK: true, bQ: true }, enPassant: null, half: 0 };
}

function clone(s) {
  return {
    board: s.board.map(row => row.map(x => (x ? { ...x } : null))),
    turn: s.turn, castling: { ...s.castling }, enPassant: s.enPassant ? { ...s.enPassant } : null, half: s.half
  };
}

function attacked(b, r, c, by) {
  const pd = by === "w" ? 1 : -1;
  for (const dc of [-1, 1]) { const pr = r + pd, pc = c + dc; if (inB(pr, pc)) { const p = b[pr][pc]; if (p && p.color === by && p.type === "p") return true; } }
  for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) { const nr = r + dr, nc = c + dc; if (inB(nr, nc)) { const p = b[nr][nc]; if (p && p.color === by && p.type === "n") return true; } }
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const kr = r + dr, kc = c + dc; if (inB(kr, kc)) { const p = b[kr][kc]; if (p && p.color === by && p.type === "k") return true; } }
  for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) { let nr = r + dr, nc = c + dc; while (inB(nr, nc)) { const p = b[nr][nc]; if (p) { if (p.color === by && (p.type === "r" || p.type === "q")) return true; break; } nr += dr; nc += dc; } }
  for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) { let nr = r + dr, nc = c + dc; while (inB(nr, nc)) { const p = b[nr][nc]; if (p) { if (p.color === by && (p.type === "b" || p.type === "q")) return true; break; } nr += dr; nc += dc; } }
  return false;
}

function inCheck(b, color) {
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = b[r][c];
    if (p && p.color === color && p.type === "k") return attacked(b, r, c, opp(color));
  }
  return false;
}

function pseudo(s, color) {
  const mv = [], b = s.board;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = b[r][c];
    if (!p || p.color !== color) continue;
    if (p.type === "p") {
      const dir = color === "w" ? -1 : 1, start = color === "w" ? 6 : 1, promoRow = color === "w" ? 0 : 7, r1 = r + dir;
      if (inB(r1, c) && !b[r1][c]) {
        if (r1 === promoRow) for (const pr of ["q", "r", "b", "n"]) mv.push({ fr: r, fc: c, tr: r1, tc: c, promo: pr });
        else { mv.push({ fr: r, fc: c, tr: r1, tc: c }); const r2 = r + dir * 2; if (r === start && !b[r2][c]) mv.push({ fr: r, fc: c, tr: r2, tc: c, dbl: true }); }
      }
      for (const dc of [-1, 1]) {
        const nc = c + dc; if (!inB(r1, nc)) continue;
        const t = b[r1][nc];
        if (t && t.color !== color) {
          if (r1 === promoRow) for (const pr of ["q", "r", "b", "n"]) mv.push({ fr: r, fc: c, tr: r1, tc: nc, cap: true, promo: pr });
          else mv.push({ fr: r, fc: c, tr: r1, tc: nc, cap: true });
        } else if (!t && s.enPassant && s.enPassant.r === r1 && s.enPassant.c === nc) mv.push({ fr: r, fc: c, tr: r1, tc: nc, cap: true, ep: true });
      }
    } else if (p.type === "n") {
      for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) { const nr = r + dr, nc = c + dc; if (!inB(nr, nc)) continue; const t = b[nr][nc]; if (!t || t.color !== color) mv.push({ fr: r, fc: c, tr: nr, tc: nc, cap: !!t }); }
    } else if (p.type === "k") {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const nr = r + dr, nc = c + dc; if (!inB(nr, nc)) continue; const t = b[nr][nc]; if (!t || t.color !== color) mv.push({ fr: r, fc: c, tr: nr, tc: nc, cap: !!t }); }
      const home = color === "w" ? 7 : 0;
      if (r === home && c === 4 && !inCheck(b, color)) {
        const en = opp(color);
        if (color === "w" ? s.castling.wK : s.castling.bK) {
          if (!b[home][5] && !b[home][6] && b[home][7] && b[home][7].type === "r" && b[home][7].color === color && !attacked(b, home, 5, en) && !attacked(b, home, 6, en))
            mv.push({ fr: r, fc: c, tr: home, tc: 6, castle: "K" });
        }
        if (color === "w" ? s.castling.wQ : s.castling.bQ) {
          if (!b[home][3] && !b[home][2] && !b[home][1] && b[home][0] && b[home][0].type === "r" && b[home][0].color === color && !attacked(b, home, 3, en) && !attacked(b, home, 2, en))
            mv.push({ fr: r, fc: c, tr: home, tc: 2, castle: "Q" });
        }
      }
    } else {
      const dirs = [];
      if (p.type === "r" || p.type === "q") dirs.push([-1,0],[1,0],[0,-1],[0,1]);
      if (p.type === "b" || p.type === "q") dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (inB(nr, nc)) {
          const t = b[nr][nc];
          if (!t) mv.push({ fr: r, fc: c, tr: nr, tc: nc });
          else { if (t.color !== color) mv.push({ fr: r, fc: c, tr: nr, tc: nc, cap: true }); break; }
          nr += dr; nc += dc;
        }
      }
    }
  }
  return mv;
}

function apply(s, m) {
  const n = clone(s), b = n.board, piece = b[m.fr][m.fc], color = piece.color;
  b[m.fr][m.fc] = null;
  b[m.tr][m.tc] = m.promo ? { color, type: m.promo } : { ...piece };
  if (m.ep) b[color === "w" ? m.tr + 1 : m.tr - 1][m.tc] = null;
  if (m.castle === "K") { b[m.fr][5] = b[m.fr][7]; b[m.fr][7] = null; }
  else if (m.castle === "Q") { b[m.fr][3] = b[m.fr][0]; b[m.fr][0] = null; }
  if (piece.type === "k") { if (color === "w") { n.castling.wK = false; n.castling.wQ = false; } else { n.castling.bK = false; n.castling.bQ = false; } }
  if (piece.type === "r") {
    if (m.fr === 7 && m.fc === 0) n.castling.wQ = false; if (m.fr === 7 && m.fc === 7) n.castling.wK = false;
    if (m.fr === 0 && m.fc === 0) n.castling.bQ = false; if (m.fr === 0 && m.fc === 7) n.castling.bK = false;
  }
  if (m.tr === 7 && m.tc === 0) n.castling.wQ = false; if (m.tr === 7 && m.tc === 7) n.castling.wK = false;
  if (m.tr === 0 && m.tc === 0) n.castling.bQ = false; if (m.tr === 0 && m.tc === 7) n.castling.bK = false;
  n.enPassant = m.dbl ? { r: (m.fr + m.tr) / 2, c: m.fc } : null;
  if (piece.type === "p" || m.cap) n.half = 0; else n.half++;
  n.turn = opp(color);
  return n;
}

export function legalMoves(s, color = s.turn) { return pseudo(s, color).filter(m => !inCheck(apply(s, m).board, color)); }

function key(s) {
  let f = "";
  for (let r = 0; r < 8; r++) { let e = 0; for (let c = 0; c < 8; c++) { const p = s.board[r][c]; if (!p) e++; else { if (e) { f += e; e = 0; } f += p.color === "w" ? p.type.toUpperCase() : p.type; } } if (e) f += e; if (r < 7) f += "/"; }
  const cs = (s.castling.wK ? "K" : "") + (s.castling.wQ ? "Q" : "") + (s.castling.bK ? "k" : "") + (s.castling.bQ ? "q" : "") || "-";
  const ep = s.enPassant ? String.fromCharCode(97 + s.enPassant.c) + (8 - s.enPassant.r) : "-";
  return `${f} ${s.turn} ${cs} ${ep}`;
}

// Returns null while the game is still going, otherwise { winner: "w" | "b" | null, why }
function terminal(s, keys) {
  const legal = legalMoves(s, s.turn);
  if (legal.length === 0) return inCheck(s.board, s.turn) ? { winner: opp(s.turn), why: "checkmate" } : { winner: null, why: "stalemate" };
  if (s.half >= 100) return { winner: null, why: "fifty" };
  const k = keys[keys.length - 1];
  if (keys.filter(x => x === k).length >= 3) return { winner: null, why: "repetition" };
  const nk = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (s.board[r][c] && s.board[r][c].type !== "k") nk.push({ ...s.board[r][c], r, c });
  if (nk.length === 0) return { winner: null, why: "material" };
  if (nk.length === 1 && (nk[0].type === "b" || nk[0].type === "n")) return { winner: null, why: "material" };
  if (nk.length === 2 && nk.every(p => p.type === "b") && nk[0].color !== nk[1].color && (nk[0].r + nk[0].c) % 2 === (nk[1].r + nk[1].c) % 2) return { winner: null, why: "material" };
  return null;
}

// moves: ["e2e4", "e7e5", "e7e8q", ...]. Returns { ok, plies, end } or { ok: false, error }.
export function replay(moves) {
  if (!Array.isArray(moves) || moves.length > 600) return { ok: false, error: "bad move list" };
  let s = initialState();
  const keys = [key(s)];
  let end = null;
  for (let i = 0; i < moves.length; i++) {
    if (end) return { ok: false, error: "moves after game end" };
    const t = moves[i];
    if (typeof t !== "string" || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t)) return { ok: false, error: "bad move " + i };
    const fc = t.charCodeAt(0) - 97, fr = 8 - Number(t[1]), tc = t.charCodeAt(2) - 97, tr = 8 - Number(t[3]), promo = t[4] || null;
    const m = legalMoves(s).find(x => x.fr === fr && x.fc === fc && x.tr === tr && x.tc === tc && (x.promo || null) === promo);
    if (!m) return { ok: false, error: "illegal move " + (i + 1) };
    s = apply(s, m);
    keys.push(key(s));
    end = terminal(s, keys);
  }
  return { ok: true, plies: moves.length, end, turn: s.turn };
}

export const BOT_RATINGS = { martin: 250, elena: 450, omar: 650, sven: 850, nadia: 1050, mateo: 1250, priya: 1450, viktor: 1650, sakura: 1850, magnus: 2100 };

export function eloDelta(playerElo, botElo, score, gamesPlayed) {
  const expected = 1 / (1 + Math.pow(10, (botElo - playerElo) / 400));
  const k = gamesPlayed < 20 ? 40 : 24;
  return Math.round(k * (score - expected));
}

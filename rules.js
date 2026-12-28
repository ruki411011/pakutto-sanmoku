// ぱくっと三目のルール（画面・サーバー・コンピューターで共通）
// コマの大きさ: 0=小, 1=中, 2=大 ／ プレイヤー: 0=ねこ, 1=くま
export const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export function createGame(first = 0) {
  return {
    board: Array.from({ length: 9 }, () => []), // 各マスは下から順に積んだコマ
    hands: [[2, 2, 2], [2, 2, 2]],
    turn: first,
    winner: null, // 0, 1, 'draw'
    line: null,
  };
}

export const topPiece = (state, i) => state.board[i].at(-1) ?? null;

function findLine(state, player) {
  return LINES.find((line) => line.every((i) => topPiece(state, i)?.player === player)) ?? null;
}

const canCover = (state, i, size) => {
  const top = topPiece(state, i);
  return !top || top.size < size;
};

export function legalMoves(state) {
  if (state.winner !== null) return [];
  const moves = [];
  for (let size = 0; size < 3; size++) {
    if (!state.hands[state.turn][size]) continue;
    for (let to = 0; to < 9; to++) if (canCover(state, to, size)) moves.push({ size, to });
  }
  for (let from = 0; from < 9; from++) {
    const piece = topPiece(state, from);
    if (piece?.player !== state.turn) continue;
    for (let to = 0; to < 9; to++) {
      if (to !== from && canCover(state, to, piece.size)) moves.push({ from, to });
    }
  }
  return moves;
}

const sameMove = (a, b) => a.to === b.to && a.from === b.from && (a.from !== undefined || a.size === b.size);

export function applyMove(state, move) {
  if (!move || !legalMoves(state).some((m) => sameMove(m, move))) throw new Error('そこには打てません');

  const me = state.turn;
  const next = {
    board: state.board.map((stack) => stack.slice()),
    hands: state.hands.map((hand) => hand.slice()),
    turn: 1 - me,
    winner: null,
    line: null,
  };

  let piece;
  if (move.from === undefined) {
    next.hands[me][move.size]--;
    piece = { player: me, size: move.size };
  } else {
    piece = next.board[move.from].pop();
  }
  next.board[move.to].push(piece);

  // 相手の列を先に調べる（下から出てきた列は、ふさげなければ相手の勝ち）
  for (const player of [1 - me, me]) {
    const line = findLine(next, player);
    if (line) {
      next.winner = player;
      next.line = line;
      return next;
    }
  }
  if (legalMoves(next).length === 0) next.winner = 'draw';
  return next;
}

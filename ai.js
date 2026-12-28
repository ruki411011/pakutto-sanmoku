// コンピューターの考え方（先読み）
import { LINES, applyMove, legalMoves, topPiece } from './rules.js';

const WIN = 100000;

// 盤の形を me から見て点数にする
function evaluate(state, me) {
  let score = 0;
  for (const line of LINES) {
    let mine = 0;
    let theirs = 0;
    for (const i of line) {
      const piece = topPiece(state, i);
      if (!piece) continue;
      const value = 1 + piece.size; // 大きいコマほど、かぶせられにくい
      if (piece.player === me) mine += value;
      else theirs += value;
    }
    if (!theirs) score += mine * mine;
    if (!mine) score -= theirs * theirs;
  }
  return score;
}

const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

// 手番側から見た点数（アルファ・ベータ法：見なくてよい手を省く）
function search(state, depth, alpha, beta, deadline) {
  if (state.winner !== null) {
    if (state.winner === 'draw') return 0;
    // 早く勝つ手・遅く負ける手を選ぶため、残りの深さを足す
    return state.winner === state.turn ? WIN + depth : -(WIN + depth);
  }
  if (depth === 0) return evaluate(state, state.turn);
  if (Date.now() > deadline) throw new Error('時間切れ');
  for (const move of legalMoves(state)) {
    const score = -search(applyMove(state, move), depth - 1, -beta, -alpha, deadline);
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function best(state, moves, depth, deadline) {
  let bestMove = moves[0];
  let bestScore = -Infinity;
  for (const move of moves) {
    const score = -search(applyMove(state, move), depth - 1, -Infinity, -bestScore, deadline);
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }
  return { move: bestMove, score: bestScore };
}

export function chooseMove(state, level = 'normal') {
  const moves = shuffle(legalMoves(state));
  const winning = moves.find((m) => applyMove(state, m).winner === state.turn);

  // よわい: 勝てる手も半分は見落とし、あとは適当
  if (level === 'easy') return winning && Math.random() < 0.5 ? winning : moves[0];
  if (winning) return winning;
  if (level === 'normal') return best(state, moves, 2, Infinity).move;

  // つよい: 1.5秒の範囲で、だんだん深く読む
  const deadline = Date.now() + 1500;
  let result = best(state, moves, 2, Infinity);
  for (let depth = 3; depth <= 7 && Math.abs(result.score) < WIN; depth++) {
    // 前回いちばん良かった手から調べると速い
    moves.splice(moves.indexOf(result.move), 1);
    moves.unshift(result.move);
    try {
      result = best(state, moves, depth, deadline);
    } catch {
      break;
    }
  }
  return result.move;
}

// オンライン対戦の部屋。部屋を作った人の端末が、審判の役をする
import { createGame, applyMove } from './rules.js';

export const createRoom = () => ({ state: createGame(), first: 0, guest: null });

// 相手を入れる。満員なら false（同じ人が入り直すのはよい）
export function join(room, token) {
  if (!token || (room.guest && room.guest !== token)) return false;
  room.guest = token;
  return true;
}

// player: 0=部屋を作った人, 1=入ってきた人
export function act(room, player, action) {
  if (!room.guest) throw new Error('相手を待っています');
  if (action?.type === 'move') {
    if (room.state.turn !== player) throw new Error('あなたの番ではありません');
    room.state = applyMove(room.state, action.move);
  } else if (action?.type === 'rematch') {
    if (room.state.winner === null) throw new Error('まだ勝負の途中です');
    room.first = 1 - room.first;
    room.state = createGame(room.first);
  } else {
    throw new Error('分からない操作です');
  }
}

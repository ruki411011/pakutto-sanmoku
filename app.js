import { createGame, applyMove, legalMoves, topPiece } from './rules.js';
import { hostRoom, joinRoom } from './net.js';

const $ = (selector) => document.querySelector(selector);
const NAMES = ['ねこ', 'くま'];
const COLORS = ['var(--cat)', 'var(--bear)'];
const SIZE_NAMES = ['小', '中', '大'];

let mode = null; // 'local' | 'cpu' | 'online'
let state = createGame();
let selected = null; // { size } または { from }
let me = 0; // コンピューター・オンラインで自分が使う側
let level = 'normal';
let first = 0;
let worker = null;
let online = null; // { code, ready, opponent, link }

function face(player, size, scale) {
  const ears = player === 0
    ? '<path d="M14 46 L18 6 L46 24 Z"/><path d="M86 46 L82 6 L54 24 Z"/>'
    : '<circle cx="22" cy="24" r="17"/><circle cx="78" cy="24" r="17"/>';
  const muzzle = player === 0
    ? '<path d="M8 58 L28 62 M8 70 L28 68 M92 58 L72 62 M92 70 L72 68" stroke="#33261d" stroke-width="2.5"/>'
    : '<ellipse cx="50" cy="69" rx="19" ry="15" fill="#e8f1fb"/>';
  const px = [44, 66, 88][size] * scale;
  return `<svg viewBox="0 0 100 100" width="${px}" height="${px}" role="img" aria-label="${NAMES[player]} ${SIZE_NAMES[size]}">
    <g fill="${COLORS[player]}">${ears}<circle cx="50" cy="56" r="40"/></g>${muzzle}
    <circle cx="35" cy="50" r="5" fill="#33261d"/><circle cx="65" cy="50" r="5" fill="#33261d"/>
    <path d="M42 68 Q50 76 58 68" fill="none" stroke="#33261d" stroke-width="4" stroke-linecap="round"/>
  </svg>`;
}

function myTurn() {
  if (state.winner !== null) return false;
  if (mode === 'local') return true;
  if (mode === 'online' && !online.ready) return false;
  return state.turn === me;
}

function statusText() {
  if (mode === 'online' && !online.ready) return `合言葉：${online.code}\n相手を待っています…`;
  const who = (p) => (mode === 'local' ? NAMES[p] : p === me ? 'あなた' : '相手');
  let text;
  if (state.winner === 'draw') text = '引き分けです';
  else if (state.winner !== null) text = `${who(state.winner)}の勝ち！`;
  else if (mode === 'cpu' && state.turn !== me) text = 'コンピューターが考えています…';
  else text = mode === 'local' ? `${NAMES[state.turn]}の番` : `${who(state.turn)}の番（${NAMES[state.turn]}）`;
  if (mode === 'online' && !online.opponent) text += '\n相手の接続が切れています';
  return text;
}

function render() {
  if (!myTurn()) selected = null;
  const targets = selected
    ? legalMoves(state)
        .filter((m) => m.from === selected.from && (m.from !== undefined || m.size === selected.size))
        .map((m) => m.to)
    : [];

  $('#status').textContent = statusText();

  $('#board').replaceChildren(...state.board.map((_, i) => {
    const cell = document.createElement('button');
    const piece = topPiece(state, i);
    cell.innerHTML = piece ? face(piece.player, piece.size, 1) : '';
    cell.setAttribute('aria-label', `マス${i + 1} ${piece ? NAMES[piece.player] + SIZE_NAMES[piece.size] : '空き'}`);
    cell.classList.toggle('can', targets.includes(i));
    cell.classList.toggle('selected', selected?.from === i);
    cell.classList.toggle('win', !!state.line?.includes(i));
    cell.onclick = () => tapCell(i);
    return cell;
  }));

  const bottom = mode === 'local' ? 0 : me;
  for (const [id, player] of [['#hand-top', 1 - bottom], ['#hand-bottom', bottom]]) {
    $(id).replaceChildren(...[0, 1, 2].map((size) => {
      const button = document.createElement('button');
      const count = state.hands[player][size];
      button.innerHTML = `${face(player, size, 0.6)}<span>×${count}</span>`;
      button.disabled = !count || !myTurn() || state.turn !== player;
      button.classList.toggle('empty', !count);
      button.classList.toggle('selected', selected?.size === size && state.turn === player);
      button.onclick = () => {
        selected = selected?.size === size ? null : { size };
        render();
      };
      return button;
    }));
  }

  $('#again').hidden = state.winner === null;
}

function tapCell(i) {
  if (!myTurn()) return;
  if (selected) {
    const move = { ...selected, to: i };
    let next;
    try {
      next = applyMove(state, move);
    } catch {
      next = null;
    }
    if (next) return commit(move, next);
  }
  // 打てないマスなら、自分のコマの選び直し
  const piece = topPiece(state, i);
  selected = piece?.player === state.turn && selected?.from !== i ? { from: i } : null;
  render();
}

async function commit(move, next) {
  selected = null;
  if (mode === 'online') {
    // 盤は、審判の役の端末から届く内容で更新する
    try {
      online.link.send({ type: 'move', move });
    } catch (error) {
      alert(error.message);
    }
    return render();
  }
  state = next;
  render();
  askComputer();
}

function askComputer() {
  if (mode !== 'cpu' || state.winner !== null || state.turn === me) return;
  worker ??= new Worker('ai-worker.js', { type: 'module' });
  const asked = state;
  worker.onmessage = ({ data }) => {
    // 速すぎると何が起きたか分からないので、少し待つ
    setTimeout(() => {
      if (state !== asked) return;
      state = applyMove(state, data);
      render();
    }, 500);
  };
  worker.postMessage({ state, level });
}

function show(screen) {
  $('#menu').hidden = screen !== 'menu';
  $('#game').hidden = screen !== 'game';
  $('#error').textContent = '';
}

function newGame() {
  state = createGame(first);
  selected = null;
  show('game');
  render();
  askComputer();
}

function leave() {
  worker?.terminate();
  worker = null;
  online?.link.close();
  online = null;
  mode = null;
  sessionStorage.removeItem('room');
  show('menu');
}

// saved があれば、読み込み直す前の部屋に戻る
function enterRoom({ role, code, token, room }) {
  if (typeof Peer === 'undefined') return fail('通信の部品を読み込めませんでした。電波を確認してください');
  mode = 'online';
  me = role === 'host' ? 0 : 1;
  state = room?.state ?? createGame();
  const current = { code: code ?? '', ready: false, opponent: true, link: null };
  online = current;

  const callbacks = {
    onSave: (data) => online === current && sessionStorage.setItem('room', JSON.stringify(data)),
    onUpdate: (view) => {
      if (online !== current) return;
      current.code = view.code;
      current.ready = view.ready;
      current.opponent = view.opponent;
      state = view.state;
      // 変わったときだけ描き直す（タップの途中で画面が入れ替わらないように）
      const key = JSON.stringify(view);
      if (key !== current.seen) {
        current.seen = key;
        render();
      }
    },
    onFail: (message) => online === current && fail(message),
  };

  show('game');
  if (role === 'host') {
    current.link = hostRoom({ ...callbacks, saved: room ? { code, room } : null });
  } else {
    current.link = joinRoom({ ...callbacks, code, token });
  }
  render();
}

function fail(message) {
  leave();
  $('#error').textContent = message;
}

document.querySelectorAll('[data-start]').forEach((button) => {
  button.onclick = () => {
    const kind = button.dataset.start;
    mode = kind === 'local' ? 'local' : 'cpu';
    level = kind;
    me = mode === 'cpu' && $('#second').checked ? 1 : 0;
    first = 0; // ねこが先攻。後攻を選んだ人は、くまになる
    newGame();
  };
});
$('#create').onclick = () => enterRoom({ role: 'host' });
$('#join').onsubmit = (event) => {
  event.preventDefault();
  const code = $('#code').value.trim();
  if (/^\d{6}$/.test(code)) enterRoom({ role: 'guest', code, token: crypto.randomUUID() });
  else $('#error').textContent = '合言葉は6けたの数字です';
};
$('#again').onclick = () => {
  if (mode === 'online') {
    // 相手が先に押していたら、すでに次の勝負が始まっている
    try {
      online.link.send({ type: 'rematch' });
    } catch {}
    return;
  }
  if (mode === 'local') first = 1 - first;
  newGame();
};
$('#back').onclick = leave;
// 画面を閉じるときは合言葉を手放す（読み込み直しで、すぐ同じ部屋を開けるように）
addEventListener('pagehide', () => online?.link.close());
addEventListener('pageshow', (event) => event.persisted && online && location.reload());

// 読み込み直しても、同じ部屋に戻る
const saved = sessionStorage.getItem('room');
if (saved) enterRoom(JSON.parse(saved));

// 一度開けば、電波がなくても遊べるようにする
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

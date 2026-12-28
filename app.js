import { createGame, applyMove, legalMoves, topPiece } from './rules.js';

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
let online = null; // { code, token, ready, opponent, seen, timer }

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
    // 盤はサーバーから届く内容で更新する
    try {
      await api(`${online.code}/move`, { token: online.token, move });
    } catch (error) {
      alert(error.message);
    }
    return poll();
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
  clearTimeout(online?.timer);
  online = null;
  mode = null;
  sessionStorage.removeItem('room');
  show('menu');
}

async function api(path, body) {
  const res = await fetch(`api/rooms${path ? '/' + path : ''}`, { method: 'POST', body: JSON.stringify(body ?? {}) })
    .catch(() => { throw new Error('つながりません。起動した画面が開いているか確認してください'); });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function enterRoom({ code, token, player }) {
  mode = 'online';
  me = player;
  state = createGame();
  sessionStorage.setItem('room', JSON.stringify({ code, token, player }));
  online = { code, token, ready: false, opponent: true, seen: '', timer: null };
  show('game');
  render();
  poll();
}

// 1.5秒ごとに、サーバーの今の状態を取りに行く
async function poll() {
  const room = online;
  if (!room) return;
  clearTimeout(room.timer);
  try {
    const res = await fetch(`api/rooms/${room.code}/state?token=${room.token}`);
    const text = await res.text();
    if (online !== room) return;
    if (res.status === 403 || res.status === 404) {
      leave();
      $('#error').textContent = '部屋が閉じられました';
      return;
    }
    // 変わったときだけ描き直す（タップの途中で画面が入れ替わらないように）
    if (res.ok && text !== room.seen) {
      room.seen = text;
      const view = JSON.parse(text);
      state = view.state;
      room.ready = view.ready;
      room.opponent = view.online[1 - me];
      render();
    }
  } catch {
    // 一時的に切れただけなら、次の回でつながる
  }
  if (online !== room) return;
  clearTimeout(room.timer);
  room.timer = setTimeout(poll, 1500);
}

async function openRoom(path) {
  try {
    enterRoom(await api(path));
  } catch (error) {
    $('#error').textContent = error.message;
  }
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
$('#create').onclick = () => openRoom('');
$('#join').onsubmit = (event) => {
  event.preventDefault();
  const code = $('#code').value.trim();
  if (/^\d{4}$/.test(code)) openRoom(`${code}/join`);
  else $('#error').textContent = '合言葉は4けたの数字です';
};
$('#again').onclick = async () => {
  if (mode === 'online') {
    // 相手が先に押していたら、すでに次の勝負が始まっている
    await api(`${online.code}/rematch`, { token: online.token }).catch(() => {});
    return poll();
  }
  if (mode === 'local') first = 1 - first;
  newGame();
};
$('#back').onclick = leave;

// 読み込み直しても、同じ部屋に戻る
const saved = sessionStorage.getItem('room');
if (saved) enterRoom(JSON.parse(saved));

// オンライン対戦は、中継役（このPC）から開いたときだけ使える
fetch('api/ping')
  .then((res) => res.ok)
  .catch(() => false)
  .then((ok) => {
    $('#online').hidden = !ok;
    $('#online-note').hidden = ok;
  });

// 一度開けば、電波がなくても遊べるようにする
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

// オンライン対戦の通信。端末どうしを直接つなぐ（PeerJS の無料の仲介サーバーで相手を探す）
import { createRoom, join, act } from './room.js';

const PREFIX = 'pakutto-sanmoku-7c1f-'; // ほかのアプリと合言葉がぶつからないようにする
const BEAT = 2000; // 生きている合図を送る間隔
const LOST = 7000; // これだけ合図がなければ、切れたとみなす
const newCode = () => String(Math.floor(Math.random() * 1000000)).padStart(6, '0');

// 仲介サーバーとの接続が切れたら、つなぎ直す
function keepAlive(peer) {
  peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1000));
}

// 部屋を作る側（審判の役）
export function hostRoom({ saved, onUpdate, onSave, onFail }) {
  const room = saved?.room ?? createRoom();
  let code = saved?.code ?? newCode();
  let peer;
  let conn = null;
  let heard = 0;
  let closed = false;
  let tries = 0;

  const publish = () => {
    const ready = !!room.guest;
    onSave({ role: 'host', code, room });
    onUpdate({ code, state: room.state, ready, opponent: Date.now() - heard < LOST });
    if (conn?.open) conn.send({ type: 'view', state: room.state });
  };

  const receive = (from, message) => {
    if (message?.type === 'hello') {
      if (!join(room, message.token)) return from.send({ type: 'full' });
      if (conn && conn !== from) conn.close();
      conn = from;
    } else if (from !== conn) {
      return;
    } else if (message?.type !== 'ping') {
      try {
        act(room, 1, message);
      } catch {
        // 反則や行き違いは無視して、今の盤を送り直す
      }
    }
    heard = Date.now();
    if (message?.type !== 'ping') publish();
  };

  const open = () => {
    peer = new Peer(PREFIX + code);
    keepAlive(peer);
    peer.on('connection', (from) => from.on('data', (message) => receive(from, message)));
    peer.on('error', (error) => {
      if (closed || error.type !== 'unavailable-id') return;
      peer.destroy();
      // 読み込み直した直後は前の合言葉がまだ残っているので、少し待つ。新しい部屋なら番号を変える
      if (saved && ++tries < 30) setTimeout(() => !closed && open(), 2000);
      else if (saved) onFail('部屋を開き直せませんでした');
      else {
        code = newCode();
        open();
        publish();
      }
    });
  };

  open();
  const timer = setInterval(publish, BEAT);
  publish();

  return {
    send(action) {
      act(room, 0, action);
      publish();
    },
    close() {
      closed = true;
      clearInterval(timer);
      peer.destroy();
    },
  };
}

// 合言葉で入る側
export function joinRoom({ code, token, onUpdate, onSave, onFail }) {
  const peer = new Peer();
  keepAlive(peer);
  let conn = null;
  let state = null;
  let heard = 0;
  let tried = Date.now();
  const started = Date.now();

  const connect = () => {
    tried = Date.now();
    conn?.close();
    const next = peer.connect(PREFIX + code, { reliable: true });
    conn = next;
    next.on('open', () => next.send({ type: 'hello', token }));
    next.on('data', (message) => {
      if (message.type === 'full') return onFail('その部屋は満員です');
      heard = Date.now();
      state = message.state;
      onSave({ role: 'guest', code, token });
      onUpdate({ code, state, ready: true, opponent: true });
    });
  };

  peer.on('open', connect);
  peer.on('error', (error) => {
    if (!state && error.type === 'peer-unavailable') onFail('その合言葉の部屋はありません');
  });

  const timer = setInterval(() => {
    if (conn?.open) conn.send({ type: 'ping' });
    if (state && Date.now() - heard > LOST) onUpdate({ code, state, ready: true, opponent: false });
    if (Date.now() - Math.max(heard, tried) > LOST && peer.open) connect();
    if (!state && Date.now() - started > 25000) onFail('つながりませんでした。電波のよい場所で試してください');
  }, BEAT);

  return {
    send(action) {
      if (!conn?.open) throw new Error('接続が切れています。少し待ってください');
      conn.send(action);
    },
    close() {
      clearInterval(timer);
      peer.destroy();
    },
  };
}

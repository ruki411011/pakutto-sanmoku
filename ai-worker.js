// 考えている間も画面が固まらないよう、別の場所で計算する
import { chooseMove } from './ai.js';

onmessage = ({ data }) => postMessage(chooseMove(data.state, data.level));

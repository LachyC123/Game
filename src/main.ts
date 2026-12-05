import { Game } from './game';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const game = new Game(canvas);
(window as any).__game = game; // used by the automated playtests and the dev overlay
game.boot();

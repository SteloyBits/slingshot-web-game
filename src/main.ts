import RAPIER from '@dimforge/rapier3d-compat';
import './style.css';
import { SlingshotGame } from './game';

async function bootstrap(): Promise<void> {
  await RAPIER.init();
  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app container element');
  }
  const game = new SlingshotGame(container);
  game.start();
}

void bootstrap();

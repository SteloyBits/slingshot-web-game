import RAPIER from '@dimforge/rapier3d-compat';
import './style.css';
import { SlingshotGame } from './game';

function showInitError(message: string): void {
  const wrapper = document.createElement('div');
  wrapper.className = 'init-error';

  const card = document.createElement('div');
  card.className = 'init-error-card';

  const title = document.createElement('h1');
  title.textContent = 'Unable to Start 3D Slingshot';

  const desc = document.createElement('p');
  desc.textContent = message;

  card.append(title, desc);
  wrapper.append(card);
  document.body.append(wrapper);
}

async function bootstrap(): Promise<void> {
  try {
    await RAPIER.init();
    const container = document.getElementById('app');
    if (!container) {
      throw new Error('Missing #app container element');
    }
    const game = new SlingshotGame(container);
    game.start();
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'WebGL or physics engine unavailable.';
    showInitError(`Please ensure WebGL and WebAssembly are enabled in your browser. (${detail})`);
  }
}

void bootstrap();

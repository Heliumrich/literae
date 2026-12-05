import { expect, test } from '@playwright/test';
import { closeOfflinePanel, openOfflinePanel } from './comparator-helpers';
import { TTS_MODEL_SOURCES } from '../../src/lib/tts/model-assets.mjs';

const comparator = '/scriptorium/comparateur';

test('les commandes audio restent discrètes et les réglages suivent le modèle', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
  const assets: string[] = [];
  page.on('request', request => {
    if (/\/scriptorium\/tts\/|kitten-tts-2-/.test(request.url())) assets.push(request.url());
  });
  await page.goto(comparator);
  await expect(page.locator('.verse p').first()).toContainText('Dieu');
  await expect(page.locator('.verse-speech')).toHaveCount(0);
  await page.locator('.speech-settings > summary').click();
  await expect(page.getByRole('combobox', { name: 'Modèle', exact: true })).toHaveValue('mini');
  const voices = page.getByRole('combobox', { name: 'Voix', exact: true });
  await expect(voices).toHaveValue('julien');
  await expect(voices.getByRole('option')).toHaveText(['Julien', 'Louis', 'Mathis', 'Étienne', 'Antoine', 'Camille', 'Chloé', 'Manon']);
  await page.getByRole('combobox', { name: 'Format', exact: true }).selectOption('int4');
  await expect(page.getByRole('combobox', { name: 'Modèle', exact: true })).toContainText('Mini · 48 Mo');
  await page.getByRole('combobox', { name: 'Modèle', exact: true }).selectOption('pico');
  await expect(voices.getByRole('option')).toHaveText(['Théo', 'Baptiste', 'Amélie', 'Léa']);
  await expect(voices).toHaveValue('theo');
  await page.getByRole('combobox', { name: 'Modèle', exact: true }).selectOption('nano');
  await expect(voices.getByRole('option')).toHaveText(['Gabriel', 'Nicolas', 'Juliette']);
  await expect(voices).toHaveValue('gabriel');
  await voices.selectOption('nicolas');
  const advanced = page.getByText('Réglages avancés', { exact: true });
  await expect(page.getByRole('combobox', { name: 'Workers', exact: true })).toBeHidden();
  await advanced.click();
  const workers = page.getByRole('combobox', { name: 'Workers', exact: true });
  await expect(workers).toHaveValue('2');
  await workers.selectOption('1');
  await expect(page.getByRole('combobox', { name: 'Threads WASM par worker' })).toBeDisabled();
  const speed = page.getByRole('combobox', { name: 'Vitesse', exact: true });
  await expect(speed).toHaveValue('0.8');
  await expect(speed.getByRole('option', { name: '1,0×', exact: true })).toHaveAttribute('value', '0.8');
  await expect(speed.getByRole('option', { name: '0,9×', exact: true })).toHaveAttribute('value', '0.7');
  await expect(speed.getByRole('option', { name: '1,7×', exact: true })).toHaveAttribute('value', '1.5');
  await speed.selectOption({ label: '1,4×' });
  await page.getByRole('button', { name: 'Activer l’écoute' }).click();
  await expect(page.locator('.verse-speech').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Écouter le passage/ }).first()).toBeVisible();
  await expect(page.locator('.speech-settings')).not.toHaveAttribute('open');
  await page.reload();
  await page.locator('.speech-settings > summary').click();
  await expect(page.getByRole('combobox', { name: 'Modèle', exact: true })).toHaveValue('nano');
  await expect(page.getByRole('combobox', { name: 'Format', exact: true })).toHaveValue('int4');
  await expect(page.getByRole('combobox', { name: 'Voix', exact: true })).toHaveValue('nicolas');
  await expect(page.getByRole('combobox', { name: 'Vitesse', exact: true })).toHaveValue('1.2');
  await advanced.click();
  await expect(workers).toHaveValue('1');
  expect(assets).toEqual([]);
});

test('le comparateur synthétise un nouveau verset après réouverture hors ligne', async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
  await context.route('**/*', route => route.continue()); // Disable the HTTP cache.
  await context.route('https://huggingface.co/**', route => route.abort());
  await page.goto(comparator);
  await openOfflinePanel(page);
  await page.getByRole('button', { name: 'Télécharger la Bible', exact: true }).click();
  await expect(page.locator('.offline-panel [role="status"]')).toHaveText('La Bible et le lecteur sont disponibles hors ligne sur cet appareil.', { timeout: 60000 });
  await closeOfflinePanel(page);
  await page.locator('.speech-settings > summary').click();
  await page.getByRole('combobox', { name: 'Modèle', exact: true }).selectOption('pico');
  await page.getByRole('combobox', { name: 'Format', exact: true }).selectOption('int4');
  await page.getByRole('button', { name: 'Télécharger pour le mode hors ligne' }).click();
  await expect(page.getByRole('button', { name: 'Disponible hors ligne' })).toBeDisabled({ timeout: 60000 });

  const local = '/scriptorium/tts/models/v1/kitten/pico/kitten_tts_2_pico_fr_int4.onnx';
  // Simulate an earlier offline download for one of the assets.
  const migrated = await page.evaluate(async ({ local, previous }) => {
    const cache = await caches.open('literae-tts-v1');
    const stored = await cache.match(local);
    if (!stored) return false;
    await cache.put(previous, stored);
    return cache.delete(local);
  }, { local, previous: TTS_MODEL_SOURCES[local] });
  expect(migrated).toBe(true);
  await context.setOffline(true);
  await page.close();

  const offline = await context.newPage();
  await offline.goto(comparator + '?ref=Gen%C3%A8se%201%3A1-2');
  await offline.locator('.speech-settings > summary').click();
  await offline.getByRole('button', { name: 'Activer l’écoute' }).click();
  const workersStarted: string[] = [];
  offline.on('worker', worker => workersStarted.push(worker.url()));
  await offline.getByRole('button', { name: /Écouter le passage/ }).first().click();
  await expect.poll(() => workersStarted.filter(url => url.includes('speech-worker-')).length).toBe(2);
  const speaking = offline.locator('.translation-page').first().locator('.verse.speaking');
  await expect(speaking).toHaveAttribute('data-verse', '1', { timeout: 35000 });
  await expect(speaking).toHaveAttribute('data-verse', '2', { timeout: 35000 });
  await offline.locator('.speech-settings > summary').click();
  await offline.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(offline.getByRole('button', { name: 'Reprendre', exact: true })).toBeVisible();
  await offline.getByRole('button', { name: 'Reprendre', exact: true }).click();
  await offline.getByRole('button', { name: 'Arrêter', exact: true }).click();
  await expect(speaking).toHaveCount(0);
});

test('un adaptateur WebGPU sélectionne Reverb et les réglages restent propres à chaque moteur', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: {
      requestAdapter: async () => ({ info: { isFallbackAdapter: false } }),
    } });
  });
  const assets: string[] = [];
  page.on('request', request => { if (request.url().includes('huggingface.co')) assets.push(request.url()); });
  await page.goto(comparator);
  await page.locator('.speech-settings > summary').click();
  const mode = page.getByRole('combobox', { name: 'Mode', exact: true });
  const voices = page.getByRole('combobox', { name: 'Voix', exact: true });
  const format = page.getByRole('combobox', { name: 'Format', exact: true });
  const speed = page.getByRole('combobox', { name: 'Vitesse', exact: true });
  await expect(mode).toHaveValue('reverb');
  await expect(speed).toBeHidden();
  await expect(format).toHaveValue('int4');
  await expect(voices.getByRole('option')).toHaveText(['Voix française masculine', 'Voix française féminine']);
  await expect(page.getByText('Réglages avancés', { exact: true })).toBeHidden();
  await voices.selectOption('fr_female_standard');
  await mode.selectOption('kitten');
  await expect(speed).toHaveValue('0.8');
  await speed.selectOption('1.2');
  await expect(format).toHaveValue('int8');
  await expect(voices).toHaveValue('julien');
  await page.reload();
  await page.locator('.speech-settings > summary').click();
  await expect(mode).toHaveValue('kitten');
  await expect(mode.locator('option[value=reverb]')).toBeEnabled();
  await mode.selectOption('reverb');
  await expect(speed).toBeHidden();
  await expect(voices).toHaveValue('fr_female_standard');
  await mode.selectOption('kitten');
  await expect(speed).toHaveValue('1.2');
  expect(assets).toEqual([]);
});

test('sur mobile, le panneau audio reste accessible pendant le défilement', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: {
      requestAdapter: async () => ({ info: { isFallbackAdapter: false } }),
    } });
  });
  await page.goto(comparator + '?ref=Jean%203');
  await page.locator('.speech-settings > summary').tap();
  const panel = page.locator('.speech-panel');
  const license = panel.locator('.speech-credits');
  await expect(license.locator('summary')).toBeVisible();
  await expect(license.getByRole('link', { name: 'Licence Boson' })).toBeHidden();
  const boundaries = () => panel.evaluate(element => {
    const { top, bottom } = element.getBoundingClientRect();
    return { top, bottom, height: window.innerHeight };
  });
  const initial = await boundaries();
  expect(initial.top).toBeGreaterThanOrEqual(0);
  expect(initial.bottom).toBeLessThanOrEqual(initial.height);

  await page.dispatchEvent('body', 'pointerdown', { pointerType: 'touch' });
  await page.evaluate(() => window.scrollBy(0, 450));
  await expect(page.locator('.speech-settings')).toHaveAttribute('open', '');
  await expect.poll(boundaries).toEqual(initial);
  await license.locator('summary').tap();
  await expect(license.getByRole('link', { name: 'Licence Boson' })).toBeVisible();
  await panel.getByRole('button', { name: 'Fermer les réglages audio' }).tap();
  await expect(panel).toBeHidden();

  const navButtons = page.getByRole('navigation', { name: 'Navigation dans la Bible' }).getByRole('button');
  for (const button of await navButtons.all()) {
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});

test.describe('journal après une erreur Reverb', () => {
  test.use({ serviceWorkers: 'block' });
  test('relance Reverb avec des segments plus courts après une perte WebGPU', async ({ page, context }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', {
        value: { requestAdapter: async () => ({ info: { isFallbackAdapter: false } }) },
      });
      localStorage.setItem('literae-speech-settings', JSON.stringify({ engine: 'reverb', reverb: { speed: 1.5 } }));
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        document.documentElement.dataset.testAudioRate = String(this.playbackRate.value);
        start.apply(this, args);
      };
    });
    const workers: string[] = [];
    await context.route('**/scriptorium/speech-worker-*.js', route => {
      workers.push(route.request().url());
      return route.fulfill({ contentType: 'text/javascript', body: `
        self.onmessage = ({ data: { id, shortReverbSegments } }) => {
          const result = shortReverbSegments ? { samples: new Float32Array(48000).fill(.1) }
            : { error: 'Mapping WebGPU buffer failed: Context lost' };
          self.postMessage({ id, ...result });
        };` });
    });
    await page.goto(comparator + '?ref=Jean%203%3A16');
    await page.locator('.speech-settings > summary').click();
    await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toHaveValue('reverb');
    await page.getByRole('button', { name: 'Activer l’écoute' }).click();
    await page.locator('.verse-speech').first().click();
    await expect(page.locator('[data-speech=status]')).toHaveText('Lecture en cours.');
    await expect(page.locator('html')).toHaveAttribute('data-test-audio-rate', '1');
    expect(workers).toHaveLength(2);
    expect(workers.every(url => url.includes('speech-worker-reverb-'))).toBe(true);
    await expect(page.locator('[data-speech=journal]')).toHaveValue(/Reprise de Reverb après perte du GPU/);
  });

  for (const chapter of [false, true]) {
    test(chapter ? 'diagnostique l’arrêt de Jean 3 au deuxième verset' : 'diagnostique l’échec de Jean 3:16 sans changer de moteur', async ({ page, context }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'gpu', { value: {
          requestAdapter: async () => ({ info: { isFallbackAdapter: false } }),
        } });
        const markers: number[] = [];
        Object.assign(window, { speechMarkers: markers });
        new MutationObserver(() => {
          const verse = document.querySelector('.translation-page .verse.speaking');
          if (verse) {
            const number = Number(verse.getAttribute('data-verse'));
            if (markers.at(-1) !== number) markers.push(number);
          }
        }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
      });
      const audio = 'const samples = new Float32Array(4800).fill(.1); self.postMessage({ id, samples });';
      const workersUsed: string[] = [];
      const workerOptions = { contentType: 'text/javascript' };
      await context.route('**/scriptorium/speech-worker-*.js', route => {
        const reverb = route.request().url().includes('speech-worker-reverb-');
        workersUsed.push(reverb ? 'reverb' : 'kitten');
        return route.fulfill({
          ...workerOptions,
          body: reverb
            ? 'let calls = 0; self.onmessage = ({ data: { id } }) => { self.postMessage({ id, log: "Normalisation du texte" }); self.postMessage({ id, log: "Synthèse Reverb" }); if (calls++ >= ' + (chapter ? '1' : '0') + ') { self.postMessage({ id, error: "GPU indisponible" }); return; } ' + audio + ' };'
            : 'self.onmessage = ({ data: { id } }) => { ' + audio + ' };',
        });
      });

      await page.goto(comparator + (chapter ? '?ref=Jean%203' : '?ref=Jean%203%3A16'));
      await page.locator('.speech-settings > summary').click();
      await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toHaveValue('reverb');
      await page.getByRole('button', { name: 'Activer l’écoute' }).click();
      if (chapter) await page.getByRole('button', { name: /Écouter le passage/ }).first().click();
      else await page.locator('.verse-speech').first().click();
      await expect(page.locator('[data-speech=status]')).toContainText('Lecture interrompue · GPU indisponible');
      if (chapter) {
        expect(await page.evaluate(() => (window as Window & { speechMarkers?: number[] }).speechMarkers)).toEqual([1]);
      }
      expect(workersUsed).toEqual(['reverb']);
      await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toHaveValue('reverb');
      const journal = page.getByRole('textbox', { name: 'Journal de diagnostic audio' });
      await expect(journal).toBeVisible();
      const content = await journal.inputValue();
      expect(content).toContain('Normalisation du texte');
      expect(content).toContain('Synthèse Reverb');
      expect(content).toContain('GPU indisponible');
      expect(content).not.toContain('Car Dieu');
      const copy = page.getByRole('button', { name: 'Copier le journal' });
      await expect(copy).toBeVisible();
      if (!chapter) {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await copy.click();
        await expect(page.locator('[data-speech=copy-status]')).toHaveText('Journal copié.');
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(content);
      }
    });
  }
});

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { setLightboxGallery } from '../../lib/lightbox';
  import { eras, periods, movements, matchesMovement } from '../../lib/timeline/movements';
  import {
    bounds, clampWindow, contains, href, label, lightbox, placed, span, zoom,
    type Catalogue, type Mode, type Placed, type WindowYears,
  } from '../../lib/timeline/model';
  import Chart from './Chart.svelte';
  import Inspector from './Inspector.svelte';

  let data = $state.raw<Catalogue>();
  let failed = $state(false);
  let mode = $state<Mode>('works');
  let filter = $state('');
  let range = $state<WindowYears>({ from: 1300, to: 1999 });
  let choice = $state.raw<Placed>();
  let list = $state<HTMLDetailsElement>();
  let listOpen = $state(false);
  let domain = $derived(bounds(data ? [...data.works, ...data.artists].filter(placed) : []));
  let entries = $derived(data?.[mode] ?? []);
  let dated = $derived(entries.filter(placed));
  let undated = $derived(entries.filter(item => !placed(item)));
  let counts = $derived(movements.map(m => dated.filter(item => matchesMovement(item.movements, m.name)).length));
  let filtered = $derived(dated.filter(item => matchesMovement(item.movements, filter)));
  let chronological = $derived([...filtered].sort((a, b) => a.year - b.year));
  let visible = $derived(filtered.filter(item => contains(range, item.year)));
  let ordered = $derived(chronological.filter(item => contains(range, item.year)));
  let current = $derived(choice && visible.includes(choice) ? choice : visible[0]);
  let cursor = $derived(chronological.indexOf(current));
  let noun = $derived(mode === 'works' ? 'œuvre' : 'artiste');

  async function load() {
    failed = false;
    try {
      const response = await fetch('/frise.json');
      if (!response.ok) throw new Error();
      data = await response.json();
      range = domain;
    } catch { failed = true; }
  }

  onMount(() => { void load(); });
  $effect(() => {
    setLightboxGallery(mode === 'works' ? chronological.map(lightbox) : []);
    return () => setLightboxGallery([]);
  });

  function move(next: WindowYears) {
    if (range.from === next.from && range.to === next.to) return;
    range = { from: next.from, to: next.to };
    if (choice && !contains(range, choice.year)) choice = undefined;
  }

  function zoomIn() {
    // Repeated presses can narrow the view all the way to the selected year.
    if (!choice) return move(zoom(domain, range, .5));
    const size = Math.ceil(span(range) / 2);
    move(clampWindow(domain, choice.year - Math.floor(size / 2), size));
  }

  function pan(direction: number) {
    const step = Math.max(1, Math.round(span(range) / 5));
    move(clampWindow(domain, range.from + direction * step, span(range)));
  }

  function switchMode(next: Mode) {
    if (mode === next) return;
    mode = next;
    choice = undefined;
    if (!filtered.length) filter = '';
  }

  function selectMovement(id: string) {
    filter = id;
    choice = undefined;
    if (!id || !chronological.length) return move(domain);
    move({ from: chronological[0].year, to: chronological.at(-1)!.year });
  }

  const landmarks = [...eras, ...periods];
  function frame(index: number) {
    const { start, end } = landmarks[index];
    move({ from: Math.max(domain.from, start), to: Math.min(domain.to, end - 1) });
  }

  function step(direction: number) {
    const item = chronological[cursor + direction];
    if (!item) return;
    if (!contains(range, item.year)) {
      move(clampWindow(domain, item.year - (span(range) - 1) / 2, span(range)));
    }
    choice = item;
  }

  async function inspect(group: WindowYears) {
    move(group);
    if (span(group) === 1 && list) {
      listOpen = true;
      await tick();
      list.scrollIntoView({ block: 'nearest' });
    }
  }
</script>

{#if failed}
  <p role="alert">La frise n’a pas pu être chargée. <button class="editorial-link" onclick={load}>Réessayer</button></p>
{:else if !data}
  <p class="loading" role="status">Chargement de la frise…</p>
{:else}
  <section class="timeline" aria-label="Frise chronologique">
    <div class="toolbar">
      <div class="modes" role="group" aria-label="Afficher sur la frise">
        <button aria-pressed={mode === 'works'} onclick={() => switchMode('works')}>Œuvres</button>
        <button aria-pressed={mode === 'artists'} onclick={() => switchMode('artists')}>Artistes</button>
      </div>
      <select aria-label="Mouvement artistique" value={filter} onchange={event => selectMovement(event.currentTarget.value)}>
        <option value="">Tous les mouvements</option>
        {#each movements as movement, i}
          {#if counts[i]}<option value={movement.name}>{movement.name} ({counts[i]})</option>{/if}
        {/each}
      </select>
      <div class="navigation" role="group" aria-label="Période affichée">
        <button aria-label="Reculer dans le temps" disabled={range.from === domain.from} onclick={() => pan(-1)}>←</button>
        <div class="period-picker">
          <strong aria-live="polite">{label(range)} ▾</strong>
          <select aria-label="Cadrer une période historique" onchange={event => {
            frame(Number(event.currentTarget.value));
            event.currentTarget.selectedIndex = 0;
          }}>
            <option value="" disabled selected>Choisir une période</option>
            {#each landmarks as period, i}
              {#if period.end > domain.from && period.start <= domain.to}
                <option value={i}>{period.name} · {period.start}–{period.end === Infinity ? 'aujourd’hui' : period.end}</option>
              {/if}
            {/each}
          </select>
        </div>
        <button aria-label="Avancer dans le temps" disabled={range.to === domain.to} onclick={() => pan(1)}>→</button>
      </div>
      <div class="zoom" role="group" aria-label="Échelle">
        <button aria-label="Dézoomer" disabled={span(range) === span(domain)} onclick={() => move(zoom(domain, range, 2))}>−</button>
        <button aria-label="Zoomer" disabled={span(range) === 1} onclick={zoomIn}>+</button>
        <button class="reset" onclick={() => selectMovement('')}>Tout voir</button>
      </div>
    </div>
    <div class="stage">
      <Chart {mode} {range} {domain} {filtered} {visible} {current} {move} {inspect}
        select={item => choice = item} />
      <Inspector {current} {mode} {step} {cursor} total={chronological.length} reset={() => selectMovement('')} />
    </div>

    <div class="supplement">
      <details bind:this={list} bind:open={listOpen}>
        <summary>Liste de la période · {visible.length} {noun}{visible.length > 1 ? 's' : ''}</summary>
        <div class="entries">
          {#if listOpen}
            {#each ordered as item (item.slug)}
              <a href={href(item)}><span>{item.date}</span> {item.title}{item.artist ? ' · ' + item.artist : ''}</a>
            {/each}
          {/if}
        </div>
      </details>
      {#if undated.length}
        <details>
          <summary>Sans date · {undated.length}</summary>
          <div class="entries">
            {#each undated as item}
              <a href={href(item)}>{item.title}{item.artist ? ' · ' + item.artist : ''}</a>
            {/each}
          </div>
        </details>
      {/if}
      <details>
        <summary>Lire la frise</summary>
        <p>Faites glisser la frise pour vous déplacer. Cliquez sur les années entre les flèches pour choisir une époque. Pour zoomer, pincez l’écran ou utilisez la molette sur les années. Touchez un bandeau pour cadrer une période ou choisissez un mouvement pour filtrer les fiches.</p>
        <p>Les bandeaux donnent des repères approximatifs en Europe. Les bordures reprennent les couleurs des mouvements. Une indication « d’après l’artiste » signale que le mouvement provient de sa fiche.</p>
        <p>Le trait rouge indique la date sélectionnée ou la durée de vie connue de l’artiste. Les dates couvrant plusieurs années et les vies des artistes sont placées à leur milieu. Une date isolée sert de repère. Faute de dates de vie, la frise utilise les œuvres datées et le précise sur la fiche.</p>
        <p>En vue linéaire, faites défiler la pile verticalement et touchez une image pour la redresser. La vue par périodes donne un aperçu de chaque intervalle. La liste et les flèches de la fiche permettent de les parcourir intégralement, même pour une seule année.</p>
      </details>
    </div>
  </section>
{/if}

<style>
  .loading { min-height: 26rem; }
  .timeline {
    --sage: #638273;
    --slate: #697d93;
    --ochre: var(--gold);
    --wine: var(--accent);
    font: .96rem/1.4 var(--type-ui);
    font-variant-numeric: tabular-nums;
  }
  .toolbar, .toolbar > div { display: flex; align-items: center; }
  .toolbar { flex-wrap: wrap; gap: .75rem; margin-bottom: 1rem; }
  .toolbar button, select { min-height: 44px; padding: .5rem .9rem; background: var(--card); color: var(--text); }
  .toolbar > div, select { border: 1px solid var(--border); border-radius: 3px; }
  .toolbar button { min-width: 44px; }
  .toolbar button:hover:not(:disabled), select:hover { background: var(--bg-secondary); }
  .toolbar .modes button[aria-pressed=true] { background: var(--accent); color: var(--accent-fg); }
  .toolbar button:disabled { opacity: .38; }
  select { width: min(15.5rem, 30%); text-overflow: ellipsis; }
  .navigation { margin-left: auto; }
  .period-picker { position: relative; display: grid; flex: 1; }
  .period-picker select { position: absolute; inset: 0; height: 100%; width: 100%; opacity: 0; cursor: pointer; }
  .period-picker:focus-within { outline: 2px solid var(--accent); }
  .navigation strong { min-width: 7.5rem; text-align: center; font-size: 1.1rem; }
  .navigation button, .zoom button:not(.reset) { font-size: 1.25rem; padding: .3rem; }
  .zoom button + button { border-left: 1px solid var(--border); }
  .stage { display: grid; grid-template-columns: minmax(0, 1fr) minmax(17rem, 26%); border: 1px solid var(--border); background: var(--card); }
  .supplement { display: flex; flex-wrap: wrap; align-items: start; column-gap: 1.6rem; }
  details { padding-block: .85rem; color: var(--text-muted); }
  details:last-child { margin-left: auto; }
  details[open] { flex-basis: 100%; }
  summary { cursor: pointer; padding: .25rem 0; }
  summary:hover, a:hover { color: var(--accent); }
  details p { max-width: 72ch; margin-block: .6rem; }
  .entries { margin-top: .75rem; max-height: 18rem; overflow: auto; }
  .entries a { display: block; padding: .65rem .4rem; border-top: 1px solid var(--border); }
  .entries span { color: var(--text); font-weight: 600; margin-right: .7rem; }
  @media (max-width: 900px) {
    .stage { grid-template-columns: minmax(0, 1fr); background: color-mix(in srgb, var(--bg) 65%, var(--card)); }
    .toolbar { display: grid; grid-template-columns: auto minmax(0,1fr); gap: .5rem; }
    .toolbar .modes button { flex: 1; }
    .navigation { margin-left: 0; }
    .navigation strong { flex: 1; }
    select { width: 100%; }
    .zoom { justify-self: end; }
    details { padding-block: .35rem; }
  }
  @media (max-width: 520px) {
    .toolbar { font-size: .87rem; gap: .4rem; margin-bottom: .6rem; }
    .toolbar button, select { padding-inline: .4rem; min-height: 42px; }
    .toolbar button { min-width: 38px; }
    .navigation strong { min-width: 5.5rem; font-size: .96rem; }
    .supplement { font-size: .88rem; column-gap: 1rem; }
  }
  @media (max-width: 355px) {
    .toolbar button { min-width: 33px; padding-inline: .2rem; }
    .navigation strong { min-width: 5rem; font-size: .86rem; }
  }
</style>

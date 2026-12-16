<script lang="ts">
  import { onMount } from 'svelte';
  import type { TimelineCatalogue } from '../../lib/timeline/catalogue';
  import { TimelineEngine, previewUrl, thumbUrl, type Focus, type HoverState, type Target, type View } from '../../lib/timeline/engine';
  import { MOVEMENTS, MOVEMENT_BY_ID, belongsTo, movementColor, rgbCss } from '../../lib/timeline/movements';
  import { normalizeText } from '../../lib/catalog';
  import { openLightboxItems, type LightboxItem } from '../../lib/lightbox';
  import InfoCard from './InfoCard.svelte';
  import HoverTip from './HoverTip.svelte';

  let { artHome = '/art' }: { artHome?: string } = $props();

  const VIEWS: { id: View; label: string; param: string }[] = [
    { id: 'works', label: 'Œuvres', param: 'oeuvres' },
    { id: 'artists', label: 'Artistes', param: 'artistes' },
    { id: 'movements', label: 'Mouvements', param: 'mouvements' },
  ];

  let data = $state.raw<TimelineCatalogue | null>(null);
  let failure = $state('');
  let view = $state<View>('works');
  let focus = $state<Focus>(null);
  let hovering = $state<HoverState>(null);
  let selection = $state<Target | null>(null);
  let bandsTop = $state(0);
  let range = $state({ start: 0, end: 0 });
  let query = $state('');
  let searchOpen = $state(false);
  let active = $state(0);
  let help = $state(false);
  let fullscreen = $state(false);
  let theme = $state<'light' | 'dark'>('light');
  let appWidth = $state(1200);
  let stageWidth = $state(1);
  let stageHeight = $state(1);
  let tipWidth = $state(0);
  let tipHeight = $state(0);
  let sheetHeight = $state(0);

  let app: HTMLElement;
  let stage: HTMLDivElement;
  let glCanvas: HTMLCanvasElement;
  let textCanvas: HTMLCanvasElement;
  let engine = $state.raw<TimelineEngine | null>(null);

  const datedWorks = $derived(data ? data.works.filter(work => work.start !== undefined) : []);
  const undated = $derived(data ? data.works.length - datedWorks.length : 0);
  const counts = $derived.by(() => {
    const result = new Map<string, { works: number; artists: number }>();
    if (!data) return result;
    for (const item of MOVEMENTS) {
      result.set(item.id, {
        works: datedWorks.filter(work => work.movements.some(id => belongsTo(id, item.id))).length,
        artists: data.artists.filter(artist => artist.movements.some(id => belongsTo(id, item.id))).length,
      });
    }
    return result;
  });

  const focusLabel = $derived.by(() => {
    if (!focus || !data) return '';
    if (focus.kind === 'movement') return MOVEMENT_BY_ID.get(focus.id)?.label ?? '';
    const slug = focus.slug;
    return data.artists.find(artist => artist.slug === slug)?.name ?? slug;
  });

  type Result = { target: Target | null; focus?: Focus; label: string; detail: string; kind: string; image?: string };
  const results = $derived.by((): Result[] => {
    const text = normalizeText(query);
    if (!data || text.length < 2) return [];
    const tokens = text.split(' ');
    const hit = (value: string) => {
      const haystack = normalizeText(value);
      return tokens.every(token => haystack.includes(token));
    };
    const movements: Result[] = MOVEMENTS.filter(item => hit(item.label)).slice(0, 3).map(item => ({
      target: { kind: 'movement', id: item.id }, focus: { kind: 'movement', id: item.id },
      label: item.label, detail: `${item.start} – ${item.end >= 2026 ? 'aujourd’hui' : item.end}`, kind: 'Mouvement',
    }));
    const artists: Result[] = data.artists.map((artist, index) => ({ artist, index }))
      .filter(({ artist }) => hit(artist.name))
      .sort((a, b) => b.artist.works - a.artist.works)
      .slice(0, 5)
      .map(({ artist, index }) => ({ target: { kind: 'artist', index }, label: artist.name, detail: artist.life, kind: 'Artiste', image: artist.photo }));
    const works: Result[] = data.works.map((work, index) => ({ work, index }))
      .filter(({ work }) => work.start !== undefined && hit(`${work.title} ${work.artistName ?? ''}`))
      .slice(0, 6)
      .map(({ work, index }) => ({
        target: { kind: 'work', index }, label: work.title,
        detail: [work.artistName, work.date].filter(Boolean).join(' · '), kind: 'Œuvre', image: thumbUrl(work.key),
      }));
    return [...movements, ...artists, ...works];
  });

  const compact = $derived(appWidth < 760);
  // The panel never moves: docked on the right of the plot, above the movement strip.
  const panelWidth = $derived(Math.round(Math.min(390, Math.max(300, stageWidth * 0.26))));
  const panelStyle = $derived(compact
    ? `max-height:${Math.round(stageHeight * 0.52)}px`
    : `width:${panelWidth}px;bottom:${Math.max(10, Math.round(stageHeight - bandsTop + 8))}px`);

  // The hover label never covers the item it describes: it sits just under it (or above it when
  // there is no room), so the way to the neighbouring columns stays clear. It follows the pointer
  // horizontally only.
  const tipStyle = $derived.by(() => {
    if (!hovering) return '';
    const gap = 10;
    const width = tipWidth || 220;
    const height = tipHeight || 64;
    const { rect } = hovering;
    const right = stageWidth - (selection && !compact ? panelWidth + 24 : 0) - 8;
    let x = hovering.x + 14;
    if (x + width > right) x = hovering.x - 14 - width;
    x = Math.max(8, Math.min(x, right - width));
    const bottom = (selection && compact ? stageHeight - sheetHeight - 8 : stageHeight) - 6;
    let y = rect.y + rect.h + gap;
    if (y + height > bottom) {
      y = rect.y - gap - height;
      if (y < 6) {
        // Neither under nor above: beside the item, on the side with more room.
        y = Math.max(6, Math.min(hovering.y + 16, bottom - height));
        x = rect.x + rect.w + gap + width <= right ? rect.x + rect.w + gap : Math.max(8, rect.x - gap - width);
      }
    }
    return `transform:translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
  });

  // The panel (or the sheet on small screens) takes room from the timeline: the engine keeps the
  // selection out from under the panel and rests the piles on the sheet.
  $effect(() => {
    engine?.setInsets({
      right: selection && !compact ? panelWidth + 24 : 0,
      bottom: selection && compact ? sheetHeight + 8 : 0,
    });
  });

  /* Engine callbacks ----------------------------------------------------------------------- */

  function lightboxItems(): LightboxItem[] {
    const works = datedWorks.filter(work => !focus || (focus.kind === 'artist'
      ? work.artist === focus.slug
      : work.movements.some(id => belongsTo(id, (focus as { id: string }).id))));
    return works
      .sort((a, b) => (a.start! + a.end!) - (b.start! + b.end!) || a.rank - b.rank)
      .map(work => ({
        alt: work.title,
        href: `/oeuvres/${work.slug}`,
        preview: previewUrl(work.key),
        dzi: `/art-media/${work.key}/image.dzi`,
        epic: work.epic,
      }));
  }

  function open(target: Target) {
    if (!data) return;
    if (target.kind === 'work') {
      const items = lightboxItems();
      const work = data.works[target.index];
      let start = items.findIndex(item => item.href === `/oeuvres/${work.slug}`);
      if (start < 0) {
        items.unshift({ alt: work.title, href: `/oeuvres/${work.slug}`, preview: previewUrl(work.key), dzi: `/art-media/${work.key}/image.dzi`, epic: work.epic });
        start = 0;
      }
      openLightboxItems(items, start, stage);
    } else if (target.kind === 'artist') {
      focusOn(target, 'works');
    } else {
      focusOn(target, 'works');
    }
  }

  function focusOn(target: Target, next: 'works' | 'artists') {
    if (!engine || !data) return;
    const wanted: Focus = target.kind === 'artist'
      ? { kind: 'artist', slug: data.artists[target.index].slug }
      : target.kind === 'movement' ? { kind: 'movement', id: target.id } : null;
    setView(next);
    engine.select(null);
    engine.setFocus(wanted);
  }

  function setView(next: View) {
    view = next;
    engine?.setView(next);
    syncUrl();
  }

  function clearFocus() {
    engine?.setFocus(null, false);
  }

  function choose(result: Result) {
    query = '';
    searchOpen = false;
    if (!engine) return;
    if (result.focus) {
      if (view === 'movements') engine.reveal(result.target!);
      else engine.setFocus(result.focus);
      return;
    }
    if (result.target?.kind === 'artist' && view === 'works' && data!.artists[result.target.index].works) {
      engine.setFocus({ kind: 'artist', slug: data!.artists[result.target.index].slug });
      return;
    }
    if (result.target) {
      if (result.target.kind === 'artist') view = 'artists';
      if (result.target.kind === 'work') view = 'works';
      engine.reveal(result.target);
    }
  }

  function onSearchKey(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') { active = Math.min(results.length - 1, active + 1); event.preventDefault(); }
    else if (event.key === 'ArrowUp') { active = Math.max(0, active - 1); event.preventDefault(); }
    else if (event.key === 'Enter' && results[active]) { choose(results[active]); event.preventDefault(); }
    else if (event.key === 'Escape') { query = ''; searchOpen = false; (event.target as HTMLElement).blur(); }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void app.requestFullscreen?.();
  }

  /* URL ------------------------------------------------------------------------------------ */

  function syncUrl() {
    const url = new URL(location.href);
    url.search = '';
    const param = VIEWS.find(item => item.id === view)?.param;
    if (view !== 'works' && param) url.searchParams.set('vue', param);
    if (focus?.kind === 'movement') url.searchParams.set('mouvement', focus.id);
    if (focus?.kind === 'artist') url.searchParams.set('artiste', focus.slug);
    if (selection?.kind === 'work' && data) url.searchParams.set('oeuvre', data.works[selection.index].slug);
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }

  function readUrl(catalogue: TimelineCatalogue) {
    const params = new URLSearchParams(location.search);
    const wanted = VIEWS.find(item => item.param === params.get('vue'));
    if (wanted) setView(wanted.id);
    const movement = params.get('mouvement');
    const artist = params.get('artiste');
    if (movement && MOVEMENT_BY_ID.has(movement)) engine!.setFocus({ kind: 'movement', id: movement });
    else if (artist && catalogue.artists.some(item => item.slug === artist)) engine!.setFocus({ kind: 'artist', slug: artist });
    const work = params.get('oeuvre');
    const index = work ? catalogue.works.findIndex(item => item.slug === work) : -1;
    if (index >= 0) engine!.reveal({ kind: 'work', index });
  }

  onMount(() => {
    theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const observer = new MutationObserver(() => {
      theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const onFullscreen = () => { fullscreen = document.fullscreenElement === app; };
    document.addEventListener('fullscreenchange', onFullscreen);

    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/frise.json');
        if (!response.ok) throw new Error(String(response.status));
        const catalogue = await response.json() as TimelineCatalogue;
        if (cancelled) return;
        await document.fonts?.ready;
        data = catalogue;
        engine = new TimelineEngine(stage, glCanvas, textCanvas, catalogue, {
          hover: next => { hovering = next; },
          selection: next => { selection = next; syncUrl(); },
          focus: next => { focus = next; syncUrl(); },
          range: next => { range = next; },
          layout: bands => { bandsTop = bands.top; },
          open,
        });
        readUrl(catalogue);
      } catch (error) {
        console.error(error);
        failure = error instanceof Error && /webgl/i.test(error.message)
          ? 'Votre navigateur ne permet pas l’affichage 3D (WebGL) nécessaire à la frise.'
          : 'La frise n’a pas pu être chargée.';
      }
    })();

    return () => {
      cancelled = true;
      observer.disconnect();
      document.removeEventListener('fullscreenchange', onFullscreen);
      engine?.destroy();
    };
  });
</script>

<section class="timeline-app" class:is-fullscreen={fullscreen} bind:this={app} bind:clientWidth={appWidth} aria-label="Frise chronologique">
  <header class="timeline-bar">
    <div class="timeline-title">
      <a href={artHome} class="timeline-back" aria-label="Retour à Contempler"><span aria-hidden="true">←</span></a>
      <div>
        <p>Contempler · Frise</p>
        <h1>À travers le temps</h1>
      </div>
    </div>

    <div class="timeline-views" role="tablist" aria-label="Affichage">
      {#each VIEWS as item (item.id)}
        <button type="button" role="tab" aria-selected={view === item.id} class:is-active={view === item.id} onclick={() => setView(item.id)}>
          {item.label}
          {#if data}
            <small>{item.id === 'works' ? datedWorks.length : item.id === 'artists' ? data.artists.length : MOVEMENTS.length}</small>
          {/if}
        </button>
      {/each}
    </div>

    <div class="timeline-tools">
      <div class="timeline-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
        <input
          type="search" placeholder="Œuvre, artiste, mouvement…" aria-label="Rechercher dans la frise"
          bind:value={query} onfocus={() => { searchOpen = true; }} oninput={() => { searchOpen = true; active = 0; }}
          onblur={() => setTimeout(() => { searchOpen = false; }, 150)} onkeydown={onSearchKey}
          role="combobox" aria-expanded={searchOpen && results.length > 0} aria-controls="timeline-results" autocomplete="off"
        />
        {#if searchOpen && results.length}
          <ul id="timeline-results" class="timeline-results" role="listbox">
            {#each results as result, i (result.kind + result.label + i)}
              <li role="option" aria-selected={i === active}>
                <button type="button" class:is-active={i === active} onmousedown={event => event.preventDefault()} onclick={() => choose(result)} onmouseenter={() => { active = i; }}>
                  {#if result.image}<img src={result.image} alt="" class:is-round={result.kind === 'Artiste'} />{:else}<span class="timeline-swatch" style:--chip={result.target?.kind === 'movement' ? rgbCss(movementColor(result.target.id, theme)) : 'var(--border)'}></span>{/if}
                  <span><strong>{result.label}</strong><small>{result.kind} · {result.detail}</small></span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      <button type="button" class="timeline-icon" onclick={toggleFullscreen} aria-label={fullscreen ? 'Quitter le plein écran' : 'Plein écran'} title={fullscreen ? 'Quitter le plein écran' : 'Plein écran'}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {#if fullscreen}<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />{:else}<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />{/if}
        </svg>
      </button>
      <button type="button" class="timeline-icon" class:is-active={help} onclick={() => { help = !help; }} aria-expanded={help} aria-label="Aide" title="Aide">?</button>
    </div>
  </header>

  <div class="timeline-body">
    <div class="timeline-stage" bind:this={stage} bind:clientWidth={stageWidth} bind:clientHeight={stageHeight} role="application" aria-label="Frise : molette pour zoomer, glisser pour se déplacer, flèches pour avancer pas à pas" tabindex="-1">
      <canvas bind:this={glCanvas} class="timeline-gl"></canvas>
      <canvas bind:this={textCanvas} class="timeline-text" aria-hidden="true"></canvas>
    </div>

    <div class="timeline-controls" role="toolbar" aria-label="Navigation">
      <div class="timeline-group">
        <button type="button" onclick={() => engine?.stepMovement(-1)} title="Mouvement précédent (⇧ ←)" aria-label="Mouvement précédent">«</button>
        <button type="button" onclick={() => engine?.step(-1)} title={`${view === 'works' ? 'Œuvre' : view === 'artists' ? 'Artiste' : 'Mouvement'} précédent (←)`} aria-label="Précédent">‹</button>
        <button type="button" onclick={() => engine?.step(1)} title={`${view === 'works' ? 'Œuvre' : view === 'artists' ? 'Artiste' : 'Mouvement'} suivant (→)`} aria-label="Suivant">›</button>
        <button type="button" onclick={() => engine?.stepMovement(1)} title="Mouvement suivant (⇧ →)" aria-label="Mouvement suivant">»</button>
      </div>
      <div class="timeline-group">
        <button type="button" onclick={() => engine?.zoomBy(1.6)} title="Dézoomer (−)" aria-label="Dézoomer">−</button>
        <button type="button" onclick={() => engine?.zoomBy(1 / 1.6)} title="Zoomer (+)" aria-label="Zoomer">+</button>
        <button type="button" class="timeline-all" onclick={() => engine?.showAll()} title="Tout voir (0)">Tout voir</button>
      </div>
      {#if range.end}
        <p class="timeline-range" aria-live="off">{range.start} – {range.end}</p>
      {/if}
      {#if focus}
        <div class="timeline-focus" style:--chip={focus.kind === 'movement' ? rgbCss(movementColor(focus.id, theme)) : 'var(--accent)'}>
          <span>{focus.kind === 'movement' ? 'Mouvement' : 'Artiste'}</span>
          <strong>{focusLabel}</strong>
          <button type="button" onclick={clearFocus} aria-label="Retirer la mise en évidence">×</button>
        </div>
      {/if}
    </div>

    {#if hovering && data}
      <div class="timeline-tip" style={tipStyle} bind:offsetWidth={tipWidth} bind:offsetHeight={tipHeight} aria-hidden="true">
        <HoverTip {data} {theme} hover={hovering} />
      </div>
    {/if}

    {#if selection && data}
      <aside class="timeline-panel" class:is-sheet={compact} style={panelStyle} bind:offsetHeight={sheetHeight} aria-label="Fiche">
        <InfoCard
          {data} {theme} {counts} target={selection} variant={compact ? 'sheet' : 'panel'}
          focused={Boolean(focus && selection.kind === 'movement' && focus.kind === 'movement' && focus.id === selection.id)}
          onopen={open} onfocus={focusOn} onstep={direction => engine?.step(direction)}
          onclose={() => engine?.select(null)}
        />
      </aside>
    {/if}

    {#if help}
      <aside class="timeline-help" aria-label="Aide">
        <h2>Parcourir la frise</h2>
        <dl>
          <dt>Molette, pincement</dt><dd>Zoomer autour du pointeur</dd>
          <dt>Glisser</dt><dd>Se déplacer dans le temps, avec élan</dd>
          <dt>Survol d’une pile</dt><dd>La pile s’ouvre : montez et descendez pour feuilleter ses œuvres</dd>
          <dt>Clic</dt><dd>Ouvrir la fiche de l’œuvre, de l’artiste ou du mouvement</dd>
          <dt>Second clic, Entrée</dt><dd>Agrandir l’œuvre</dd>
          <dt>Échap</dt><dd>Fermer la fiche</dd>
          <dt>Bande colorée</dt><dd>Cliquer un mouvement le met en évidence</dd>
          <dt>← →</dt><dd>Élément précédent ou suivant</dd>
          <dt>⇧ ← →</dt><dd>Mouvement précédent ou suivant</dd>
          <dt>↑ ↓</dt><dd>Feuilleter la pile de l’œuvre choisie</dd>
          <dt>+ − 0</dt><dd>Zoomer, dézoomer, tout voir</dd>
        </dl>
        <p>
          Les bordures suivent le mouvement de l’œuvre ; une bordure plus fine indique un mouvement repris de l’artiste.
          Les dates des mouvements sont indicatives.
          {#if undated}{undated} {undated > 1 ? 'œuvres sans datation n’apparaissent' : 'œuvre sans datation n’apparaît'} pas sur la frise.{/if}
        </p>
        <button type="button" onclick={() => { help = false; }}>Fermer</button>
      </aside>
    {/if}

    {#if !data}
      <div class="timeline-loading" role="status">
        {#if failure}
          <p>{failure}</p>
          <p><a href="/oeuvres">Parcourir les œuvres</a> · <a href="/personnalites">Les personnalités</a></p>
        {:else}
          <span class="timeline-spinner" aria-hidden="true"></span>
          <p>Préparation de la frise…</p>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .timeline-app {
    position: relative;
    display: grid;
    height: 100%;
    min-height: 0;
    grid-template-rows: auto minmax(0, 1fr);
    background: var(--bg);
    color: var(--text);
    font-family: var(--type-ui);
  }

  .timeline-bar {
    position: relative;
    z-index: 6;
    display: grid;
    align-items: center;
    gap: .75rem 1.25rem;
    padding: .55rem clamp(.75rem, 2vw, 1.5rem);
    border-bottom: 1px solid var(--border);
    background: color-mix(in oklab, var(--bg-secondary) 55%, var(--bg));
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  }

  .timeline-title {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: .75rem;
  }

  .timeline-title p {
    color: var(--text-subtle);
    font-size: .64rem;
    font-weight: 700;
    letter-spacing: .14em;
    text-transform: uppercase;
  }

  .timeline-title h1 {
    overflow: hidden;
    font-family: var(--type-display);
    font-size: 1.45rem;
    font-weight: 600;
    line-height: 1.05;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .timeline-back,
  .timeline-icon {
    display: grid;
    width: 2.25rem;
    height: 2.25rem;
    flex: none;
    place-items: center;
    border: 1px solid var(--border);
    border-radius: 8px;
    color: var(--text-muted);
    font-size: 1rem;
    font-weight: 700;
    text-decoration: none;
    transition: color 140ms ease, border-color 140ms ease, background 140ms ease;
  }

  .timeline-back:hover,
  .timeline-icon:hover,
  .timeline-icon.is-active {
    border-color: var(--accent);
    color: var(--accent);
  }

  .timeline-icon svg {
    width: 1.1rem;
    height: 1.1rem;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 1.8;
  }

  .timeline-views {
    display: flex;
    padding: 3px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--bg);
  }

  .timeline-views button {
    display: flex;
    align-items: baseline;
    gap: .4rem;
    padding: .42rem .95rem;
    border-radius: 7px;
    color: var(--text-muted);
    font-size: .86rem;
    font-weight: 600;
    transition: background 160ms ease, color 160ms ease, box-shadow 160ms ease;
  }

  .timeline-views button:hover { color: var(--text); }

  .timeline-views button.is-active {
    background: var(--card);
    box-shadow: 0 1px 3px rgb(40 28 16 / .18), 0 0 0 1px var(--border);
    color: var(--text);
  }

  .timeline-views small {
    color: var(--text-subtle);
    font-size: .7rem;
    font-variant-numeric: tabular-nums;
  }

  .timeline-tools {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: flex-end;
    gap: .45rem;
  }

  .timeline-search {
    position: relative;
    width: min(100%, 17rem);
  }

  .timeline-search svg {
    position: absolute;
    top: 50%;
    left: .65rem;
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: var(--text-subtle);
    stroke-linecap: round;
    stroke-width: 2;
    transform: translateY(-50%);
    pointer-events: none;
  }

  .timeline-search input {
    width: 100%;
    height: 2.25rem;
    padding: 0 .75rem 0 2.1rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
    font-size: .88rem;
  }

  .timeline-search input:focus {
    border-color: var(--accent);
    outline: 2px solid color-mix(in oklab, var(--accent) 25%, transparent);
  }

  .timeline-results {
    position: absolute;
    z-index: 10;
    top: calc(100% + .35rem);
    right: 0;
    overflow: auto;
    width: min(24rem, 90vw);
    max-height: min(26rem, 70vh);
    padding: .3rem;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--card);
    box-shadow: 0 18px 40px -20px rgb(30 20 10 / .5);
  }

  .timeline-results button {
    display: flex;
    width: 100%;
    align-items: center;
    gap: .65rem;
    padding: .4rem .5rem;
    border-radius: 7px;
    text-align: left;
  }

  .timeline-results button.is-active { background: var(--bg-secondary); }

  .timeline-results img,
  .timeline-swatch {
    width: 2.4rem;
    height: 2.4rem;
    flex: none;
    border-radius: 4px;
    object-fit: cover;
  }

  .timeline-results img.is-round { border-radius: 999px; }

  .timeline-swatch {
    border: 1px solid var(--chip);
    border-left-width: 8px;
    background: color-mix(in oklab, var(--chip) 18%, var(--card));
  }

  .timeline-results strong {
    display: block;
    overflow: hidden;
    font-size: .88rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .timeline-results small {
    display: block;
    overflow: hidden;
    color: var(--text-muted);
    font-size: .74rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .timeline-results span { min-width: 0; }

  .timeline-body {
    position: relative;
    min-height: 0;
  }

  .timeline-stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
    cursor: grab;
    outline: none;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }

  .timeline-stage:active { cursor: grabbing; }

  .timeline-stage canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .timeline-text { pointer-events: none; }

  .timeline-controls {
    position: absolute;
    z-index: 4;
    top: .7rem;
    left: .75rem;
    display: flex;
    align-items: center;
    gap: .45rem;
    pointer-events: none;
  }

  .timeline-group {
    display: flex;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: color-mix(in oklab, var(--card) 88%, transparent);
    box-shadow: 0 4px 14px -10px rgb(30 20 10 / .5);
    pointer-events: auto;
    backdrop-filter: blur(6px);
  }

  .timeline-group button {
    min-width: 2.1rem;
    height: 2.1rem;
    padding: 0 .55rem;
    color: var(--text-muted);
    font-size: 1.05rem;
    font-weight: 600;
    transition: background 140ms ease, color 140ms ease;
  }

  .timeline-group button + button { border-left: 1px solid var(--border); }

  .timeline-group button:hover {
    background: var(--bg-secondary);
    color: var(--accent);
  }

  .timeline-group .timeline-all {
    font-size: .76rem;
    letter-spacing: .03em;
  }

  .timeline-range {
    padding: .25rem .5rem;
    border-radius: 6px;
    background: color-mix(in oklab, var(--bg) 80%, transparent);
    color: var(--text-muted);
    font-size: .8rem;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .timeline-focus {
    display: flex;
    pointer-events: auto;
    align-items: center;
    gap: .5rem;
    padding: .25rem .3rem .25rem .7rem;
    border: 1px solid var(--chip);
    border-left-width: 5px;
    border-radius: 8px;
    background: color-mix(in oklab, var(--card) 92%, transparent);
    box-shadow: 0 4px 14px -10px rgb(30 20 10 / .5);
    font-size: .84rem;
  }

  .timeline-focus span {
    color: var(--text-subtle);
    font-size: .66rem;
    font-weight: 700;
    letter-spacing: .1em;
    text-transform: uppercase;
  }

  .timeline-focus button {
    display: grid;
    width: 1.7rem;
    height: 1.7rem;
    place-items: center;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 1.1rem;
  }

  .timeline-focus button:hover {
    background: var(--bg-secondary);
    color: var(--accent);
  }

  .timeline-tip {
    position: absolute;
    z-index: 6;
    top: 0;
    left: 0;
    pointer-events: none;
    animation: tip-in 90ms ease-out;
  }

  @keyframes tip-in {
    from { opacity: 0; }
  }

  .timeline-panel {
    position: absolute;
    z-index: 5;
    top: .7rem;
    right: .75rem;
    animation: panel-in 180ms ease-out;
  }

  @keyframes panel-in {
    from { opacity: 0; transform: translateX(10px); }
  }

  .timeline-panel.is-sheet {
    top: auto;
    right: .5rem;
    bottom: .5rem;
    left: .5rem;
    animation-name: sheet-in;
  }

  .timeline-panel.is-sheet :global(.info-card) { max-height: inherit; }

  @keyframes sheet-in {
    from { opacity: 0; transform: translateY(12px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .timeline-tip, .timeline-panel { animation: none; }
  }

  .timeline-help {
    position: absolute;
    z-index: 7;
    top: .6rem;
    right: .75rem;
    width: min(25rem, calc(100% - 1.5rem));
    max-height: calc(100% - 1.2rem);
    overflow: auto;
    padding: 1rem 1.1rem;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--card);
    box-shadow: 0 18px 44px -20px rgb(30 20 10 / .5);
  }

  .timeline-help h2 {
    font-family: var(--type-display);
    font-size: 1.35rem;
  }

  .timeline-help dl {
    display: grid;
    gap: .35rem .8rem;
    margin-top: .6rem;
    grid-template-columns: max-content 1fr;
    font-size: .84rem;
  }

  .timeline-help dt { font-weight: 700; }
  .timeline-help dd { color: var(--text-muted); }

  .timeline-help p {
    margin-top: .8rem;
    color: var(--text-muted);
    font-size: .8rem;
    line-height: 1.45;
  }

  .timeline-help button {
    margin-top: .8rem;
    padding: .35rem .8rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: .8rem;
    font-weight: 600;
  }

  .timeline-loading {
    position: absolute;
    inset: 0;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: .8rem;
    color: var(--text-muted);
  }

  .timeline-loading a { color: var(--accent); }

  .timeline-spinner {
    width: 2rem;
    height: 2rem;
    border: 2px solid var(--border);
    border-top-color: var(--gold);
    border-radius: 999px;
    animation: spin 900ms linear infinite;
  }

  @keyframes spin { to { transform: rotate(1turn); } }

  @media (max-width: 1100px) {
    .timeline-bar { grid-template-columns: minmax(0, 1fr) auto; }
    .timeline-views { grid-row: 2; grid-column: 1 / -1; justify-self: center; }
  }

  @media (max-width: 760px) {
    .timeline-bar { gap: .5rem; padding: .45rem .6rem; }
    .timeline-title p { display: none; }
    .timeline-title h1 { font-size: 1.2rem; }
    .timeline-search { width: 2.25rem; }
    .timeline-search:focus-within { position: absolute; z-index: 3; right: 0; left: 0; width: auto; }
    .timeline-search input { padding-right: 0; }
    .timeline-search:not(:focus-within) input { color: transparent; }
    .timeline-search:not(:focus-within) input::placeholder { color: transparent; }
    .timeline-views { width: 100%; }
    .timeline-views button { flex: 1; justify-content: center; padding: .4rem .5rem; }
    .timeline-views small { display: none; }
    .timeline-controls { top: .5rem; right: .5rem; left: .5rem; flex-wrap: wrap; gap: .3rem; }
    .timeline-range { display: none; }
  }
</style>

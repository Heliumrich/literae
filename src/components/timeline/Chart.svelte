<script lang="ts">
  import { onDestroy } from 'svelte';
  import LinearStack from './LinearStack.svelte';
  import { gestures } from '../../lib/timeline/gestures';
  import { eras, movements, periods } from '../../lib/timeline/movements';
  import { clampWindow, groupYears, intervals, label, span, yearLabel, type Mode, type Placed, type WindowYears } from '../../lib/timeline/model';

  let { mode, range, domain, visible, filtered, current, move, select, inspect }: {
    mode: Mode; range: WindowYears; domain: WindowYears;
    visible: Placed[]; filtered: Placed[]; current?: Placed;
    move: (range: WindowYears) => void; select: (item: Placed) => void;
    inspect: (group: WindowYears) => void;
  } = $props();

  let linear = $state(true);
  let width = $state(0);
  let locked = false;
  let previewTimer: ReturnType<typeof setTimeout>;
  onDestroy(() => clearTimeout(previewTimer));

  // A brief dwell lets the pointer cross neighbouring cards on the way to the notice.
  function hover(event: PointerEvent, item: Placed) {
    if (locked || event.pointerType !== 'mouse' || event.buttons) return;
    clearTimeout(previewTimer);
    const target = event.currentTarget as HTMLButtonElement;
    previewTimer = setTimeout(() => {
      if (target.isConnected && target.matches(':hover')) select(item);
    }, 90);
  }

  function lock(item: Placed) {
    clearTimeout(previewTimer);
    select(item);
    locked = true;
  }

  let capacity = $derived(Math.max(2, Math.floor(width / (width < 500 ? 76 : 89))));
  let groups = $derived(intervals(visible, range, capacity));
  let compact = $derived(width / span(range) < .88);
  let tracks = $derived(compact
    ? [...eras.map(era => ({ ...era, lane: 0 })), ...periods.filter(period => period.lane === 1)]
    : periods);
  let marker = $derived(current && {
    start: Math.max(range.from, current.life?.[0] ?? current.year),
    end: Math.min(range.to, current.life?.[1] ?? current.year),
  });
  let histogram = $derived(groupYears(filtered, domain, Math.max(1, Math.floor(width / 6))));
  let peak = $derived(Math.max(1, ...histogram.map(bar => bar.items.length)));
  let centre = $derived(Math.round((range.from + range.to) / 2));
  let bands = $derived(tracks.flatMap(period => {
    const from = Math.max(period.start, range.from);
    const to = Math.min(period.end, range.to + 1);
    const pixels = (to - from) * width / span(range);
    if (pixels < 40 || (period.lane === 2 && to - from < span(range) * .25)) return [];
    const shortName = period.end === Infinity
      ? (pixels > 60 ? 'Dès ' + period.start : period.start + '+')
      : period.name.replace(/^Art /, '').replace(/^./, letter => letter.toUpperCase());
    const text = pixels >= period.name.length * 5.6 + 7 ? period.name : shortName;
    return [{
      ...period, text, left: (from - range.from) / span(range), size: (to - from) / span(range),
    }];
  }));

  function focusPeriod(start: number, end: number) {
    move({ from: Math.max(start, domain.from), to: Math.min(end - 1, domain.to) });
  }

  function seek(year: number) {
    const size = span(range) === span(domain) ? Math.min(span(domain), 100) : span(range);
    move(clampWindow(domain, year - Math.floor(size / 2), size));
  }

  // Two editorial examples per column. At close zoom, give spare space to contemporaries.
  function examples(items: Placed[], limit: number) {
    const shown = items.slice(0, limit);
    if (shown[0]?.artist && shown[1]?.artist === shown[0].artist && limit === 2) {
      shown[1] = items.find(item => item.artist !== shown[0].artist) ?? shown[1];
    }
    if (current && items.includes(current) && !shown.includes(current)) shown[shown.length - 1] = current;
    return shown.sort((a, b) => a.year - b.year);
  }
</script>

<div class="chart">
  <div class="display">
    <div role="group" aria-label="Disposition">
      <button aria-pressed={linear} onclick={() => linear = true}>Frise linéaire</button>
      <button aria-pressed={!linear} onclick={() => linear = false}>Par périodes</button>
    </div>
    <span>{visible.length} {mode === 'works' ? 'œuvre' : 'artiste'}{visible.length > 1 ? 's' : ''}</span>
  </div>
  <div class="surface" class:linear bind:clientWidth={width} use:gestures={{ domain, range, move }}
    onpointerleave={() => locked = false} role="group" aria-label="Explorer les périodes">
    <div class="bands" class:extra={bands.some(band => band.lane === 2)}>
      {#each bands as band}
        {@const name = band.name + ' · ' + band.start + '–' + (band.end === Infinity ? 'aujourd’hui' : band.end)}
        <button data-tone={band.tone} title={name} aria-label={name}
          style:left={band.left * 100 + '%'} style:width={band.size * 100 + '%'} style:top={band.lane * 2.1 + 'rem'}
          onclick={() => focusPeriod(band.start, band.end)}>
          {band.text}
        </button>
      {/each}
    </div>
    <div class="axis">
      {#if marker}
        <div style:left={100 * (marker.start - range.from) / span(range) + '%'}
          style:width={100 * (marker.end - marker.start + 1) / span(range) + '%'}></div>
      {/if}
    </div>
    {#if linear}
      <LinearStack {width} {range} {visible} {current} {select} {hover} {lock} />
    {:else}
      <div class="columns" style:grid-template-columns={groups.map(group => `minmax(0, ${span(group)}fr)`).join(' ')}>
        {#each groups as group}
          {@const slots = Math.max(1, Math.floor(capacity * span(group) / span(range)))}
          <div class="column">
            <button class="interval" disabled={!group.items.length}
              aria-label={`Explorer ${label(group)} · ${group.items.length} ${mode === 'works' ? 'œuvres' : 'artistes'}`}
              onclick={() => inspect(group)}>
              <span>{group.from}{#if group.from !== group.to}<span class="end">–{group.to}</span>{/if}</span>
              <small>{group.items.length || '–'}{#if group.items.length && span(group) > 1} <span aria-hidden="true">＋</span>{/if}</small>
            </button>
            <div class="examples" style:grid-template-columns={`repeat(${slots}, minmax(0, 1fr))`}>
              {#each examples(group.items, slots * 2) as item (item.slug)}
                <button class="sample" class:person={mode === 'artists'} class:active={item === current}
                  data-tone={movements.find(m => m.name === item.movements[0])?.tone}
                  aria-label={item.title + ' · ' + item.date} aria-pressed={item === current}
                  onpointerenter={event => hover(event, item)}
                  onfocus={() => select(item)}
                  onclick={() => lock(item)}>
                  {#if item.image}
                    <img src={item.image} draggable="false" alt="" decoding="async" />
                  {:else}
                    <span class="initial" aria-hidden="true">{item.title[0]}</span>
                  {/if}
                  <span class="caption">{mode === 'works' ? yearLabel(item) : item.title}</span>
                </button>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {/if}
    {#if !visible.length}<p class="empty">Aucun repère dans cet intervalle</p>{/if}
  </div>
  <div class="overview">
    <div class="overview-label"><span>{domain.from}</span><span>Répartition des {mode === 'works' ? 'œuvres' : 'artistes'}</span><span>{domain.to}</span></div>
    <div class="histogram">
      {#each histogram as bar}
        <i class:lit={bar.to >= range.from && bar.from <= range.to} style:height={100 * Math.sqrt(bar.items.length / peak) + '%'}></i>
      {/each}
      <div class="window" style:left={100 * (range.from - domain.from) / span(domain) + '%'}
        style:width={100 * span(range) / span(domain) + '%'}></div>
      <input type="range" aria-label="Se déplacer dans le temps" aria-valuetext={label(range)}
        min={domain.from} max={domain.to} value={centre} oninput={event => seek(event.currentTarget.valueAsNumber)} />
    </div>
  </div>
</div>

<style>
  .chart { min-width: 0; padding: 1.1rem; background: color-mix(in srgb, var(--bg) 65%, var(--card)); }
  .display, .display > div { display: flex; align-items: center; }
  .display { justify-content: space-between; margin-bottom: .7rem; color: var(--text-muted); font-size: .9rem; }
  .display > div { gap: 1rem; }
  .display button { padding-block: .4rem; border-bottom: 2px solid transparent; }
  .display button[aria-pressed=true] { color: var(--accent); border-color: currentColor; font-weight: 600; }
  .linear { --gutter: 52px; margin-inline: var(--gutter); }
  .surface { position: relative; touch-action: pan-y; user-select: none; cursor: grab; }
  .surface:active { cursor: grabbing; }
  .surface :global([data-tone=sage]) { --tone: var(--sage); }
  .surface :global([data-tone=slate]) { --tone: var(--slate); }
  .surface :global([data-tone=ochre]) { --tone: var(--ochre); }
  .surface :global([data-tone=wine]) { --tone: var(--wine); }
  .bands { position: relative; height: 4.2rem; }
  .bands.extra { height: 6.3rem; }
  .bands button { position: absolute; height: calc(2.1rem - 3px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: .8rem; background: color-mix(in srgb, var(--tone) 15%, transparent);
    border-left: 2px solid var(--tone); }
  .bands button:hover { background: color-mix(in srgb, var(--tone) 30%, transparent); }
  .axis { position: relative; height: 1px; margin-top: .75rem; background: var(--gold); }
  .axis div { position: absolute; top: -2px; min-width: 3px; height: 5px; background: var(--accent); }
  .axis div::before, .axis div::after { content: ""; position: absolute; top: -2px; width: 3px; height: 9px; background: var(--accent); }
  .axis div::after { right: 0; }
  .columns { display: grid; min-height: 19rem; }
  .column { container-type: inline-size; min-width: 0; border-left: 1px solid var(--border); }
  .column:last-child { border-right: 1px solid var(--border); }
  .interval { display: flex; flex-direction: column; align-items: center; width: 100%; padding-block: .45rem; }
  .interval > span { font-size: .89rem; font-weight: 600; }
  @container (max-width: 74px) { .end { display: none; } }
  .interval small { color: var(--text-muted); font-size: .86rem; }
  .interval:hover:enabled { background: var(--bg-secondary); }
  .examples { display: grid; gap: .5rem .25rem; padding-inline: .35rem; }
  .sample { min-width: 0; width: 100%; display: flex; flex-direction: column; align-items: center; gap: .22rem; }
  .sample img, .initial { display: grid; place-items: center; width: min(100%, 6.5rem); height: 6rem; padding: 2px;
    object-fit: cover; background: var(--bg-secondary); border: 2px solid var(--tone, var(--border)); pointer-events: none; }
  .sample.active img, .sample.active .initial { outline: 2px solid var(--text); outline-offset: 1px; }
  .person img, .initial { width: min(100%, 4.6rem); height: auto; aspect-ratio: 1; border-radius: 50%; }
  .initial { font: 2rem var(--type-display); color: var(--text-muted); }
  .caption { width: 100%; font-size: .82rem; color: var(--text-muted); line-height: 1.2; display: -webkit-box;
    -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .active .caption { font-weight: 600; color: var(--text); }
  .empty { position: absolute; top: 62%; width: 100%; text-align: center; background: var(--bg); }
  .overview { margin-top: 1rem; }
  .overview-label { display: flex; justify-content: space-between; color: var(--text-muted); font-size: .85rem; margin-bottom: .4rem; }
  .histogram { position: relative; height: 2.9rem; display: flex; align-items: end; gap: 1px; background: var(--bg-secondary); }
  .histogram i { flex: 1; background: var(--border); }
  .histogram .lit { background: var(--gold); }
  .window { position: absolute; inset-block: 0; min-width: 2px; outline: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 6%, transparent); }
  input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: ew-resize; }
  .histogram:focus-within { outline: 2px solid var(--accent); outline-offset: 3px; }
  @media (max-width: 900px) {
    .display { font-size: .84rem; margin-bottom: .4rem; }
    .linear { --gutter: 40px; }
    .chart { display: contents; }
    .display { margin: .45rem .7rem .3rem; }
    .surface:not(.linear) { margin-inline: .5rem; }
    .columns { min-height: 15rem; }
    .sample img { height: 4.25rem; }
    .person img, .initial { width: min(100%, 3.2rem); height: auto; }
    .overview { order: 1; margin: 0 .8rem .8rem; }
    .histogram { height: 2.2rem; }
    .bands button { font-size: .77rem; }

    .interval { padding-block: .2rem; }
  }
</style>

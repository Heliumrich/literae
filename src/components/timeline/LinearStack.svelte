<script lang="ts">
  import { untrack } from 'svelte';
  import { movements } from '../../lib/timeline/movements';
  import { position, stackRows, ticks } from '../../lib/timeline/stack';
  import { yearLabel, type Placed, type WindowYears } from '../../lib/timeline/model';

  let { range, visible, current, select, width, hover, lock }: {
    range: WindowYears; visible: Placed[]; current?: Placed; width: number;
    select: (item: Placed) => void; hover: (event: PointerEvent, item: Placed) => void;
    lock: (item: Placed) => void;
  } = $props();

  let scroller = $state<HTMLDivElement>();
  let scroll = $state(0);
  let height = $state(300);
  let small = $derived(width < 540);
  let spacing = $derived(small ? 72 : 96);
  let stride = $derived(small ? 44 : 50);
  let margin = $derived(small ? 34 : 40);
  let years = $derived(ticks(range, width));
  let rows = $derived(stackRows(visible, range, width, spacing));
  let first = $derived(Math.max(0, Math.floor(scroll / stride) - 1));
  let last = $derived(Math.ceil((scroll + height) / stride) + 1);

  // Only mount the layers around the viewport, even for hundreds of works in one year.
  let cards = $derived(rows.slice(first, last).flat());
  $effect(() => {
    const node = scroller;
    const item = current;
    const layers = rows;
    if (!node) return;
    const index = item ? layers.findIndex(layer => layer.some(card => card.item === item)) : -1;
    const top = Math.max(0, index) * stride + margin;
    const bottom = top + stride;
    const offset = untrack(() => scroll);
    if (bottom <= offset || top >= offset + height) {
      node.scrollTop = Math.max(0, (top + bottom - height) / 2);
    }
  });

  function turn(direction: number) {
    scroller?.scrollBy({ top: direction * stride * 3 });
  }
</script>

<div class="scale" aria-hidden="true">
  {#each years as year}
    <span style:left={position(year, range) * 100 + '%'}>{year}</span>
  {/each}
</div>
<div class="frame">
  {#each years as year}
    <i style:left={position(year, range) * 100 + '%'}></i>
  {/each}
  {#if current}
    <i class="guide" style:left={position(current.year, range) * 100 + '%'}></i>
  {/if}
  <!-- Keep the scroll pane reachable with Page Up/Down even when rows are virtualized. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="stack" data-stack bind:this={scroller} bind:clientHeight={height}
    onscroll={event => scroll = event.currentTarget.scrollTop}
    tabindex="0" role="region" aria-label="Pile chronologique, défilement vertical">
    <div class="layers" style:height={rows.length * stride + 2 * margin + 'px'}>
      {#each cards as { item, x, row } (item.slug)}
        {@const person = item.count !== undefined}
        <button class="layer" class:person class:active={item === current}
          data-tone={movements.find(m => m.name === item.movements[0])?.tone}
          style:left={x + 'px'} style:top={row * stride + margin + 'px'}
          style:width={spacing - 6 + 'px'} style:height={stride + 'px'}
          aria-pressed={item === current} aria-label={item.title + ' · ' + item.date}
          onpointerenter={event => hover(event, item)}
          onfocus={() => select(item)}
          onclick={() => lock(item)}>
          <span class="sheet">
            {#if item.image}
              <img src={item.image} draggable="false" alt="" decoding="async" />
            {:else}
              <span class="monogram">{item.title[0]}</span>
            {/if}
          </span>
          <span class="caption">{person ? item.title : yearLabel(item)}</span>
        </button>
      {/each}
    </div>
  </div>
</div>
{#if rows.length * stride + 2 * margin > height}
  <div class="turn">
    <button aria-label="Remonter la pile" disabled={scroll < 1} onclick={() => turn(-1)}>↑</button>
    <span>Couches {1 + Math.max(0, Math.floor((scroll - margin) / stride))}–{Math.min(rows.length, Math.ceil((scroll + height - margin) / stride))} / {rows.length}</span>
    <button aria-label="Descendre la pile" disabled={scroll + height >= rows.length * stride + 2 * margin - 1}
      onclick={() => turn(1)}>↓</button>
  </div>
{/if}

<style>
  .scale, .frame { position: relative; }
  .scale { height: 2rem; font-weight: 600; font-size: .88rem; }
  .scale span { position: absolute; top: .4rem; transform: translateX(-50%); }
  .frame i { position: absolute; inset-block: 0; width: 1px; background: var(--border); }
  .frame .guide { background: var(--accent); opacity: .55; }
  .stack {
    margin-inline: calc(-1 * var(--gutter));
    padding-inline: var(--gutter);
    height: clamp(16rem, 34svh, 23rem);
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin;
    scrollbar-color: var(--gold) transparent;
    overflow-anchor: none;
  }
  .layers { position: relative; }
  .layer {
    position: absolute;
    display: grid;
    place-items: center;
    transform: translateX(-50%);
    font-size: .76rem;
    line-height: 1.1;
  }
  .sheet {
    position: absolute;
    width: 90%;
    height: 5.8rem;
    padding: 3px;
    pointer-events: none;
    border: 2px solid var(--tone, var(--border));
    background: var(--card);
    box-shadow: 0 7px 9px -2px #21170e66;
    transform: perspective(240px) rotateX(58deg);
    transition: transform .2s ease-out, box-shadow .2s;
  }
  .sheet img, .monogram { width: 100%; height: 100%; object-fit: cover; }
  .person .sheet { border-radius: 50%; height: auto; aspect-ratio: 1; }
  .person img, .monogram { border-radius: 50%; }
  .monogram { display: grid; place-items: center; font: 2rem var(--type-display); background: var(--bg-secondary); }
  .caption {
    position: absolute;
    bottom: 1px;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 1px .3rem;
    background: var(--card);
    pointer-events: none;
    transition: transform .2s;
  }
  .layer.active, .layer:focus-visible { z-index: 1; }
  .active .sheet, .layer:focus-visible .sheet {
    transform: perspective(240px) rotateX(0deg) scale(1.12);
    box-shadow: 0 6px 22px #100d0880;
    outline: 1px solid var(--text);
  }
  .active:not(.person) .sheet img { object-fit: contain; }
  .active .caption { transform: translateY(2rem); color: var(--accent-fg); background: var(--accent); }
  .turn { display: flex; align-items: center; justify-content: center; gap: .5rem; color: var(--text-muted); font-size: .84rem; }
  .turn button { width: 44px; height: 40px; font-size: 1.2rem; }
  .turn button:hover:not(:disabled) { background: var(--bg-secondary); }
  .turn button:disabled { opacity: .3; }
  @media (max-width: 900px) {
    .stack { height: clamp(11rem, 26svh, 14rem); }
    .sheet { height: 5rem; }
    .active .caption { transform: translateY(1.7rem); }
  }
</style>

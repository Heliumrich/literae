<script lang="ts">
  import type { TimelineCatalogue } from '../../lib/timeline/catalogue';
  import type { HoverState } from '../../lib/timeline/engine';
  import { FAMILY_BY_ID, MOVEMENT_BY_ID, movementColor, rgbCss } from '../../lib/timeline/movements';

  /** Short label that follows the pointer. It never takes the pointer: the details are in the panel. */
  let { data, theme, hover }: { data: TimelineCatalogue; theme: 'light' | 'dark'; hover: NonNullable<HoverState> } = $props();

  const target = $derived(hover.target);
  const work = $derived(target.kind === 'work' ? data.works[target.index] : null);
  const artist = $derived(target.kind === 'artist' ? data.artists[target.index] : null);
  const movement = $derived(target.kind === 'movement' ? MOVEMENT_BY_ID.get(target.id) ?? null : null);
  const primary = $derived(MOVEMENT_BY_ID.get((work?.movements ?? artist?.movements ?? [])[0] ?? '') ?? null);
  const until = (end: number) => (end >= 2026 ? 'aujourd’hui' : String(end));
  const hint = $derived(
    hover.hint === 'open' ? 'Cliquer pour agrandir'
      : hover.hint === 'focus' ? 'Cliquer pour mettre en évidence'
        : hover.hint === 'unfocus' ? 'Cliquer pour retirer la mise en évidence' : '',
  );
</script>

<div class="tip">
  {#if work}
    <strong>{work.title}</strong>
    <span>{[work.artistName, work.date].filter(Boolean).join(' · ')}</span>
  {:else if artist}
    <strong>{artist.name}</strong>
    <span>{artist.life}{#if artist.works} · {artist.works} {artist.works > 1 ? 'œuvres' : 'œuvre'}{/if}</span>
  {:else if movement}
    <strong>{movement.label}</strong>
    <span>{movement.start} – {until(movement.end)} · {FAMILY_BY_ID.get(movement.family)?.label}</span>
  {/if}
  {#if primary && !movement}
    <span class="tip-movement" style:--chip={rgbCss(movementColor(primary.id, theme))}>{primary.label}</span>
  {/if}
  {#if hint}<em>{hint}</em>{/if}
</div>

<style>
  .tip {
    display: grid;
    gap: .12rem;
    max-width: 17rem;
    padding: .45rem .65rem .5rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: color-mix(in oklab, var(--card) 95%, transparent);
    box-shadow: 0 10px 26px -14px rgb(30 20 10 / .55);
    color: var(--text);
    font-family: var(--type-ui);
    font-size: .78rem;
    line-height: 1.3;
  }

  :global([data-theme="dark"]) .tip { box-shadow: 0 10px 26px -12px rgb(0 0 0 / .85); }

  strong {
    display: -webkit-box;
    overflow: hidden;
    font-family: var(--type-display);
    font-size: 1.02rem;
    font-weight: 600;
    line-height: 1.12;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  span { color: var(--text-muted); }

  .tip-movement {
    display: flex;
    align-items: center;
    gap: .35rem;
    margin-top: .1rem;
    color: var(--text);
    font-size: .72rem;
    font-weight: 600;
  }

  .tip-movement::before {
    width: .55rem;
    height: .55rem;
    flex: none;
    border-radius: 2px;
    background: var(--chip);
    content: "";
  }

  em {
    margin-top: .15rem;
    color: var(--text-subtle);
    font-size: .7rem;
    font-style: normal;
  }
</style>

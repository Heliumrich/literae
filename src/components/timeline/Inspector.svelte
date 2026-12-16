<script lang="ts">
  import { href, lightbox, type Placed, type Mode } from '../../lib/timeline/model';

  let { current, mode, step, cursor, total, reset }: {
    current?: Placed; mode: Mode; step: (direction: number) => void;
    cursor: number; total: number; reset: () => void;
  } = $props();

  let work = $derived(mode === 'works');
  let media = $derived(current && work ? lightbox(current) : undefined);
</script>

<aside aria-label="Fiche sélectionnée">
  {#if current}
    <div class="steps">
      <button aria-label={work ? 'Œuvre précédente' : 'Artiste précédent'} disabled={cursor <= 0} onclick={() => step(-1)}>←</button>
      <span>{cursor + 1} / {total}</span>
      <button aria-label={work ? 'Œuvre suivante' : 'Artiste suivant'} disabled={cursor >= total - 1} onclick={() => step(1)}>→</button>
    </div>
    <div class="details">
      {#if media}
        <button class="preview" aria-label="Agrandir l’œuvre" data-lightbox
          data-alt={media.alt} data-href={media.href} data-dzi={media.dzi} data-preview={media.preview}
          data-epic={String(!!media.epic)}>
          <img src={current.image} alt="" />
          <span aria-hidden="true">⤢</span>
        </button>
      {:else if current.image}
        <a class="preview portrait" href={href(current)} aria-label={current.title}>
          <img src={current.image} alt="" />
        </a>
      {/if}
      <div class="copy">
        <p class="date">{current.date}</p>
        <h2>{current.title}</h2>
        {#if current.artist}<p>{current.artist}</p>{/if}
        {#if current.count !== undefined}
          <p>{current.count} œuvre{current.count > 1 ? 's' : ''} dans la galerie</p>
        {/if}
        {#if current.movements.length}
          <p class="movement">
            {current.movements.join(' · ')}
            {current.inherited ? ' (d’après l’artiste)' : ''}
          </p>
        {/if}
        {#if current.description}<p class="description">{current.description}</p>{/if}
        <a class="editorial-link" href={href(current)}>{work ? 'Lire la notice' : 'Lire la biographie'} →</a>
      </div>
    </div>
  {:else}
    <p>Aucun résultat sur cette période.</p>
    <button class="editorial-link" onclick={reset}>Tout voir</button>
  {/if}
</aside>

<style>
  aside { min-width: 0; padding: .65rem 1.25rem 1.25rem; border-left: 1px solid var(--border); }
  .steps { display: flex; align-items: center; justify-content: space-between; margin-bottom: .6rem; color: var(--text-muted); }
  .steps button { width: 44px; height: 44px; font-size: 1.2rem; }
  button:disabled { opacity: .3; }
  button:hover:not(:disabled) { color: var(--accent); background: var(--bg-secondary); }
  .preview { position: relative; display: block; height: 11rem; width: 100%; background: var(--bg-secondary); }
  button.preview { cursor: zoom-in; }
  .preview img { width: 100%; height: 100%; object-fit: contain; }
  .preview span { position: absolute; right: .3rem; bottom: .3rem; width: 1.8rem; font-size: 1.25rem; color: white; background: #191612bb; }
  .copy { margin-top: 1rem; overflow-wrap: anywhere; }
  .date { font-weight: 600; color: color-mix(in srgb, var(--accent) 80%, var(--text)); }
  h2 { margin: .4rem 0; font-size: 1.75rem; line-height: 1.04; }
  .description { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin-top: .6rem; font-family: var(--type-body); }
  .movement { color: var(--text-muted); font-size: .875rem; margin-top: .35rem; }
  .editorial-link { margin-top: .9rem; min-height: 2rem; }
  @media (max-width: 900px) {
    aside { border: 0; border-block: 1px solid var(--border); padding: 0 .85rem .85rem; background: var(--card); margin-bottom: .7rem; }
    .steps { margin: 0; }
    .details { display: flex; align-items: start; gap: .85rem; }
    .preview { flex: 0 0 32%; height: 8rem; }
    .copy { margin-top: 0; font-size: .9rem; }
    h2 { font-size: 1.37rem; margin-block: .25rem; }
    .editorial-link { margin-top: .4rem; font-size: .72rem; }
    .description { -webkit-line-clamp: 3; }
  }
</style>

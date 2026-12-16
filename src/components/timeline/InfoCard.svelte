<script lang="ts">
  import type { TimelineCatalogue } from '../../lib/timeline/catalogue';
  import type { Target } from '../../lib/timeline/engine';
  import { thumbUrl } from '../../lib/timeline/engine';
  import { FAMILY_BY_ID, MOVEMENT_BY_ID, movementColor, rgbCss } from '../../lib/timeline/movements';

  type Props = {
    data: TimelineCatalogue;
    target: Target;
    pinned: boolean;
    theme: 'light' | 'dark';
    counts: Map<string, { works: number; artists: number }>;
    focused: boolean;
    onopen: (target: Target) => void;
    onfocus: (target: Target, view: 'works' | 'artists') => void;
    onclose: () => void;
  };

  let { data, target, pinned, theme, counts, focused, onopen, onfocus, onclose }: Props = $props();

  const work = $derived(target.kind === 'work' ? data.works[target.index] : null);
  const artist = $derived(target.kind === 'artist' ? data.artists[target.index] : null);
  const movement = $derived(target.kind === 'movement' ? MOVEMENT_BY_ID.get(target.id) ?? null : null);
  const chips = $derived((work?.movements ?? artist?.movements ?? []).map(id => MOVEMENT_BY_ID.get(id)).filter(item => item !== undefined));
  const color = (id: string) => rgbCss(movementColor(id, theme));
  const until = (end: number) => (end >= 2026 ? 'aujourd’hui' : String(end));
</script>

<article class="info-card" class:is-pinned={pinned} aria-live="polite">
  {#if pinned}
    <button type="button" class="info-close" aria-label="Fermer" onclick={onclose}>×</button>
  {/if}

  {#if work}
    <button type="button" class="info-image" onclick={() => onopen(target)} aria-label={`Agrandir ${work.title}`}>
      <img src={thumbUrl(work.key)} alt="" decoding="async" />
    </button>
    <div class="info-body">
      <h2>{work.title}</h2>
      {#if work.artistName}<p class="info-artist">{work.artistName}</p>{/if}
      <p class="info-meta"><span>{work.date || 'Date inconnue'}</span></p>
      {#if chips.length}
        <ul class="info-chips" aria-label="Mouvements">
          {#each chips as item (item.id)}
            <li style:--chip={color(item.id)}>{item.label}</li>
          {/each}
          {#if work.inherited}<li class="info-note">d’après l’artiste</li>{/if}
        </ul>
      {/if}
      <div class="info-actions">
        <button type="button" class="info-primary" onclick={() => onopen(target)}>Agrandir</button>
        <a href={`/oeuvres/${work.slug}`}>Notice <span aria-hidden="true">→</span></a>
      </div>
    </div>
  {:else if artist}
    <div class="info-body">
      <header class="info-person">
        {#if artist.photo}<img src={artist.photo} alt="" decoding="async" />{/if}
        <div>
          <h2>{artist.name}</h2>
          <p class="info-meta"><span>{artist.life}</span>{#if artist.works}<span>{artist.works} {artist.works > 1 ? 'œuvres' : 'œuvre'}</span>{/if}</p>
        </div>
      </header>
      {#if artist.estimated}
        <p class="info-hint">{artist.estimated === 'both' ? 'Dates estimées d’après les œuvres datées.' : 'Une date manque : la barre s’estompe du côté estimé.'}</p>
      {/if}
      {#if chips.length}
        <ul class="info-chips" aria-label="Mouvements">
          {#each chips as item (item.id)}
            <li style:--chip={color(item.id)}>{item.label}</li>
          {/each}
          {#if artist.inherited}<li class="info-note">d’après ses œuvres</li>{/if}
        </ul>
      {/if}
      {#if artist.description}<p class="info-text">{artist.description}</p>{/if}
      <div class="info-actions">
        {#if artist.works}
          <button type="button" class="info-primary" onclick={() => onfocus(target, 'works')}>Ses œuvres sur la frise</button>
        {/if}
        <a href={`/personnalites/${encodeURIComponent(artist.slug)}`}>Biographie <span aria-hidden="true">→</span></a>
      </div>
    </div>
  {:else if movement}
    {@const count = counts.get(movement.id)}
    <div class="info-body info-movement" style:--chip={color(movement.id)}>
      <p class="info-family">{FAMILY_BY_ID.get(movement.family)?.label}</p>
      <h2>{movement.label}</h2>
      <p class="info-meta"><span>{movement.start} – {until(movement.end)}</span><span>dates indicatives</span></p>
      <p class="info-text">{movement.description}</p>
      {#if movement.parent}
        <p class="info-hint">Fait partie de l’{MOVEMENT_BY_ID.get(movement.parent)?.label.replace(/^Art /, 'art ')}.</p>
      {/if}
      <p class="info-counts">
        {count?.works ?? 0} {count?.works === 1 ? 'œuvre' : 'œuvres'} · {count?.artists ?? 0} {count?.artists === 1 ? 'artiste' : 'artistes'}
      </p>
      <div class="info-actions">
        <button type="button" class="info-primary" disabled={!count?.works} onclick={() => onfocus(target, 'works')}>
          {focused ? 'Voir ses œuvres' : 'Mettre en évidence'}
        </button>
        <button type="button" disabled={!count?.artists} onclick={() => onfocus(target, 'artists')}>Ses artistes</button>
      </div>
    </div>
  {/if}
</article>

<style>
  .info-card {
    position: relative;
    overflow: hidden;
    width: 100%;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: color-mix(in oklab, var(--card) 94%, transparent);
    box-shadow: 0 18px 44px -20px rgb(30 20 10 / .45), 0 2px 6px -3px rgb(30 20 10 / .25);
    color: var(--text);
    backdrop-filter: blur(10px);
    font-family: var(--type-ui);
  }

  :global([data-theme="dark"]) .info-card {
    box-shadow: 0 18px 44px -18px rgb(0 0 0 / .85);
  }

  .info-close {
    position: absolute;
    z-index: 1;
    top: .35rem;
    right: .35rem;
    display: grid;
    width: 1.8rem;
    height: 1.8rem;
    place-items: center;
    border-radius: 999px;
    background: color-mix(in oklab, var(--card) 80%, transparent);
    color: var(--text-muted);
    font-size: 1.2rem;
    line-height: 1;
  }

  .info-close:hover { color: var(--accent); }

  .info-image {
    display: grid;
    overflow: hidden;
    width: 100%;
    height: 10rem;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    padding: .6rem;
    background: var(--bg-secondary);
    cursor: zoom-in;
  }

  .info-image img {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    box-shadow: 0 6px 18px -10px rgb(0 0 0 / .6);
  }

  .info-body { padding: .8rem .95rem .9rem; }

  h2 {
    font-family: var(--type-display);
    font-size: 1.35rem;
    font-weight: 600;
    line-height: 1.08;
  }

  .info-artist {
    margin-top: .4rem;
    color: var(--text);
    font-size: .9rem;
    font-weight: 600;
  }

  .info-artist + .info-meta { margin-top: .1rem; }

  .info-meta {
    display: flex;
    flex-wrap: wrap;
    gap: .2rem .7rem;
    margin-top: .35rem;
    color: var(--text-muted);
    font-size: .84rem;
  }

  .info-meta span + span::before {
    margin-right: .7rem;
    content: "·";
  }

  .info-chips {
    display: flex;
    flex-wrap: wrap;
    gap: .3rem;
    margin-top: .6rem;
  }

  .info-chips li {
    padding: .1rem .5rem .12rem;
    border: 1px solid var(--chip);
    border-left-width: 4px;
    border-radius: 4px;
    color: var(--text);
    font-size: .74rem;
    font-weight: 600;
  }

  .info-chips .info-note {
    border: 0;
    color: var(--text-subtle);
    font-style: italic;
    font-weight: 500;
  }

  .info-text {
    display: -webkit-box;
    overflow: hidden;
    margin-top: .6rem;
    color: var(--text-muted);
    font-family: var(--type-body);
    font-size: .93rem;
    line-height: 1.4;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 5;
    line-clamp: 5;
  }

  .info-hint {
    margin-top: .45rem;
    color: var(--text-subtle);
    font-size: .76rem;
  }

  .info-person {
    display: flex;
    align-items: center;
    gap: .75rem;
    padding-right: 1.4rem;
  }

  .info-person img {
    width: 3.4rem;
    height: 3.4rem;
    flex: none;
    border: 2px solid var(--border);
    border-radius: 999px;
    object-fit: cover;
  }

  .info-movement {
    border-top: 5px solid var(--chip);
  }

  .info-family {
    color: var(--text-subtle);
    font-size: .68rem;
    font-weight: 700;
    letter-spacing: .1em;
    text-transform: uppercase;
  }

  .info-movement h2 { margin-top: .2rem; }

  .info-counts {
    margin-top: .55rem;
    color: var(--text);
    font-size: .82rem;
    font-weight: 600;
  }

  .info-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .45rem;
    margin-top: .8rem;
  }

  .info-actions button,
  .info-actions a {
    display: inline-flex;
    min-height: 2.1rem;
    align-items: center;
    gap: .35rem;
    padding: .3rem .75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    color: var(--text);
    font-size: .8rem;
    font-weight: 600;
    text-decoration: none;
    transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
  }

  .info-actions .info-primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-fg);
  }

  .info-actions button:hover:not(:disabled),
  .info-actions a:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .info-actions .info-primary:hover:not(:disabled) {
    background: color-mix(in oklab, var(--accent) 86%, black);
    color: var(--accent-fg);
  }

  .info-actions button:disabled { opacity: .45; }
</style>

<script lang="ts">
  // TMDB's own logo, from its logos page, served from this app rather than from TMDB (§1.3).
  import tmdbLogo from "../assets/tmdb-logo.svg";

  /** TMDB's logo and notice, as its terms ask (§1.3, ADR 0001). */
  let { logoWidth }: { logoWidth: number } = $props();
</script>

<div class="attribution">
  <img src={tmdbLogo} alt="TMDB" width={logoWidth} />
  <p>
    This product uses the TMDB API but is not endorsed or certified by TMDB.
  </p>
</div>

<style>
  .attribution {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  p {
    margin: 0;
  }
</style>

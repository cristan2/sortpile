<script lang="ts">
  /**
   * The small logo (SPEC §7.1), in the colour of the text around it. Decoration only: what it stands beside
   * has the name.
   */
</script>

<span class="logo" aria-hidden="true"></span>

<style>
  /* A mask, so that the file the browser's tab shows takes any colour. */
  .logo {
    display: block;
    width: var(--logo-size);
    height: var(--logo-size);
    background: currentColor;
    mask: url("../assets/logo.svg") center / contain no-repeat;
    forced-color-adjust: none;
  }

  /* Where the system sets the colours, the one its text has there. */
  @media (forced-colors: active) {
    .logo {
      background: CanvasText;
    }
  }
</style>

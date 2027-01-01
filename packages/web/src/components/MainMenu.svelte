<script lang="ts">
  import {
    CURRENCIES,
    preferredCurrenciesOf,
    STORE_COUNTRIES,
    type Theme,
  } from "@sortpile/core";
  import { getStore } from "../state/store.svelte.ts";
  import AboutDialog from "./AboutDialog.svelte";
  import DataCommands from "./DataCommands.svelte";
  import Menu from "./Menu.svelte";
  import RestoreDialog from "./RestoreDialog.svelte";
  import SignedIn from "./SignedIn.svelte";
  import SourceSupportDialog from "./SourceSupportDialog.svelte";

  /**
   * The main menu of §7.1, with what concerns the whole app: the theme, Store country and Preferred
   * currencies settings; Backup, Restore and Sync; Source support, Help and About; then how the person
   * signed in (§7.10). Its button has a dot while the user hasn't seen the version's notes.
   */
  let { onhelp }: { onhelp: () => void } = $props();

  const store = getStore();

  const settings = $derived(store.state.settings);
  const preferredCurrencies = $derived(preferredCurrenciesOf(settings));
  // The dialogs live outside the menu, so that they stay when it closes.
  let menu: Menu;
  let restoreDialog: RestoreDialog;
  let aboutDialog: AboutDialog;
  let sourceSupportDialog: SourceSupportDialog;

  const themes: { value: Theme; label: string }[] = [
    { value: "system", label: "System" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ];
</script>

<Menu bind:this={menu} label={store.hasNews ? "Menu, new version" : "Menu"}>
  {#snippet trigger()}
    <span class="trigger">
      ☰ Menu{#if store.hasNews}<span class="news-dot"></span>{/if}
    </span>
  {/snippet}
  {#snippet children(close)}
    <div class="settings">
      <label class="row">
        Theme
        <select
          value={settings.theme}
          onchange={(event) =>
            store.setTheme(event.currentTarget.value as Theme)}
        >
          {#each themes as theme (theme.value)}
            <option value={theme.value}>{theme.label}</option>
          {/each}
        </select>
      </label>
      <label class="row">
        Store country
        <select
          value={store.storeCountry}
          onchange={(event) => store.setStoreCountry(event.currentTarget.value)}
        >
          {#each STORE_COUNTRIES as country (country.code)}
            <option value={country.code}>{country.name}</option>
          {/each}
        </select>
      </label>
      <div class="row preferred">
        <span id="preferred-currencies-label">Preferred currencies</span>
        <ul aria-labelledby="preferred-currencies-label">
          {#each preferredCurrencies as currency (currency)}
            <li>
              {currency}
              <button
                type="button"
                aria-label="Remove {currency}"
                onclick={() =>
                  store.setPreferredCurrencies(
                    preferredCurrencies.filter((other) => other !== currency),
                  )}
              >
                ✕
              </button>
            </li>
          {/each}
        </ul>
        <select
          aria-label="Add a preferred currency"
          value=""
          onchange={(event) => {
            store.addPreferredCurrency(event.currentTarget.value);
            event.currentTarget.value = "";
          }}
        >
          <option value="">Add…</option>
          {#each CURRENCIES.filter((c) => !preferredCurrencies.includes(c)) as currency (currency)}
            <option value={currency}>{currency}</option>
          {/each}
        </select>
      </div>
    </div>
    <DataCommands
      close={() => {
        close();
        menu.focus();
      }}
      onrestore={() => restoreDialog.pick()}
      onsourcesupport={() => sourceSupportDialog.show()}
      {onhelp}
      onabout={() => aboutDialog.show()}
    />
    <SignedIn />
  {/snippet}
</Menu>
<RestoreDialog bind:this={restoreDialog} />
<SourceSupportDialog bind:this={sourceSupportDialog} />
<AboutDialog bind:this={aboutDialog} />

<style>
  .trigger {
    position: relative;
  }

  /* In the button's own padding, so that the top bar doesn't shift. */
  .trigger .news-dot {
    position: absolute;
    top: 0;
    left: 100%;
  }

  .settings {
    width: var(--menu-width);
    max-width: 100%;
    padding-bottom: var(--space-2);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--top-bar-height);
    padding-inline: var(--space-3);
  }

  .preferred ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>

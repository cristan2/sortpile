<script lang="ts">
  import type { RawBlock } from "@sortpile/core";
  import { prettyJson } from "./format.ts";

  /** A raw block of an inspection, collapsible, with a mark when the server cut it (§16.2.3). */
  let {
    label,
    block,
    open = true,
  }: { label: string; block: RawBlock | string; open?: boolean } = $props();

  const text = $derived(
    prettyJson(typeof block === "string" ? block : block.text),
  );
  const cut = $derived(
    typeof block !== "string" && block.truncated === true
      ? block.bytes
      : undefined,
  );
</script>

<details {open}>
  <summary>
    {label}{#if cut !== undefined}<strong>
        · cut: {cut} bytes in all
      </strong>{/if}
  </summary>
  <pre>{text}</pre>
</details>

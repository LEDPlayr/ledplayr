<script lang="ts">
  import { playerStatus, sysInfo } from "#lib/stores.js";
</script>

<div class="w-full">
  <div class="flex w-full flex-row">
    <span class="grow font-semibold">Hostname:</span>{$sysInfo?.hostname}
  </div>
  <div class="flex w-full flex-row">
    <span class="grow font-semibold">Version:</span>{$sysInfo?.version}
  </div>
  <div class="flex w-full flex-row">
    <span class="grow font-semibold">Load:</span>{$sysInfo?.load?.toFixed(2)}
  </div>
  <div class="flex w-full flex-row">
    <span class="grow font-semibold">Memory:</span>{(($sysInfo?.memory ?? 0) * 100).toFixed(2)}%
  </div>
  <div class="flex w-full flex-row">
    <span class="grow font-semibold">Status:</span>
    <span class="capitalize">{$playerStatus}</span>
  </div>
</div>

<script lang="ts">
  import type { AudioDevice, BluetoothDevice, Volume } from "#lib/client/index.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhSpeakerHighDuotone from "~icons/ph/speaker-high-duotone";
  import PhSpeakerSlashDuotone from "~icons/ph/speaker-slash-duotone";
  import PhSpinner from "~icons/ph/spinner";

  import { onDestroy, onMount } from "svelte";

  import {
    connectBluetoothDevice,
    disconnectBluetoothDevice,
    getTime,
    getVolume,
    listAudioDevices,
    listBluetoothDevices,
    listTimezones,
    setAudioDevice,
    setTime,
    setVolume,
  } from "#lib/client/index.js";
  import { showClock, wallClock } from "#lib/clock.js";
  import Panel from "#lib/components/Panel.svelte";
  import { sysInfo } from "#lib/stores.js";
  import { notify } from "#lib/utils.js";
  import { resolve } from "$app/paths";

  let time = $state("");
  let timezone = $state("");
  let timezones: string[] = $state([]);
  let useCurrentTime = $state(true);

  let browserTime = $state("");
  let browserTimezone = $state("");
  let serverTime = $state("");
  let serverTimezone = $state("");

  let bluetoothDevices: BluetoothDevice[] = $state([]);
  let audioDevices: AudioDevice[] = $state([]);
  let selectedAudioDevice = $state("");
  /** The chosen output's system volume, null if it can't be set from here */
  let volume: Volume | null | undefined = $state();
  let volumeError = $state("");
  /** The level being sent, and the one to send after it, so dragging sends the latest */
  let sendingVolume = false;
  let nextVolume: number | null = null;
  let scanningBluetooth = $state(false);

  let pollInterval: ReturnType<typeof setInterval>;

  async function updateTime() {
    browserTime = showClock(new Date().toISOString());

    const { data: serverData, error: serverError } = await getTime();

    if (serverData) {
      serverTimezone = serverData.timezone;
      serverTime = showClock(serverData.time, serverTimezone);
    } else if (serverError) {
      notify(`Error loading server time: ${serverError.error || "Unknown error"}`, "error");
    }
  }

  onMount(async () => {
    browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await updateTime();

    const { data, error } = await listTimezones();
    if (data) {
      timezones = data;
      // Start on LEDPlayr's own zone, so setting the time doesn't change it by mistake
      timezone = data.includes(serverTimezone) ? serverTimezone : browserTimezone;
    } else if (error) {
      notify(`Error loading timezones: ${error.error}`, "error");
    }

    await scanAudioDevices();

    pollInterval = setInterval(updateTime, 1000);
  });

  onDestroy(() => {
    if (pollInterval) {
      clearInterval(pollInterval);
    }
  });

  const handleSubmit = async () => {
    if (!timezone) {
      notify("Choose a time zone", "error");
      return;
    }
    if (!useCurrentTime && !time) {
      notify("Type a time, or use this browser's clock", "error");
      return;
    }
    // The time on the clock in the zone chosen, without a zone, which LEDPlayr reads in
    // that zone. So it's the time typed, whatever zone this browser is in.
    const onTheClock = useCurrentTime ? wallClock(new Date(), timezone) : time;

    const { error } = await setTime({
      body: { time: onTheClock, timezone },
    });
    if (error) {
      notify(`Error: ${error.error}`, "error");
    } else {
      notify("Time and timezone updated successfully", "success");
    }
  };

  async function scanBluetoothDevices() {
    scanningBluetooth = true;
    try {
      const { data, error } = await listBluetoothDevices();
      if (data) {
        bluetoothDevices = data;
      } else if (error) {
        notify(`Error scanning Bluetooth devices: ${error.error || "Unknown error"}`, "error");
      }
    } finally {
      scanningBluetooth = false;
    }
  }

  async function connectBT(macAddress: string) {
    const { error } = await connectBluetoothDevice({ body: { mac_address: macAddress } });
    if (error) {
      notify(`Error connecting to device: ${error.error}`, "error");
    } else {
      notify("Device connected successfully", "success");
      await scanBluetoothDevices();
    }
  }

  async function disconnectBT(macAddress: string) {
    const { error } = await disconnectBluetoothDevice({ body: { mac_address: macAddress } });
    if (error) {
      notify(`Error disconnecting from device: ${error.error}`, "error");
    } else {
      notify("Device disconnected successfully", "success");
      await scanBluetoothDevices();
    }
  }

  async function scanAudioDevices() {
    const { data, error } = await listAudioDevices();
    if (data) {
      audioDevices = data;
      selectedAudioDevice = data.find((d) => d.is_default)?.name ?? data[0]?.name ?? "";
    } else if (error) {
      notify(`Error loading audio devices: ${error.error || "Unknown error"}`, "error");
    }
    await loadVolume();
  }

  async function chooseAudioDevice() {
    const { error } = await setAudioDevice({
      body: { device_name: selectedAudioDevice },
    });
    if (error) {
      notify(`Error choosing the audio device: ${error.error}`, "error");
    } else {
      notify(`Shows play on ${selectedAudioDevice}`, "success");
    }
    await scanAudioDevices();
  }

  async function loadVolume() {
    const { data, error } = await getVolume();
    if (error) {
      volume = null;
      volumeError = error.error ?? "";
    } else {
      volume = data;
      volumeError = "";
    }
  }

  async function sendVolume(level: number) {
    if (sendingVolume) {
      nextVolume = level;
      return;
    }
    sendingVolume = true;
    const { data, error } = await setVolume({ body: { level } });
    sendingVolume = false;
    if (error) {
      notify(`Error setting the volume: ${error.error}`, "error");
      nextVolume = null;
      await loadVolume();
    } else if (nextVolume !== null) {
      const next = nextVolume;
      nextVolume = null;
      await sendVolume(next);
    } else if (data) {
      volume = data;
    }
  }

  async function toggleMute() {
    if (!volume || volume.muted == null) return;
    const { data, error } = await setVolume({ body: { muted: !volume.muted } });
    if (error) {
      notify(`Error muting: ${error.error}`, "error");
      await loadVolume();
    } else {
      volume = data;
    }
  }
</script>

<svelte:head>
  <title>LEDPlayr: Settings</title>
</svelte:head>

<div class="flex flex-col gap-4 p-5">
  <h1 class="text-2xl">Settings</h1>

  <Panel title="System">
    <dl class="grid w-fit grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="system">
      <dt class="font-semibold">LEDPlayr</dt>
      <dd>
        {$sysInfo?.version ?? "Unknown"} ·
        <a class="link" href={resolve("/release-notes")}>Release notes</a>
      </dd>
      <dt class="font-semibold">Built</dt>
      <dd>{$sysInfo?.built ? new Date($sysInfo.built).toLocaleString() : "Unknown"}</dd>
      <dt class="font-semibold">Computer</dt>
      <dd>{$sysInfo?.hostname ?? "Unknown"}</dd>
      <dt class="font-semibold">Operating system</dt>
      <dd>{$sysInfo?.os ?? "Unknown"}</dd>
      <dt class="font-semibold">Linux kernel</dt>
      <dd>{$sysInfo?.kernel ?? "Unknown"}</dd>
    </dl>
  </Panel>

  <Panel title="Time & Timezone">
    <div class="mb-4">
      <p class="text-base-content/70 text-sm">
        LEDPlayr's clock: {serverTime} ({serverTimezone})
      </p>
    </div>

    <div class="mb-4">
      <p class="text-base-content/70 text-sm">
        This browser's clock: {browserTime} ({browserTimezone})
      </p>
    </div>

    <div class="mt-2 w-full max-w-xs">
      <label class="label cursor-pointer" for="current-time-checkbox">
        <span>Use this browser's clock</span>
        <input
          id="current-time-checkbox"
          type="checkbox"
          class="checkbox"
          bind:checked={useCurrentTime} />
      </label>
    </div>

    <div class="w-full max-w-xs">
      <label class="label" for="time-input">
        <span>Time</span>
      </label>
      <input
        id="time-input"
        type="datetime-local"
        class="input w-full max-w-xs"
        bind:value={time}
        disabled={useCurrentTime} />
    </div>

    <div class="mt-4 w-full max-w-xs">
      <label class="label" for="timezone-select">
        <span>Timezone</span>
      </label>
      <select id="timezone-select" class="select w-full max-w-xs" bind:value={timezone}>
        {#each timezones as tz (tz)}
          <option value={tz}>{tz}</option>
        {/each}
      </select>
    </div>

    <button class="btn btn-primary btn-sm mt-4" onclick={handleSubmit}>
      Set time and timezone
    </button>
  </Panel>

  <Panel title="Bluetooth Devices" collapsible>
    <div class="mb-4 w-full max-w-xs">
      <button
        class="btn btn-outline btn-sm"
        onclick={scanBluetoothDevices}
        disabled={scanningBluetooth}>
        {#if scanningBluetooth}
          <PhSpinner class="animate-spin" aria-hidden="true" />
          Scanning…
        {:else}
          Scan for devices
        {/if}
      </button>
    </div>

    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th>Name</th>
            <th>MAC Address</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each bluetoothDevices as device (device.mac_address)}
            <tr>
              <td>{device.name || "Unknown"}</td>
              <td>{device.mac_address}</td>
              <td>
                <span
                  class="badge badge-sm {device.connected ? 'badge-success' : 'badge-neutral'}">
                  {device.connected ? "Connected" : "Disconnected"}
                </span>
              </td>
              <td>
                {#if device.connected}
                  <button class="btn btn-sm" onclick={() => disconnectBT(device.mac_address)}>
                    Disconnect
                  </button>
                {:else}
                  <button
                    class="btn btn-sm btn-primary"
                    onclick={() => connectBT(device.mac_address)}>
                    Connect
                  </button>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </Panel>

  <Panel title="Audio" collapsible>
    <div class="flex w-full max-w-xs flex-col gap-4">
      <div class="flex flex-col gap-1">
        <label for="audio-device-select">Shows play on</label>
        <div class="flex gap-2">
          <select
            id="audio-device-select"
            class="select grow"
            bind:value={selectedAudioDevice}
            onchange={chooseAudioDevice}>
            {#each audioDevices as device (device.name)}
              <option value={device.name}>{device.name}</option>
            {/each}
          </select>
          <button
            class="btn btn-square"
            onclick={scanAudioDevices}
            aria-label="Refresh the audio outputs"
            title="Refresh">
            <PhArrowsClockwise />
          </button>
        </div>
      </div>

      {#if volume}
        <div class="flex flex-col gap-1">
          <span class="flex justify-between">
            <label for="volume">Volume</label>
            <span class="opacity-70">
              {volume.muted ? "Muted" : `${Math.round(volume.level * 100)}%`}
            </span>
          </span>
          <div class="flex items-center gap-2">
            {#if volume.muted != null}
              <button
                class="btn btn-square btn-sm"
                class:btn-warning={volume.muted}
                title={volume.muted ? "Unmute" : "Mute"}
                aria-label={volume.muted ? "Unmute" : "Mute"}
                aria-pressed={volume.muted}
                onclick={toggleMute}>
                {#if volume.muted}<PhSpeakerSlashDuotone />{:else}<PhSpeakerHighDuotone />{/if}
              </button>
            {/if}
            <input
              id="volume"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume.level}
              oninput={(e) => {
                const level = e.currentTarget.valueAsNumber;
                if (volume) volume.level = level;
                void sendVolume(level);
              }}
              class="range range-sm grow"
              class:opacity-50={volume.muted} />
          </div>
          <span class="text-xs opacity-70">The system's "{volume.control}" volume</span>
        </div>
      {:else if volume === null}
        <p class="text-sm opacity-70">
          {volumeError || "This device's volume can't be set from here."}
        </p>
      {/if}
    </div>
  </Panel>
</div>

<script lang="ts">
  import type { AudioDevice, BluetoothDevice } from "$lib/client";

  import { onDestroy, onMount } from "svelte";

  import {
    connectBluetoothDevice,
    disconnectBluetoothDevice,
    getCurrentTimeAndTimezone,
    listAudioDevices,
    listBluetoothDevices,
    listTimezones,
    setDefaultAudioDevice,
    setTimezone,
  } from "$lib/client";
  import { notify } from "$lib/utils";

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
  let scanningBluetooth = $state(false);

  let pollInterval: ReturnType<typeof setInterval>;

  async function updateTime() {
    const now = new Date();
    browserTime = now.toISOString().slice(0, 19);

    const { data: serverData, error: serverError } = await getCurrentTimeAndTimezone();

    if (serverData) {
      let t = serverData.time;
      serverTime = t.slice(0, 19);
      serverTimezone = serverData.timezone;
    } else if (serverError) {
      notify(`Error loading server time: ${serverError.error || "Unknown error"}`, "error");
    }
  }

  onMount(async () => {
    browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    timezone = browserTimezone;
    await updateTime();

    const { data, error } = await listTimezones();
    if (data) {
      timezones = data;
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
    let isoTime = time;
    let tz = timezone;

    if (useCurrentTime) {
      const date = new Date();
      isoTime = date.toISOString();
      tz = browserTimezone;
    } else {
      if (time.length === 16) {
        // datetime-local format YYYY-MM-DDTHH:MM
        isoTime = `${time}:00`;
      }

      const date = new Date(isoTime);
      isoTime = date.toISOString();
    }

    const { error } = await setTimezone({
      body: { time: isoTime, timezone: tz },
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
      const defaultDevice = data.find((d) => d.is_default);
      if (defaultDevice) {
        selectedAudioDevice = defaultDevice.name;
      }
    } else if (error) {
      notify(`Error loading audio devices: ${error.error || "Unknown error"}`, "error");
    }
  }

  async function setDefaultAudio() {
    if (!selectedAudioDevice) {
      notify("Please select an audio device first", "error");
      return;
    }

    const { error } = await setDefaultAudioDevice({
      body: { device_name: selectedAudioDevice },
    });
    if (error) {
      notify(`Error setting default audio device: ${error.error}`, "error");
    } else {
      notify("Default audio device updated successfully", "success");
      await scanAudioDevices();
    }
  }
</script>

<svelte:head>
  <title>LEDPlayr: Configuration</title>
</svelte:head>

<div class="gap-4 p-5">
  <div>
    <h1 class="text-2xl">Configuration</h1>

    <div class="divider"></div>

    <div class="mb-4">
      <p class="text-sm text-gray-600">Server Time: {serverTime} ({serverTimezone})</p>
    </div>

    <div class="mb-4">
      <p class="text-sm text-gray-600">Browser Time: {browserTime} ({browserTimezone})</p>
    </div>

    <div class="form-control mt-2 w-full max-w-xs">
      <label class="label cursor-pointer" for="current-time-checkbox">
        <span class="label-text">Use current browser time</span>
        <input
          id="current-time-checkbox"
          type="checkbox"
          class="checkbox"
          bind:checked={useCurrentTime} />
      </label>
    </div>

    <div class="form-control w-full max-w-xs">
      <label class="label" for="time-input">
        <span class="label-text">Time</span>
      </label>
      <input
        id="time-input"
        type="datetime-local"
        class="input input-bordered w-full max-w-xs"
        bind:value={time}
        disabled={useCurrentTime} />
    </div>

    <div class="form-control mt-4 w-full max-w-xs">
      <label class="label" for="timezone-select">
        <span class="label-text">Timezone</span>
      </label>
      <select
        id="timezone-select"
        class="select select-bordered w-full max-w-xs"
        bind:value={timezone}
        disabled={useCurrentTime}>
        {#each timezones as tz (tz)}
          <option value={tz}>{tz}</option>
        {/each}
      </select>
    </div>

    <button class="btn btn-primary mt-4" onclick={handleSubmit}> Set Time and Timezone </button>
  </div>

  <div class="divider"></div>

  <div>
    <h2 class="mb-4 text-xl">Bluetooth Devices</h2>

    <div class="form-control mb-4 w-full max-w-xs">
      <button
        class="btn btn-outline"
        onclick={scanBluetoothDevices}
        disabled={scanningBluetooth}>
        {#if scanningBluetooth}
          <span class="loading loading-spinner loading-sm"></span>
          Scanning...
        {:else}
          Scan for Devices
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
                <span class="badge {device.connected ? 'badge-success' : 'badge-neutral'}">
                  {device.connected ? "Connected" : "Disconnected"}
                </span>
              </td>
              <td>
                {#if device.connected}
                  <button
                    class="btn btn-sm btn-error"
                    onclick={() => disconnectBT(device.mac_address)}>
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
  </div>

  <div class="divider"></div>

  <div>
    <h2 class="mb-4 text-xl">Audio Devices</h2>

    <div class="form-control mb-4 w-full max-w-xs">
      <button class="btn btn-outline" onclick={scanAudioDevices}>Refresh Devices</button>
    </div>

    <div class="form-control w-full max-w-xs">
      <label class="label" for="audio-device-select">
        <span class="label-text">Default Audio Device</span>
      </label>
      <select
        id="audio-device-select"
        class="select select-bordered w-full max-w-xs"
        bind:value={selectedAudioDevice}>
        {#each audioDevices as device (device.name)}
          <option value={device.name}>
            {device.name}
            {device.is_default ? "(Default)" : ""}
          </option>
        {/each}
      </select>
    </div>

    <button class="btn btn-primary mt-4" onclick={setDefaultAudio}>Set as Default</button>
  </div>
</div>

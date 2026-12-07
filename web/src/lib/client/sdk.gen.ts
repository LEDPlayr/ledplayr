import type {
  Client,
  ClientMeta,
  Options as Options2,
  RequestResult,
  TDataShape,
} from "./client";
import type {
  BakeSequenceData,
  BakeSequenceErrors,
  BakeSequenceResponses,
  ConnectBluetoothDeviceData,
  ConnectBluetoothDeviceErrors,
  ConnectBluetoothDeviceResponses,
  DelButtonData,
  DelButtonErrors,
  DelButtonResponses,
  DelMediaData,
  DelMediaErrors,
  DelMediaResponses,
  DelMeshData,
  DelMeshErrors,
  DelMeshResponses,
  DelModelGroupData,
  DelModelGroupErrors,
  DelModelGroupResponses,
  DelPlaylistData,
  DelPlaylistErrors,
  DelPlaylistResponses,
  DelProjectData,
  DelProjectErrors,
  DelProjectResponses,
  DelSceneData,
  DelSceneErrors,
  DelSceneResponses,
  DelScheduleData,
  DelScheduleErrors,
  DelScheduleResponses,
  DelSequenceData,
  DelSequenceErrors,
  DelSequenceResponses,
  DelSubmodelData,
  DelSubmodelErrors,
  DelSubmodelResponses,
  DisconnectBluetoothDeviceData,
  DisconnectBluetoothDeviceErrors,
  DisconnectBluetoothDeviceResponses,
  DownloadMeshData,
  DownloadMeshErrors,
  DownloadMeshResponses,
  FileUploadData,
  FileUploadErrors,
  FileUploadResponses,
  FppCommandData,
  FppCommandErrors,
  FppCommandResponses,
  GetButtonData,
  GetButtonErrors,
  GetButtonResponses,
  GetCurrentTimeAndTimezoneData,
  GetCurrentTimeAndTimezoneErrors,
  GetCurrentTimeAndTimezoneResponses,
  GetDisplayData,
  GetDisplayErrors,
  GetDisplayResponses,
  GetLogData,
  GetLogErrors,
  GetLogResponses,
  GetMediaData,
  GetMediaErrors,
  GetMediaResponses,
  GetModelGroupData,
  GetModelGroupErrors,
  GetModelGroupResponses,
  GetOutputsData,
  GetOutputsErrors,
  GetOutputsResponses,
  GetPlaylistData,
  GetPlaylistErrors,
  GetPlaylistResponses,
  GetProjectData,
  GetProjectErrors,
  GetProjectResponses,
  GetSceneData,
  GetSceneErrors,
  GetSceneResponses,
  GetScheduleData,
  GetScheduleErrors,
  GetScheduleResponses,
  GetSequenceData,
  GetSequenceErrors,
  GetSequenceMetaData,
  GetSequenceMetaErrors,
  GetSequenceMetaResponses,
  GetSequenceResponses,
  GetStatusData,
  GetStatusErrors,
  GetStatusResponses,
  GetSubmodelData,
  GetSubmodelErrors,
  GetSubmodelResponses,
  GetTestPatternData,
  GetTestPatternErrors,
  GetTestPatternResponses,
  ListAudioDevicesData,
  ListAudioDevicesErrors,
  ListAudioDevicesResponses,
  ListBluetoothDevicesData,
  ListBluetoothDevicesErrors,
  ListBluetoothDevicesResponses,
  ListButtonsData,
  ListButtonsErrors,
  ListButtonsResponses,
  ListLogsData,
  ListLogsErrors,
  ListLogsResponses,
  ListMediaData,
  ListMediaErrors,
  ListMediaResponses,
  ListMeshesData,
  ListMeshesErrors,
  ListMeshesResponses,
  ListModelGroupsData,
  ListModelGroupsErrors,
  ListModelGroupsResponses,
  ListModelsData,
  ListModelsErrors,
  ListModelsResponses,
  ListPlaylistsData,
  ListPlaylistsErrors,
  ListPlaylistsNumberedData,
  ListPlaylistsNumberedErrors,
  ListPlaylistsNumberedResponses,
  ListPlaylistsResponses,
  ListProjectsData,
  ListProjectsErrors,
  ListProjectsResponses,
  ListScenesData,
  ListScenesErrors,
  ListScenesResponses,
  ListSchedulesData,
  ListSchedulesErrors,
  ListSchedulesResponses,
  ListSequencesData,
  ListSequencesErrors,
  ListSequencesResponses,
  ListSubmodelsData,
  ListSubmodelsErrors,
  ListSubmodelsResponses,
  ListTimezonesData,
  ListTimezonesErrors,
  ListTimezonesResponses,
  NewButtonData,
  NewButtonErrors,
  NewButtonResponses,
  NewMeshData,
  NewMeshErrors,
  NewMeshResponses,
  NewPlaylistData,
  NewPlaylistErrors,
  NewPlaylistResponses,
  NewSceneData,
  NewSceneErrors,
  NewSceneResponses,
  NewScheduleData,
  NewScheduleErrors,
  NewScheduleResponses,
  RunSequenceData,
  RunSequenceErrors,
  RunSequenceResponses,
  RunTestData,
  RunTestErrors,
  RunTestResponses,
  SaveModelGroupData,
  SaveModelGroupErrors,
  SaveModelGroupResponses,
  SaveProjectData,
  SaveProjectErrors,
  SaveProjectResponses,
  SaveSubmodelData,
  SaveSubmodelErrors,
  SaveSubmodelResponses,
  SetDefaultAudioDeviceData,
  SetDefaultAudioDeviceErrors,
  SetDefaultAudioDeviceResponses,
  SetTimezoneData,
  SetTimezoneErrors,
  SetTimezoneResponses,
  StartSchedulerData,
  StartSchedulerErrors,
  StartSchedulerResponses,
  StopData,
  StopErrors,
  StopResponses,
  SystemInfoData,
  SystemInfoResponses,
  UpdateButtonData,
  UpdateButtonErrors,
  UpdateButtonResponses,
  UpdateMeshData,
  UpdateMeshErrors,
  UpdateMeshResponses,
  UpdatePlaylistData,
  UpdatePlaylistErrors,
  UpdatePlaylistResponses,
  UpdateSceneData,
  UpdateSceneErrors,
  UpdateSceneResponses,
  UpdateScheduleData,
  UpdateScheduleErrors,
  UpdateScheduleResponses,
  UpdateSequenceData,
  UpdateSequenceErrors,
  UpdateSequenceResponses,
  UploadDisplayData,
  UploadDisplayErrors,
  UploadDisplayResponses,
  UploadModelsData,
  UploadModelsErrors,
  UploadModelsResponses,
  UploadOutputsData,
  UploadOutputsErrors,
  UploadOutputsResponses,
} from "./types.gen";

import { formDataBodySerializer } from "./client";
import { client } from "./client.gen";

// This file is auto-generated by @hey-api/openapi-ts

export type Options<
  TData extends TDataShape = TDataShape,
  ThrowOnError extends boolean = boolean,
  TResponse = unknown,
> = Options2<TData, ThrowOnError, TResponse> & {
  /**
   * You can provide a client instance returned by `createClient()` instead of
   * individual options. This might be also useful if you want to implement a
   * custom client.
   */
  client?: Client;
  /**
   * You can pass arbitrary values through the `meta` object. This can be
   * used to access values that aren't defined as part of the SDK function.
   */
  meta?: keyof ClientMeta extends never ? Record<string, unknown> : ClientMeta;
};

/**
 * New button
 *
 * Create a new button
 */
export const newButton = <ThrowOnError extends boolean = false>(
  options: Options<NewButtonData, ThrowOnError>,
): RequestResult<NewButtonResponses, NewButtonErrors, ThrowOnError> =>
  (options.client ?? client).post<NewButtonResponses, NewButtonErrors, ThrowOnError>({
    url: "/api/button",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Delete a button
 *
 * Delete the given button
 */
export const delButton = <ThrowOnError extends boolean = false>(
  options: Options<DelButtonData, ThrowOnError>,
): RequestResult<DelButtonResponses, DelButtonErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelButtonResponses, DelButtonErrors, ThrowOnError>({
    url: "/api/button/{button}",
    ...options,
  });

/**
 * Get a button
 *
 * Get a single button
 */
export const getButton = <ThrowOnError extends boolean = false>(
  options: Options<GetButtonData, ThrowOnError>,
): RequestResult<GetButtonResponses, GetButtonErrors, ThrowOnError> =>
  (options.client ?? client).get<GetButtonResponses, GetButtonErrors, ThrowOnError>({
    url: "/api/button/{button}",
    ...options,
  });

/**
 * Update a button
 *
 * Update the given button
 */
export const updateButton = <ThrowOnError extends boolean = false>(
  options: Options<UpdateButtonData, ThrowOnError>,
): RequestResult<UpdateButtonResponses, UpdateButtonErrors, ThrowOnError> =>
  (options.client ?? client).put<UpdateButtonResponses, UpdateButtonErrors, ThrowOnError>({
    url: "/api/button/{button}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List all buttons
 *
 * List all remote buttons
 */
export const listButtons = <ThrowOnError extends boolean = false>(
  options?: Options<ListButtonsData, ThrowOnError>,
): RequestResult<ListButtonsResponses, ListButtonsErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListButtonsResponses, ListButtonsErrors, ThrowOnError>({
    url: "/api/buttons",
    ...options,
  });

/**
 * Retrieve outputs.json
 *
 * Download the outputs in JSON format
 */
export const getOutputs = <ThrowOnError extends boolean = false>(
  options?: Options<GetOutputsData, ThrowOnError>,
): RequestResult<GetOutputsResponses, GetOutputsErrors, ThrowOnError> =>
  (options?.client ?? client).get<GetOutputsResponses, GetOutputsErrors, ThrowOnError>({
    url: "/api/channel/output/universeOutputs",
    ...options,
  });

/**
 * Upload outputs.json
 *
 * Upload the outputs in JSON format
 */
export const uploadOutputs = <ThrowOnError extends boolean = false>(
  options: Options<UploadOutputsData, ThrowOnError>,
): RequestResult<UploadOutputsResponses, UploadOutputsErrors, ThrowOnError> =>
  (options.client ?? client).post<UploadOutputsResponses, UploadOutputsErrors, ThrowOnError>({
    url: "/api/channel/output/universeOutputs",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Set default audio device
 *
 * Set the specified audio device as the default output device
 */
export const setDefaultAudioDevice = <ThrowOnError extends boolean = false>(
  options: Options<SetDefaultAudioDeviceData, ThrowOnError>,
): RequestResult<SetDefaultAudioDeviceResponses, SetDefaultAudioDeviceErrors, ThrowOnError> =>
  (options.client ?? client).post<
    SetDefaultAudioDeviceResponses,
    SetDefaultAudioDeviceErrors,
    ThrowOnError
  >({
    url: "/api/config/audio/default",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List available audio devices
 *
 * Returns a list of available audio output devices
 */
export const listAudioDevices = <ThrowOnError extends boolean = false>(
  options?: Options<ListAudioDevicesData, ThrowOnError>,
): RequestResult<ListAudioDevicesResponses, ListAudioDevicesErrors, ThrowOnError> =>
  (options?.client ?? client).get<
    ListAudioDevicesResponses,
    ListAudioDevicesErrors,
    ThrowOnError
  >({ url: "/api/config/audio/devices", ...options });

/**
 * Connect to a Bluetooth device
 *
 * Connect to the specified Bluetooth device by MAC address
 */
export const connectBluetoothDevice = <ThrowOnError extends boolean = false>(
  options: Options<ConnectBluetoothDeviceData, ThrowOnError>,
): RequestResult<ConnectBluetoothDeviceResponses, ConnectBluetoothDeviceErrors, ThrowOnError> =>
  (options.client ?? client).post<
    ConnectBluetoothDeviceResponses,
    ConnectBluetoothDeviceErrors,
    ThrowOnError
  >({
    url: "/api/config/bluetooth/connect",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List available Bluetooth devices
 *
 * Returns a list of discoverable Bluetooth devices
 */
export const listBluetoothDevices = <ThrowOnError extends boolean = false>(
  options?: Options<ListBluetoothDevicesData, ThrowOnError>,
): RequestResult<ListBluetoothDevicesResponses, ListBluetoothDevicesErrors, ThrowOnError> =>
  (options?.client ?? client).get<
    ListBluetoothDevicesResponses,
    ListBluetoothDevicesErrors,
    ThrowOnError
  >({ url: "/api/config/bluetooth/devices", ...options });

/**
 * Disconnect from a Bluetooth device
 *
 * Disconnect from the specified Bluetooth device by MAC address
 */
export const disconnectBluetoothDevice = <ThrowOnError extends boolean = false>(
  options: Options<DisconnectBluetoothDeviceData, ThrowOnError>,
): RequestResult<
  DisconnectBluetoothDeviceResponses,
  DisconnectBluetoothDeviceErrors,
  ThrowOnError
> =>
  (options.client ?? client).post<
    DisconnectBluetoothDeviceResponses,
    DisconnectBluetoothDeviceErrors,
    ThrowOnError
  >({
    url: "/api/config/bluetooth/disconnect",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Get current server time and timezone
 *
 * Get the server's current local time and timezone
 */
export const getCurrentTimeAndTimezone = <ThrowOnError extends boolean = false>(
  options?: Options<GetCurrentTimeAndTimezoneData, ThrowOnError>,
): RequestResult<
  GetCurrentTimeAndTimezoneResponses,
  GetCurrentTimeAndTimezoneErrors,
  ThrowOnError
> =>
  (options?.client ?? client).get<
    GetCurrentTimeAndTimezoneResponses,
    GetCurrentTimeAndTimezoneErrors,
    ThrowOnError
  >({ url: "/api/config/timezone", ...options });

/**
 * Set system time and timezone
 *
 * Set the server's system time and timezone
 */
export const setTimezone = <ThrowOnError extends boolean = false>(
  options: Options<SetTimezoneData, ThrowOnError>,
): RequestResult<SetTimezoneResponses, SetTimezoneErrors, ThrowOnError> =>
  (options.client ?? client).post<SetTimezoneResponses, SetTimezoneErrors, ThrowOnError>({
    url: "/api/config/timezone",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List available timezones
 *
 * List all available timezone names
 */
export const listTimezones = <ThrowOnError extends boolean = false>(
  options?: Options<ListTimezonesData, ThrowOnError>,
): RequestResult<ListTimezonesResponses, ListTimezonesErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListTimezonesResponses, ListTimezonesErrors, ThrowOnError>({
    url: "/api/config/timezones",
    ...options,
  });

/**
 * Retrieve VirtualDisplayMap
 *
 * Download the VirtualDisplayMap
 */
export const getDisplay = <ThrowOnError extends boolean = false>(
  options?: Options<GetDisplayData, ThrowOnError>,
): RequestResult<GetDisplayResponses, GetDisplayErrors, ThrowOnError> =>
  (options?.client ?? client).get<GetDisplayResponses, GetDisplayErrors, ThrowOnError>({
    url: "/api/configfile/virtualdisplaymap",
    ...options,
  });

/**
 * Upload VirtualDisplayMap
 *
 * Upload the VirtualDisplayMap
 */
export const uploadDisplay = <ThrowOnError extends boolean = false>(
  options: Options<UploadDisplayData, ThrowOnError>,
): RequestResult<UploadDisplayResponses, UploadDisplayErrors, ThrowOnError> =>
  (options.client ?? client).post<UploadDisplayResponses, UploadDisplayErrors, ThrowOnError>({
    bodySerializer: null,
    url: "/api/configfile/virtualdisplaymap",
    ...options,
    headers: {
      "Content-Type": "application/octet-stream",
      ...options.headers,
    },
  });

/**
 * Get a specific log
 */
export const getLog = <ThrowOnError extends boolean = false>(
  options: Options<GetLogData, ThrowOnError>,
): RequestResult<GetLogResponses, GetLogErrors, ThrowOnError> =>
  (options.client ?? client).get<GetLogResponses, GetLogErrors, ThrowOnError>({
    url: "/api/log/{name}",
    ...options,
  });

/**
 * Get log filenames
 */
export const listLogs = <ThrowOnError extends boolean = false>(
  options?: Options<ListLogsData, ThrowOnError>,
): RequestResult<ListLogsResponses, ListLogsErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListLogsResponses, ListLogsErrors, ThrowOnError>({
    url: "/api/logs",
    ...options,
  });

/**
 * List media files
 *
 * List all media files
 */
export const listMedia = <ThrowOnError extends boolean = false>(
  options?: Options<ListMediaData, ThrowOnError>,
): RequestResult<ListMediaResponses, ListMediaErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListMediaResponses, ListMediaErrors, ThrowOnError>({
    url: "/api/media",
    ...options,
  });

/**
 * Delete a media file
 *
 * Remove a media file
 */
export const delMedia = <ThrowOnError extends boolean = false>(
  options: Options<DelMediaData, ThrowOnError>,
): RequestResult<DelMediaResponses, DelMediaErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelMediaResponses, DelMediaErrors, ThrowOnError>({
    url: "/api/media/{filename}",
    ...options,
  });

/**
 * Get a media file
 *
 * Download/stream a media (audio) file - used by the sequence editor's
 * `<audio>` element to play a project's audio track in sync with the
 * timeline; not used by the server's own scheduled playback, which plays
 * audio locally via `crate::audio` instead.
 */
export const getMedia = <ThrowOnError extends boolean = false>(
  options: Options<GetMediaData, ThrowOnError>,
): RequestResult<GetMediaResponses, GetMediaErrors, ThrowOnError> =>
  (options.client ?? client).get<GetMediaResponses, GetMediaErrors, ThrowOnError>({
    url: "/api/media/{filename}",
    ...options,
  });

/**
 * New mesh
 *
 * Create a new mesh
 */
export const newMesh = <ThrowOnError extends boolean = false>(
  options: Options<NewMeshData, ThrowOnError>,
): RequestResult<NewMeshResponses, NewMeshErrors, ThrowOnError> =>
  (options.client ?? client).post<NewMeshResponses, NewMeshErrors, ThrowOnError>({
    url: "/api/mesh",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Delete a mesh
 *
 * Delete the given mesh
 */
export const delMesh = <ThrowOnError extends boolean = false>(
  options: Options<DelMeshData, ThrowOnError>,
): RequestResult<DelMeshResponses, DelMeshErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelMeshResponses, DelMeshErrors, ThrowOnError>({
    url: "/api/mesh/{mesh}",
    ...options,
  });

/**
 * Get a 3D mesh
 *
 * Download a 3D mesh for the virtual display
 */
export const downloadMesh = <ThrowOnError extends boolean = false>(
  options: Options<DownloadMeshData, ThrowOnError>,
): RequestResult<DownloadMeshResponses, DownloadMeshErrors, ThrowOnError> =>
  (options.client ?? client).get<DownloadMeshResponses, DownloadMeshErrors, ThrowOnError>({
    url: "/api/mesh/{mesh}",
    ...options,
  });

/**
 * Update a mesh
 *
 * Create or update the given mesh
 */
export const updateMesh = <ThrowOnError extends boolean = false>(
  options: Options<UpdateMeshData, ThrowOnError>,
): RequestResult<UpdateMeshResponses, UpdateMeshErrors, ThrowOnError> =>
  (options.client ?? client).put<UpdateMeshResponses, UpdateMeshErrors, ThrowOnError>({
    url: "/api/mesh/{mesh}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List all meshes
 *
 * List all 3D meshes
 */
export const listMeshes = <ThrowOnError extends boolean = false>(
  options?: Options<ListMeshesData, ThrowOnError>,
): RequestResult<ListMeshesResponses, ListMeshesErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListMeshesResponses, ListMeshesErrors, ThrowOnError>({
    url: "/api/meshes",
    ...options,
  });

/**
 * Delete a model group
 *
 * Remove a saved model group
 */
export const delModelGroup = <ThrowOnError extends boolean = false>(
  options: Options<DelModelGroupData, ThrowOnError>,
): RequestResult<DelModelGroupResponses, DelModelGroupErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelModelGroupResponses, DelModelGroupErrors, ThrowOnError>({
    url: "/api/model-group/{name}",
    ...options,
  });

/**
 * Get a model group
 *
 * Fetch a single model group by name
 */
export const getModelGroup = <ThrowOnError extends boolean = false>(
  options: Options<GetModelGroupData, ThrowOnError>,
): RequestResult<GetModelGroupResponses, GetModelGroupErrors, ThrowOnError> =>
  (options.client ?? client).get<GetModelGroupResponses, GetModelGroupErrors, ThrowOnError>({
    url: "/api/model-group/{name}",
    ...options,
  });

/**
 * Save a model group
 *
 * Create or overwrite a model group. `models` order is preserved exactly -
 * it defines the cascade direction when this group is projected in "group"
 * mode by the sequence editor.
 */
export const saveModelGroup = <ThrowOnError extends boolean = false>(
  options: Options<SaveModelGroupData, ThrowOnError>,
): RequestResult<SaveModelGroupResponses, SaveModelGroupErrors, ThrowOnError> =>
  (options.client ?? client).put<SaveModelGroupResponses, SaveModelGroupErrors, ThrowOnError>({
    url: "/api/model-group/{name}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List all model groups
 *
 * List all saved model groups
 */
export const listModelGroups = <ThrowOnError extends boolean = false>(
  options?: Options<ListModelGroupsData, ThrowOnError>,
): RequestResult<ListModelGroupsResponses, ListModelGroupsErrors, ThrowOnError> =>
  (options?.client ?? client).get<
    ListModelGroupsResponses,
    ListModelGroupsErrors,
    ThrowOnError
  >({ url: "/api/model-groups", ...options });

/**
 * Retrieve models.json
 *
 * Download the models in JSON format
 */
export const listModels = <ThrowOnError extends boolean = false>(
  options?: Options<ListModelsData, ThrowOnError>,
): RequestResult<ListModelsResponses, ListModelsErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListModelsResponses, ListModelsErrors, ThrowOnError>({
    url: "/api/models",
    ...options,
  });

/**
 * Upload models.json
 *
 * Upload the models in JSON format
 */
export const uploadModels = <ThrowOnError extends boolean = false>(
  options: Options<UploadModelsData, ThrowOnError>,
): RequestResult<UploadModelsResponses, UploadModelsErrors, ThrowOnError> =>
  (options.client ?? client).post<UploadModelsResponses, UploadModelsErrors, ThrowOnError>({
    url: "/api/models",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Get the player status
 */
export const getStatus = <ThrowOnError extends boolean = false>(
  options?: Options<GetStatusData, ThrowOnError>,
): RequestResult<GetStatusResponses, GetStatusErrors, ThrowOnError> =>
  (options?.client ?? client).get<GetStatusResponses, GetStatusErrors, ThrowOnError>({
    url: "/api/player",
    ...options,
  });

/**
 * Start the player scheduling
 */
export const startScheduler = <ThrowOnError extends boolean = false>(
  options?: Options<StartSchedulerData, ThrowOnError>,
): RequestResult<StartSchedulerResponses, StartSchedulerErrors, ThrowOnError> =>
  (options?.client ?? client).get<StartSchedulerResponses, StartSchedulerErrors, ThrowOnError>({
    url: "/api/player/schedule",
    ...options,
  });

/**
 * Play a single sequence
 */
export const runSequence = <ThrowOnError extends boolean = false>(
  options: Options<RunSequenceData, ThrowOnError>,
): RequestResult<RunSequenceResponses, RunSequenceErrors, ThrowOnError> =>
  (options.client ?? client).get<RunSequenceResponses, RunSequenceErrors, ThrowOnError>({
    url: "/api/player/sequence/{sequence}",
    ...options,
  });

/**
 * Stop the player
 */
export const stop = <ThrowOnError extends boolean = false>(
  options?: Options<StopData, ThrowOnError>,
): RequestResult<StopResponses, StopErrors, ThrowOnError> =>
  (options?.client ?? client).get<StopResponses, StopErrors, ThrowOnError>({
    url: "/api/player/stop",
    ...options,
  });

/**
 * Run LED test patterns
 */
export const runTest = <ThrowOnError extends boolean = false>(
  options: Options<RunTestData, ThrowOnError>,
): RequestResult<RunTestResponses, RunTestErrors, ThrowOnError> =>
  (options.client ?? client).post<RunTestResponses, RunTestErrors, ThrowOnError>({
    url: "/api/player/test",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * New playlist
 *
 * Create a new playlist
 */
export const newPlaylist = <ThrowOnError extends boolean = false>(
  options: Options<NewPlaylistData, ThrowOnError>,
): RequestResult<NewPlaylistResponses, NewPlaylistErrors, ThrowOnError> =>
  (options.client ?? client).post<NewPlaylistResponses, NewPlaylistErrors, ThrowOnError>({
    url: "/api/playlist",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Delete a playlist
 *
 * Delete the given playlist
 */
export const delPlaylist = <ThrowOnError extends boolean = false>(
  options: Options<DelPlaylistData, ThrowOnError>,
): RequestResult<DelPlaylistResponses, DelPlaylistErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelPlaylistResponses, DelPlaylistErrors, ThrowOnError>({
    url: "/api/playlist/{playlist}",
    ...options,
  });

/**
 * Get a playlist
 *
 * Read back a playlist
 */
export const getPlaylist = <ThrowOnError extends boolean = false>(
  options: Options<GetPlaylistData, ThrowOnError>,
): RequestResult<GetPlaylistResponses, GetPlaylistErrors, ThrowOnError> =>
  (options.client ?? client).get<GetPlaylistResponses, GetPlaylistErrors, ThrowOnError>({
    url: "/api/playlist/{playlist}",
    ...options,
  });

/**
 * Update a playlist
 *
 * Create or update the given playlist
 */
export const updatePlaylist = <ThrowOnError extends boolean = false>(
  options: Options<UpdatePlaylistData, ThrowOnError>,
): RequestResult<UpdatePlaylistResponses, UpdatePlaylistErrors, ThrowOnError> =>
  (options.client ?? client).put<UpdatePlaylistResponses, UpdatePlaylistErrors, ThrowOnError>({
    url: "/api/playlist/{playlist}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List playlists
 *
 * List the name of all playlists
 */
export const listPlaylists = <ThrowOnError extends boolean = false>(
  options?: Options<ListPlaylistsData, ThrowOnError>,
): RequestResult<ListPlaylistsResponses, ListPlaylistsErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListPlaylistsResponses, ListPlaylistsErrors, ThrowOnError>({
    url: "/api/playlists",
    ...options,
  });

/**
 * List playlists with ID
 *
 * List the playlists with their ID
 */
export const listPlaylistsNumbered = <ThrowOnError extends boolean = false>(
  options?: Options<ListPlaylistsNumberedData, ThrowOnError>,
): RequestResult<ListPlaylistsNumberedResponses, ListPlaylistsNumberedErrors, ThrowOnError> =>
  (options?.client ?? client).get<
    ListPlaylistsNumberedResponses,
    ListPlaylistsNumberedErrors,
    ThrowOnError
  >({ url: "/api/playlists/numbered", ...options });

/**
 * Delete a sequence-editor project
 *
 * Remove a saved project document
 */
export const delProject = <ThrowOnError extends boolean = false>(
  options: Options<DelProjectData, ThrowOnError>,
): RequestResult<DelProjectResponses, DelProjectErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelProjectResponses, DelProjectErrors, ThrowOnError>({
    url: "/api/project/{name}",
    ...options,
  });

/**
 * Get a sequence-editor project
 *
 * Fetch the raw JSON document for a saved project
 */
export const getProject = <ThrowOnError extends boolean = false>(
  options: Options<GetProjectData, ThrowOnError>,
): RequestResult<GetProjectResponses, GetProjectErrors, ThrowOnError> =>
  (options.client ?? client).get<GetProjectResponses, GetProjectErrors, ThrowOnError>({
    url: "/api/project/{name}",
    ...options,
  });

/**
 * Save a sequence-editor project
 *
 * Create or overwrite the raw JSON document for a project
 */
export const saveProject = <ThrowOnError extends boolean = false>(
  options: Options<SaveProjectData, ThrowOnError>,
): RequestResult<SaveProjectResponses, SaveProjectErrors, ThrowOnError> =>
  (options.client ?? client).put<SaveProjectResponses, SaveProjectErrors, ThrowOnError>({
    url: "/api/project/{name}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List all sequence-editor projects
 *
 * List a summary of every saved sequence-editor project (name, audio
 * track, layer count, duration) - not the full documents, which are
 * frontend-shaped and only meaningful once opened in the editor.
 */
export const listProjects = <ThrowOnError extends boolean = false>(
  options?: Options<ListProjectsData, ThrowOnError>,
): RequestResult<ListProjectsResponses, ListProjectsErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListProjectsResponses, ListProjectsErrors, ThrowOnError>({
    url: "/api/projects",
    ...options,
  });

/**
 * New scene
 *
 * Create a new scene
 */
export const newScene = <ThrowOnError extends boolean = false>(
  options: Options<NewSceneData, ThrowOnError>,
): RequestResult<NewSceneResponses, NewSceneErrors, ThrowOnError> =>
  (options.client ?? client).post<NewSceneResponses, NewSceneErrors, ThrowOnError>({
    url: "/api/scene",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Delete a scene
 *
 * Delete the given scene
 */
export const delScene = <ThrowOnError extends boolean = false>(
  options: Options<DelSceneData, ThrowOnError>,
): RequestResult<DelSceneResponses, DelSceneErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelSceneResponses, DelSceneErrors, ThrowOnError>({
    url: "/api/scene/{scene}",
    ...options,
  });

/**
 * List scenes
 *
 * List all scenes
 */
export const listScenes = <ThrowOnError extends boolean = false>(
  options?: Options<ListScenesData, ThrowOnError>,
): RequestResult<ListScenesResponses, ListScenesErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListScenesResponses, ListScenesErrors, ThrowOnError>({
    url: "/api/scenes",
    ...options,
  });

/**
 * Get a scene
 *
 * Read a single scene
 */
export const getScene = <ThrowOnError extends boolean = false>(
  options: Options<GetSceneData, ThrowOnError>,
): RequestResult<GetSceneResponses, GetSceneErrors, ThrowOnError> =>
  (options.client ?? client).get<GetSceneResponses, GetSceneErrors, ThrowOnError>({
    url: "/api/scenes/{scene}",
    ...options,
  });

/**
 * Update a scene
 *
 * Create or update the given scene
 */
export const updateScene = <ThrowOnError extends boolean = false>(
  options: Options<UpdateSceneData, ThrowOnError>,
): RequestResult<UpdateSceneResponses, UpdateSceneErrors, ThrowOnError> =>
  (options.client ?? client).put<UpdateSceneResponses, UpdateSceneErrors, ThrowOnError>({
    url: "/api/scenes/{scene}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * New schedule
 *
 * Create a new schedule
 */
export const newSchedule = <ThrowOnError extends boolean = false>(
  options: Options<NewScheduleData, ThrowOnError>,
): RequestResult<NewScheduleResponses, NewScheduleErrors, ThrowOnError> =>
  (options.client ?? client).post<NewScheduleResponses, NewScheduleErrors, ThrowOnError>({
    url: "/api/schedule",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Delete a schedule
 *
 * Delete the given schedule
 */
export const delSchedule = <ThrowOnError extends boolean = false>(
  options: Options<DelScheduleData, ThrowOnError>,
): RequestResult<DelScheduleResponses, DelScheduleErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelScheduleResponses, DelScheduleErrors, ThrowOnError>({
    url: "/api/schedule/{schedule}",
    ...options,
  });

/**
 * Get a schedule
 *
 * Read back a schedule
 */
export const getSchedule = <ThrowOnError extends boolean = false>(
  options: Options<GetScheduleData, ThrowOnError>,
): RequestResult<GetScheduleResponses, GetScheduleErrors, ThrowOnError> =>
  (options.client ?? client).get<GetScheduleResponses, GetScheduleErrors, ThrowOnError>({
    url: "/api/schedule/{schedule}",
    ...options,
  });

/**
 * Update a schedule
 *
 * Create or update the given schedule
 */
export const updateSchedule = <ThrowOnError extends boolean = false>(
  options: Options<UpdateScheduleData, ThrowOnError>,
): RequestResult<UpdateScheduleResponses, UpdateScheduleErrors, ThrowOnError> =>
  (options.client ?? client).put<UpdateScheduleResponses, UpdateScheduleErrors, ThrowOnError>({
    url: "/api/schedule/{schedule}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List schedules
 *
 * List the name of all schedules
 */
export const listSchedules = <ThrowOnError extends boolean = false>(
  options?: Options<ListSchedulesData, ThrowOnError>,
): RequestResult<ListSchedulesResponses, ListSchedulesErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListSchedulesResponses, ListSchedulesErrors, ThrowOnError>({
    url: "/api/schedules",
    ...options,
  });

/**
 * Delete a sequence
 *
 * Remove a sequence file
 */
export const delSequence = <ThrowOnError extends boolean = false>(
  options: Options<DelSequenceData, ThrowOnError>,
): RequestResult<DelSequenceResponses, DelSequenceErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelSequenceResponses, DelSequenceErrors, ThrowOnError>({
    url: "/api/sequence/{filename}",
    ...options,
  });

/**
 * Get a sequence
 *
 * Download a sequence file
 */
export const getSequence = <ThrowOnError extends boolean = false>(
  options: Options<GetSequenceData, ThrowOnError>,
): RequestResult<GetSequenceResponses, GetSequenceErrors, ThrowOnError> =>
  (options.client ?? client).get<GetSequenceResponses, GetSequenceErrors, ThrowOnError>({
    url: "/api/sequence/{filename}",
    ...options,
  });

/**
 * Update a sequence
 *
 * Update sequence metadata
 */
export const updateSequence = <ThrowOnError extends boolean = false>(
  options: Options<UpdateSequenceData, ThrowOnError>,
): RequestResult<UpdateSequenceResponses, UpdateSequenceErrors, ThrowOnError> =>
  (options.client ?? client).put<UpdateSequenceResponses, UpdateSequenceErrors, ThrowOnError>({
    url: "/api/sequence/{filename}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Bake a sequence-editor project into a playable sequence
 *
 * Accepts the fully-rendered raw channel data for every frame (produced
 * client-side by the sequence editor) and writes it out as a normal `.fseq`
 * file, indistinguishable to the rest of the app from one uploaded from
 * xLights.
 */
export const bakeSequence = <ThrowOnError extends boolean = false>(
  options: Options<BakeSequenceData, ThrowOnError>,
): RequestResult<BakeSequenceResponses, BakeSequenceErrors, ThrowOnError> =>
  (options.client ?? client).post<BakeSequenceResponses, BakeSequenceErrors, ThrowOnError>({
    url: "/api/sequence/{filename}/bake",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Get a sequence's metadata
 *
 * Get the metadata belonging to a sequence
 */
export const getSequenceMeta = <ThrowOnError extends boolean = false>(
  options: Options<GetSequenceMetaData, ThrowOnError>,
): RequestResult<GetSequenceMetaResponses, GetSequenceMetaErrors, ThrowOnError> =>
  (options.client ?? client).get<GetSequenceMetaResponses, GetSequenceMetaErrors, ThrowOnError>(
    { url: "/api/sequence/{filename}/meta", ...options },
  );

/**
 * List all sequences
 *
 * List all sequence files
 */
export const listSequences = <ThrowOnError extends boolean = false>(
  options?: Options<ListSequencesData, ThrowOnError>,
): RequestResult<ListSequencesResponses, ListSequencesErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListSequencesResponses, ListSequencesErrors, ThrowOnError>({
    url: "/api/sequences",
    ...options,
  });

/**
 * Delete a submodel
 *
 * Remove a saved submodel
 */
export const delSubmodel = <ThrowOnError extends boolean = false>(
  options: Options<DelSubmodelData, ThrowOnError>,
): RequestResult<DelSubmodelResponses, DelSubmodelErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelSubmodelResponses, DelSubmodelErrors, ThrowOnError>({
    url: "/api/submodel/{model}/{name}",
    ...options,
  });

/**
 * Get a submodel
 *
 * Fetch a single submodel by its parent model name and submodel name
 */
export const getSubmodel = <ThrowOnError extends boolean = false>(
  options: Options<GetSubmodelData, ThrowOnError>,
): RequestResult<GetSubmodelResponses, GetSubmodelErrors, ThrowOnError> =>
  (options.client ?? client).get<GetSubmodelResponses, GetSubmodelErrors, ThrowOnError>({
    url: "/api/submodel/{model}/{name}",
    ...options,
  });

/**
 * Save a submodel
 *
 * Create or overwrite a submodel. `nodes` is preserved exactly as given -
 * it need not be contiguous, need not cover every node in the model, and
 * may overlap another submodel of the same model.
 */
export const saveSubmodel = <ThrowOnError extends boolean = false>(
  options: Options<SaveSubmodelData, ThrowOnError>,
): RequestResult<SaveSubmodelResponses, SaveSubmodelErrors, ThrowOnError> =>
  (options.client ?? client).put<SaveSubmodelResponses, SaveSubmodelErrors, ThrowOnError>({
    url: "/api/submodel/{model}/{name}",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List all submodels
 *
 * List every saved submodel, across every model. Callers filter by
 * `model` client-side, the same flat-collection pattern `ModelGroup` uses.
 */
export const listSubmodels = <ThrowOnError extends boolean = false>(
  options?: Options<ListSubmodelsData, ThrowOnError>,
): RequestResult<ListSubmodelsResponses, ListSubmodelsErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListSubmodelsResponses, ListSubmodelsErrors, ThrowOnError>({
    url: "/api/submodels",
    ...options,
  });

/**
 * Get system info.
 *
 * Get the high-level system information. This endpoint is used
 * to simulate FPP and make us discoverable by other software such
 * as xLights. Some values are hard-coded to ensure compatibility.
 */
export const systemInfo = <ThrowOnError extends boolean = false>(
  options?: Options<SystemInfoData, ThrowOnError>,
): RequestResult<SystemInfoResponses, unknown, ThrowOnError> =>
  (options?.client ?? client).get<SystemInfoResponses, unknown, ThrowOnError>({
    url: "/api/system/info",
    ...options,
  });

/**
 * Get the pattern of LED colors for the given test
 */
export const getTestPattern = <ThrowOnError extends boolean = false>(
  options: Options<GetTestPatternData, ThrowOnError>,
): RequestResult<GetTestPatternResponses, GetTestPatternErrors, ThrowOnError> =>
  (options.client ?? client).post<GetTestPatternResponses, GetTestPatternErrors, ThrowOnError>({
    url: "/api/test_pattern",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Upload a file
 *
 * Accepts fseq sequences or media files such as
 * images and videos. The uploaded file is automatically
 * sorted into the relevant upload directory so a call to
 * `moveFile` isn't required and will be ignore.
 */
export const fileUpload = <ThrowOnError extends boolean = false>(
  options: Options<FileUploadData, ThrowOnError>,
): RequestResult<FileUploadResponses, FileUploadErrors, ThrowOnError> =>
  (options.client ?? client).post<FileUploadResponses, FileUploadErrors, ThrowOnError>({
    ...formDataBodySerializer,
    url: "/api/upload",
    ...options,
    headers: {
      "Content-Type": null,
      ...options.headers,
    },
  });

/**
 * Run an FPP Command
 *
 * This method isn't really implemented. The only command you
 * can issue is `moveFile` and all that really does is check
 * whether a file exists or not - it doesn't move it because
 * that's handled at upload time.
 */
export const fppCommand = <ThrowOnError extends boolean = false>(
  options: Options<FppCommandData, ThrowOnError>,
): RequestResult<FppCommandResponses, FppCommandErrors, ThrowOnError> =>
  (options.client ?? client).get<FppCommandResponses, FppCommandErrors, ThrowOnError>({
    url: "/fppxml.php",
    ...options,
  });

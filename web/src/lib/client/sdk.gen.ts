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
  ButtonMessageData,
  ButtonMessageErrors,
  ButtonMessageResponses,
  CompareData,
  CompareErrors,
  CompareResponses,
  ConnectBluetoothDeviceData,
  ConnectBluetoothDeviceErrors,
  ConnectBluetoothDeviceResponses,
  CopyData,
  CopyErrors,
  CopyResponses,
  DelButtonData,
  DelButtonErrors,
  DelButtonResponses,
  DelMediaData,
  DelMediaErrors,
  DelMediaResponses,
  DelMeshData,
  DelMeshErrors,
  DelMeshResponses,
  DelPictureData,
  DelPictureErrors,
  DelPictureResponses,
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
  DetachPlaylistData,
  DetachPlaylistErrors,
  DetachPlaylistResponses,
  DisconnectBluetoothDeviceData,
  DisconnectBluetoothDeviceErrors,
  DisconnectBluetoothDeviceResponses,
  DownloadMeshData,
  DownloadMeshErrors,
  DownloadMeshResponses,
  FileUploadData,
  FileUploadErrors,
  FileUploadResponses,
  GetAttentionData,
  GetAttentionErrors,
  GetAttentionResponses,
  GetButtonData,
  GetButtonErrors,
  GetButtonResponses,
  GetCurrentTimeAndTimezoneData,
  GetCurrentTimeAndTimezoneErrors,
  GetCurrentTimeAndTimezoneResponses,
  GetLayoutData,
  GetLayoutErrors,
  GetLayoutResponses,
  GetLogData,
  GetLogErrors,
  GetLogResponses,
  GetManifestData,
  GetManifestErrors,
  GetManifestResponses,
  GetMediaData,
  GetMediaErrors,
  GetMediaResponses,
  GetNowPlayingData,
  GetNowPlayingResponses,
  GetPictureData,
  GetPictureErrors,
  GetPictureFileData,
  GetPictureFileErrors,
  GetPictureFileResponses,
  GetPictureResponses,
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
  GetSequenceFramesData,
  GetSequenceFramesErrors,
  GetSequenceFramesResponses,
  GetSequenceMetaData,
  GetSequenceMetaErrors,
  GetSequenceMetaResponses,
  GetSequenceResponses,
  GetSequenceSyncData,
  GetSequenceSyncErrors,
  GetSequenceSyncResponses,
  GetStatusData,
  GetStatusErrors,
  GetStatusResponses,
  GetSystemData,
  GetSystemResponses,
  GetTestPatternData,
  GetTestPatternErrors,
  GetTestPatternResponses,
  GetVolumeData,
  GetVolumeErrors,
  GetVolumeResponses,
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
  ListMediaDetailsData,
  ListMediaDetailsErrors,
  ListMediaDetailsResponses,
  ListMediaErrors,
  ListMediaResponses,
  ListMeshesData,
  ListMeshesErrors,
  ListMeshesResponses,
  ListPictureFilesData,
  ListPictureFilesErrors,
  ListPictureFilesResponses,
  ListPicturesData,
  ListPicturesErrors,
  ListPicturesResponses,
  ListPlaylistsData,
  ListPlaylistsErrors,
  ListPlaylistsNumberedData,
  ListPlaylistsNumberedErrors,
  ListPlaylistsNumberedResponses,
  ListPlaylistsResponses,
  ListProjectsData,
  ListProjectsErrors,
  ListProjectsResponses,
  ListReceiversData,
  ListReceiversResponses,
  ListScenesData,
  ListScenesErrors,
  ListScenesResponses,
  ListSchedulesData,
  ListSchedulesErrors,
  ListSchedulesResponses,
  ListSequencesData,
  ListSequencesErrors,
  ListSequencesResponses,
  ListTimezonesData,
  ListTimezonesErrors,
  ListTimezonesResponses,
  NewButtonData,
  NewButtonErrors,
  NewButtonKeyData,
  NewButtonKeyErrors,
  NewButtonKeyResponses,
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
  PicturesUsedData,
  PicturesUsedErrors,
  PicturesUsedResponses,
  RenameMediaData,
  RenameMediaErrors,
  RenameMediaResponses,
  RunPlaylistData,
  RunPlaylistErrors,
  RunPlaylistResponses,
  RunSequenceData,
  RunSequenceErrors,
  RunSequenceResponses,
  RunTestData,
  RunTestErrors,
  RunTestResponses,
  SaveLayoutData,
  SaveLayoutErrors,
  SaveLayoutResponses,
  SavePictureData,
  SavePictureErrors,
  SavePictureResponses,
  SaveProjectData,
  SaveProjectErrors,
  SaveProjectResponses,
  SetDefaultAudioDeviceData,
  SetDefaultAudioDeviceErrors,
  SetDefaultAudioDeviceResponses,
  SetProjectPlaylistData,
  SetProjectPlaylistErrors,
  SetProjectPlaylistResponses,
  SetTimezoneData,
  SetTimezoneErrors,
  SetTimezoneResponses,
  SetVolumeData,
  SetVolumeErrors,
  SetVolumeResponses,
  StartSchedulerData,
  StartSchedulerErrors,
  StartSchedulerResponses,
  StopData,
  StopErrors,
  StopResponses,
  TryPressData,
  TryPressErrors,
  TryPressResponses,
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
 * Add a button
 *
 * Gives it the next free ID and a new key, for its firmware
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
 */
export const getButton = <ThrowOnError extends boolean = false>(
  options: Options<GetButtonData, ThrowOnError>,
): RequestResult<GetButtonResponses, GetButtonErrors, ThrowOnError> =>
  (options.client ?? client).get<GetButtonResponses, GetButtonErrors, ThrowOnError>({
    url: "/api/button/{button}",
    ...options,
  });

/**
 * Change a button, or add it with this ID
 *
 * Its key is kept unless one is given. Sync uses this to copy a button with its key.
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
 * Give a button a new key
 *
 * The old key stops working at once
 */
export const newButtonKey = <ThrowOnError extends boolean = false>(
  options: Options<NewButtonKeyData, ThrowOnError>,
): RequestResult<NewButtonKeyResponses, NewButtonKeyErrors, ThrowOnError> =>
  (options.client ?? client).post<NewButtonKeyResponses, NewButtonKeyErrors, ThrowOnError>({
    url: "/api/button/{button}/key",
    ...options,
  });

/**
 * Try a press
 *
 * Does what a kind of press does, as if the button had been pressed
 */
export const tryPress = <ThrowOnError extends boolean = false>(
  options: Options<TryPressData, ThrowOnError>,
): RequestResult<TryPressResponses, TryPressErrors, ThrowOnError> =>
  (options.client ?? client).post<TryPressResponses, TryPressErrors, ThrowOnError>({
    url: "/api/button/{button}/press",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List all buttons
 */
export const listButtons = <ThrowOnError extends boolean = false>(
  options?: Options<ListButtonsData, ThrowOnError>,
): RequestResult<ListButtonsResponses, ListButtonsErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListButtonsResponses, ListButtonsErrors, ThrowOnError>({
    url: "/api/buttons",
    ...options,
  });

/**
 * A message from a button
 *
 * For buttons on the network. The body is a message as in docs/internals/ButtonProtocol.md. A press
 * is answered with its acknowledgement, a status report with 204, or 403 if it's refused.
 */
export const buttonMessage = <ThrowOnError extends boolean = false>(
  options: Options<ButtonMessageData, ThrowOnError>,
): RequestResult<ButtonMessageResponses, ButtonMessageErrors, ThrowOnError> =>
  (options.client ?? client).post<ButtonMessageResponses, ButtonMessageErrors, ThrowOnError>({
    url: "/api/buttons/message",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * List receivers
 *
 * The serial ports buttons are heard through, from the config, and whether each is open
 */
export const listReceivers = <ThrowOnError extends boolean = false>(
  options?: Options<ListReceiversData, ThrowOnError>,
): RequestResult<ListReceiversResponses, unknown, ThrowOnError> =>
  (options?.client ?? client).get<ListReceiversResponses, unknown, ThrowOnError>({
    url: "/api/buttons/receivers",
    ...options,
  });

/**
 * Set default audio device
 *
 * Choose the audio device shows play on. It's kept until it's changed.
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
 * Returns a list of available audio output devices, with the one shows play on marked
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
 * Get the volume
 *
 * The system volume of the device shows play on, or null if it hasn't one LEDPlayr can set
 */
export const getVolume = <ThrowOnError extends boolean = false>(
  options?: Options<GetVolumeData, ThrowOnError>,
): RequestResult<GetVolumeResponses, GetVolumeErrors, ThrowOnError> =>
  (options?.client ?? client).get<GetVolumeResponses, GetVolumeErrors, ThrowOnError>({
    url: "/api/config/audio/volume",
    ...options,
  });

/**
 * Set the volume
 *
 * Set the system volume of the device shows play on, or mute or unmute it
 */
export const setVolume = <ThrowOnError extends boolean = false>(
  options: Options<SetVolumeData, ThrowOnError>,
): RequestResult<SetVolumeResponses, SetVolumeErrors, ThrowOnError> =>
  (options.client ?? client).put<SetVolumeResponses, SetVolumeErrors, ThrowOnError>({
    url: "/api/config/audio/volume",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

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
 * Get the layout
 *
 * Every model, controller and group in the show. A new install has an empty
 * layout.
 */
export const getLayout = <ThrowOnError extends boolean = false>(
  options?: Options<GetLayoutData, ThrowOnError>,
): RequestResult<GetLayoutResponses, GetLayoutErrors, ThrowOnError> =>
  (options?.client ?? client).get<GetLayoutResponses, GetLayoutErrors, ThrowOnError>({
    url: "/api/layout",
    ...options,
  });

/**
 * Save the layout
 *
 * Replaces the whole layout. `revision` must match the saved layout, so that
 * two people editing at once can't undo each other's changes. The player uses
 * the new layout the next time it's started.
 */
export const saveLayout = <ThrowOnError extends boolean = false>(
  options: Options<SaveLayoutData, ThrowOnError>,
): RequestResult<SaveLayoutResponses, SaveLayoutErrors, ThrowOnError> =>
  (options.client ?? client).put<SaveLayoutResponses, SaveLayoutErrors, ThrowOnError>({
    url: "/api/layout",
    ...options,
    headers: {
      "Content-Type": "application/json",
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
 * List audio files, with what plays them
 *
 * Each media file, with its size and length, and the sequences and projects that play it
 */
export const listMediaDetails = <ThrowOnError extends boolean = false>(
  options?: Options<ListMediaDetailsData, ThrowOnError>,
): RequestResult<ListMediaDetailsResponses, ListMediaDetailsErrors, ThrowOnError> =>
  (options?.client ?? client).get<
    ListMediaDetailsResponses,
    ListMediaDetailsErrors,
    ThrowOnError
  >({ url: "/api/media/details", ...options });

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
 * Rename an audio file
 *
 * Gives a media file another name, and the sequences and projects that play it play it
 * by that name
 */
export const renameMedia = <ThrowOnError extends boolean = false>(
  options: Options<RenameMediaData, ThrowOnError>,
): RequestResult<RenameMediaResponses, RenameMediaErrors, ThrowOnError> =>
  (options.client ?? client).post<RenameMediaResponses, RenameMediaErrors, ThrowOnError>({
    url: "/api/media/{filename}/rename",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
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
 * Delete a picture
 */
export const delPicture = <ThrowOnError extends boolean = false>(
  options: Options<DelPictureData, ThrowOnError>,
): RequestResult<DelPictureResponses, DelPictureErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelPictureResponses, DelPictureErrors, ThrowOnError>({
    url: "/api/picture/{name}",
    ...options,
  });

/**
 * Get a picture
 *
 * What a picture's frames are
 */
export const getPicture = <ThrowOnError extends boolean = false>(
  options: Options<GetPictureData, ThrowOnError>,
): RequestResult<GetPictureResponses, GetPictureErrors, ThrowOnError> =>
  (options.client ?? client).get<GetPictureResponses, GetPictureErrors, ThrowOnError>({
    url: "/api/picture/{name}",
    ...options,
  });

/**
 * Save a picture
 *
 * Replaces any picture of the same name. The browser converts the picture to frames,
 * and sends those, a description of them, and the original.
 */
export const savePicture = <ThrowOnError extends boolean = false>(
  options: Options<SavePictureData, ThrowOnError>,
): RequestResult<SavePictureResponses, SavePictureErrors, ThrowOnError> =>
  (options.client ?? client).put<SavePictureResponses, SavePictureErrors, ThrowOnError>({
    ...formDataBodySerializer,
    url: "/api/picture/{name}",
    ...options,
    headers: {
      "Content-Type": null,
      ...options.headers,
    },
  });

/**
 * List a picture's files
 *
 * `picture.json`, the sheets of frames, and the original, as they can be asked for
 * one at a time
 */
export const listPictureFiles = <ThrowOnError extends boolean = false>(
  options: Options<ListPictureFilesData, ThrowOnError>,
): RequestResult<ListPictureFilesResponses, ListPictureFilesErrors, ThrowOnError> =>
  (options.client ?? client).get<
    ListPictureFilesResponses,
    ListPictureFilesErrors,
    ThrowOnError
  >({ url: "/api/picture/{name}/files", ...options });

/**
 * Get one of a picture's files
 *
 * `picture.json`, a sheet of frames such as `frames-0.png`, or the original
 */
export const getPictureFile = <ThrowOnError extends boolean = false>(
  options: Options<GetPictureFileData, ThrowOnError>,
): RequestResult<GetPictureFileResponses, GetPictureFileErrors, ThrowOnError> =>
  (options.client ?? client).get<GetPictureFileResponses, GetPictureFileErrors, ThrowOnError>({
    url: "/api/picture/{name}/{file}",
    ...options,
  });

/**
 * List pictures
 *
 * Every picture, GIF and video, as the frames it was converted to
 */
export const listPictures = <ThrowOnError extends boolean = false>(
  options?: Options<ListPicturesData, ThrowOnError>,
): RequestResult<ListPicturesResponses, ListPicturesErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListPicturesResponses, ListPicturesErrors, ThrowOnError>({
    url: "/api/pictures",
    ...options,
  });

/**
 * Where pictures are used
 *
 * The projects that show each picture, in a Picture or Face clip. Pictures no project
 * shows are left out.
 */
export const picturesUsed = <ThrowOnError extends boolean = false>(
  options?: Options<PicturesUsedData, ThrowOnError>,
): RequestResult<PicturesUsedResponses, PicturesUsedErrors, ThrowOnError> =>
  (options?.client ?? client).get<PicturesUsedResponses, PicturesUsedErrors, ThrowOnError>({
    url: "/api/pictures/used",
    ...options,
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
 * What needs attention
 *
 * Anything that would stop the show looking right, each with where it's put right
 */
export const getAttention = <ThrowOnError extends boolean = false>(
  options?: Options<GetAttentionData, ThrowOnError>,
): RequestResult<GetAttentionResponses, GetAttentionErrors, ThrowOnError> =>
  (options?.client ?? client).get<GetAttentionResponses, GetAttentionErrors, ThrowOnError>({
    url: "/api/player/attention",
    ...options,
  });

/**
 * What's playing
 *
 * What the player is doing, and the sequence it's playing, with how far through it is
 */
export const getNowPlaying = <ThrowOnError extends boolean = false>(
  options?: Options<GetNowPlayingData, ThrowOnError>,
): RequestResult<GetNowPlayingResponses, unknown, ThrowOnError> =>
  (options?.client ?? client).get<GetNowPlayingResponses, unknown, ThrowOnError>({
    url: "/api/player/now",
    ...options,
  });

/**
 * Play a single playlist
 */
export const runPlaylist = <ThrowOnError extends boolean = false>(
  options: Options<RunPlaylistData, ThrowOnError>,
): RequestResult<RunPlaylistResponses, RunPlaylistErrors, ThrowOnError> =>
  (options.client ?? client).post<RunPlaylistResponses, RunPlaylistErrors, ThrowOnError>({
    url: "/api/player/playlist/{playlist}",
    ...options,
  });

/**
 * Start the player scheduling
 */
export const startScheduler = <ThrowOnError extends boolean = false>(
  options?: Options<StartSchedulerData, ThrowOnError>,
): RequestResult<StartSchedulerResponses, StartSchedulerErrors, ThrowOnError> =>
  (options?.client ?? client).post<StartSchedulerResponses, StartSchedulerErrors, ThrowOnError>(
    { url: "/api/player/schedule", ...options },
  );

/**
 * Play a single sequence
 */
export const runSequence = <ThrowOnError extends boolean = false>(
  options: Options<RunSequenceData, ThrowOnError>,
): RequestResult<RunSequenceResponses, RunSequenceErrors, ThrowOnError> =>
  (options.client ?? client).post<RunSequenceResponses, RunSequenceErrors, ThrowOnError>({
    url: "/api/player/sequence/{sequence}",
    ...options,
  });

/**
 * Stop the player
 */
export const stop = <ThrowOnError extends boolean = false>(
  options?: Options<StopData, ThrowOnError>,
): RequestResult<StopResponses, StopErrors, ThrowOnError> =>
  (options?.client ?? client).post<StopResponses, StopErrors, ThrowOnError>({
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
 * Create or update the given playlist. A different name in the body renames it, keeping
 * the schedules that play it.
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
 * Detach a playlist from its project
 *
 * Makes a playlist baked from a project an ordinary one, which baking the project again
 * leaves alone. The next bake makes a new playlist.
 */
export const detachPlaylist = <ThrowOnError extends boolean = false>(
  options: Options<DetachPlaylistData, ThrowOnError>,
): RequestResult<DetachPlaylistResponses, DetachPlaylistErrors, ThrowOnError> =>
  (options.client ?? client).post<DetachPlaylistResponses, DetachPlaylistErrors, ThrowOnError>({
    url: "/api/playlist/{playlist}/detach",
    ...options,
  });

/**
 * List playlists
 *
 * Every playlist, with what it plays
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
 * Update a project's playlist
 *
 * After a project with chapters is baked, makes its playlist play the chapters' sequences,
 * making the playlist if there isn't one. Sequences of chapters that have gone are
 * deleted, unless another playlist plays them.
 */
export const setProjectPlaylist = <ThrowOnError extends boolean = false>(
  options: Options<SetProjectPlaylistData, ThrowOnError>,
): RequestResult<SetProjectPlaylistResponses, SetProjectPlaylistErrors, ThrowOnError> =>
  (options.client ?? client).put<
    SetProjectPlaylistResponses,
    SetProjectPlaylistErrors,
    ThrowOnError
  >({
    url: "/api/project/{name}/playlist",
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
 * Delete a scene
 *
 * Delete the given scene
 */
export const delScene = <ThrowOnError extends boolean = false>(
  options: Options<DelSceneData, ThrowOnError>,
): RequestResult<DelSceneResponses, DelSceneErrors, ThrowOnError> =>
  (options.client ?? client).delete<DelSceneResponses, DelSceneErrors, ThrowOnError>({
    url: "/api/scenes/{scene}",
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
 * Replace the schedule called `schedule` with the one given, which can rename it.
 * One that isn't there is created, unless it's being renamed.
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
 * The body is every frame's channels, one frame after another. Each frame has
 * every node of every model, in the same order as the layout.
 */
export const bakeSequence = <ThrowOnError extends boolean = false>(
  options: Options<BakeSequenceData, ThrowOnError>,
): RequestResult<BakeSequenceResponses, BakeSequenceErrors, ThrowOnError> =>
  (options.client ?? client).post<BakeSequenceResponses, BakeSequenceErrors, ThrowOnError>({
    bodySerializer: null,
    url: "/api/sequence/{filename}/bake",
    ...options,
    headers: {
      "Content-Type": "application/octet-stream",
      ...options.headers,
    },
  });

/**
 * Get some of a sequence's frames
 *
 * Each frame has every light of every model, in the same order as the layout, so
 * frames from any sequence can be mixed with each other. Lights the sequence has no
 * data for are off. The layout's revision is in the `x-layout-revision` header.
 */
export const getSequenceFrames = <ThrowOnError extends boolean = false>(
  options: Options<GetSequenceFramesData, ThrowOnError>,
): RequestResult<GetSequenceFramesResponses, GetSequenceFramesErrors, ThrowOnError> =>
  (options.client ?? client).get<
    GetSequenceFramesResponses,
    GetSequenceFramesErrors,
    ThrowOnError
  >({ url: "/api/sequence/{filename}/frames", ...options });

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
 * What a sequence needs to be copied
 *
 * Its channel map, audio, and the project and layout it was baked from, for copying it
 * to another LEDPlayr
 */
export const getSequenceSync = <ThrowOnError extends boolean = false>(
  options: Options<GetSequenceSyncData, ThrowOnError>,
): RequestResult<GetSequenceSyncResponses, GetSequenceSyncErrors, ThrowOnError> =>
  (options.client ?? client).get<GetSequenceSyncResponses, GetSequenceSyncErrors, ThrowOnError>(
    { url: "/api/sequence/{filename}/sync", ...options },
  );

/**
 * List all sequences
 *
 * Every sequence, with what's known about it
 */
export const listSequences = <ThrowOnError extends boolean = false>(
  options?: Options<ListSequencesData, ThrowOnError>,
): RequestResult<ListSequencesResponses, ListSequencesErrors, ThrowOnError> =>
  (options?.client ?? client).get<ListSequencesResponses, ListSequencesErrors, ThrowOnError>({
    url: "/api/sequences",
    ...options,
  });

/**
 * Compare with another LEDPlayr
 *
 * Asks the other LEDPlayr what it has, and says what's the same, what's different and
 * what's only on one side. Nothing is changed on either.
 */
export const compare = <ThrowOnError extends boolean = false>(
  options: Options<CompareData, ThrowOnError>,
): RequestResult<CompareResponses, CompareErrors, ThrowOnError> =>
  (options.client ?? client).get<CompareResponses, CompareErrors, ThrowOnError>({
    url: "/api/sync/compare",
    ...options,
  });

/**
 * Copy to or from another LEDPlayr
 *
 * Copies each thing whole, replacing it if it's already there. The layout is copied
 * first, then the house, then everything else in the order the comparison lists them.
 * One that fails doesn't stop the rest.
 */
export const copy = <ThrowOnError extends boolean = false>(
  options: Options<CopyData, ThrowOnError>,
): RequestResult<CopyResponses, CopyErrors, ThrowOnError> =>
  (options.client ?? client).post<CopyResponses, CopyErrors, ThrowOnError>({
    url: "/api/sync/copy",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

/**
 * Everything this LEDPlayr has
 *
 * Every file and setting that can be synced, with a hash of each, so that another
 * LEDPlayr can tell what's different. The first call reads every file, so it can be
 * slow.
 */
export const getManifest = <ThrowOnError extends boolean = false>(
  options?: Options<GetManifestData, ThrowOnError>,
): RequestResult<GetManifestResponses, GetManifestErrors, ThrowOnError> =>
  (options?.client ?? client).get<GetManifestResponses, GetManifestErrors, ThrowOnError>({
    url: "/api/sync/manifest",
    ...options,
  });

/**
 * Get information about the device LEDPlayr is running on
 */
export const getSystem = <ThrowOnError extends boolean = false>(
  options?: Options<GetSystemData, ThrowOnError>,
): RequestResult<GetSystemResponses, unknown, ThrowOnError> =>
  (options?.client ?? client).get<GetSystemResponses, unknown, ThrowOnError>({
    url: "/api/system",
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
 * Upload files
 *
 * Accepts FSEQ sequences and audio files, and works out which is which.
 *
 * A sequence has to be for the layout that was imported, as there's no other
 * way to tell which model each channel is for. Another LEDPlayr copying a sequence
 * sends a `sequence` field before it, a `SequenceSync` as JSON, saying which channels
 * are which and what else it needs. A sequence that's playing can't be replaced.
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

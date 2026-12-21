import { type BrowserWindow, type IpcMainInvokeEvent, ipcMain } from "electron"
import { z } from "zod"
import { CHANNELS } from "../shared/channels"
import {
  ChatInputPressSchema,
  ChatInputSessionSchema,
  ClientIdSchema,
  CursorInputSchema,
  FavouritesAddInputSchema,
  FavouritesRemoveInputSchema,
  LiveInputSchema,
  PlaybackProgressGetInputSchema,
  PlaybackProgressRemoveInputSchema,
  PlaybackProgressSaveInputSchema,
  PlayerSessionActionSchema,
  SearchInputSchema,
  VideosInputSchema,
} from "../shared/contracts"
import type { ChatInput } from "./chat-input"
import type { FavouritesStore } from "./favourites-store"
import type { PlaybackProgressStore } from "./playback-progress-store"
import { createPlayerSession, hasPlayerLogin } from "./player-session"
import type { TwitchService } from "./twitch-service"
import {
  activateEmbeddedPlayer,
  restoreShellFullscreen,
  setPlayerFullscreen,
} from "./window-controls"

type IpcOptions = {
  readonly chatInput: Pick<ChatInput, "begin" | "end" | "press">
  readonly favourites: Pick<FavouritesStore, "add" | "list" | "remove">
  readonly mainWindow: BrowserWindow
  readonly playbackProgress: Pick<PlaybackProgressStore, "get" | "list" | "remove" | "save">
  readonly rendererOrigin: string
  readonly runningInSteamGameMode: boolean
  readonly twitch: TwitchService
}

export class InvalidIpcSenderError extends Error {
  public constructor() {
    super("IPC call rejected from an unexpected frame")
    this.name = "InvalidIpcSenderError"
  }
}

export const registerIpc = (options: IpcOptions): void => {
  const playerSession = createPlayerSession(options.mainWindow)
  const authorize = (event: IpcMainInvokeEvent): void => {
    const senderFrame = event.senderFrame
    if (
      senderFrame === null ||
      event.sender.id !== options.mainWindow.webContents.id ||
      senderFrame !== options.mainWindow.webContents.mainFrame ||
      !URL.canParse(senderFrame.url) ||
      new URL(senderFrame.url).origin !== options.rendererOrigin
    ) {
      throw new InvalidIpcSenderError()
    }
  }

  ipcMain.handle(CHANNELS.chatInputBegin, async (event, ...input: unknown[]) => {
    authorize(event)
    const [session] = z.tuple([ChatInputSessionSchema]).parse(input)
    options.chatInput.begin(session)
  })
  ipcMain.handle(CHANNELS.chatInputEnd, async (event, ...input: unknown[]) => {
    authorize(event)
    const [session] = z.tuple([ChatInputSessionSchema]).parse(input)
    options.chatInput.end(session)
  })
  ipcMain.handle(CHANNELS.chatInputPress, async (event, ...input: unknown[]) => {
    authorize(event)
    const [session, action] = ChatInputPressSchema.parse(input)
    await options.chatInput.press(session, action)
  })
  ipcMain.handle(CHANNELS.settingsSnapshot, async (event) => {
    authorize(event)
    return options.twitch.settingsSnapshot()
  })
  ipcMain.handle(CHANNELS.settingsSaveClientId, async (event, input: unknown) => {
    authorize(event)
    const clientId = ClientIdSchema.parse(input)
    if (clientId !== (await options.twitch.settingsSnapshot()).clientId)
      await playerSession("clear")
    return options.twitch.saveClientId(clientId)
  })
  ipcMain.handle(CHANNELS.settingsSaveStartStreamsFullscreen, async (event, input: unknown) => {
    authorize(event)
    return options.twitch.saveStartStreamsFullscreen(z.boolean().parse(input))
  })
  ipcMain.handle(CHANNELS.authSnapshot, async (event) => {
    authorize(event)
    return options.twitch.authSnapshot()
  })
  ipcMain.handle(CHANNELS.authBegin, async (event) => {
    authorize(event)
    return options.twitch.beginAuthorization()
  })
  ipcMain.handle(CHANNELS.authOpenActivation, async (event, ...input: unknown[]) => {
    authorize(event)
    const [flowId] = z.tuple([z.uuid()]).parse(input)
    await playerSession("open", options.twitch.activationUrl(flowId))
  })
  ipcMain.handle(CHANNELS.authHasPlayerLogin, async (event, ...input: unknown[]) => {
    authorize(event)
    z.tuple([]).parse(input)
    return hasPlayerLogin(options.mainWindow)
  })
  ipcMain.handle(CHANNELS.authPlayerSession, async (event, ...input: unknown[]) => {
    authorize(event)
    const [action] = z.tuple([PlayerSessionActionSchema]).parse(input)
    await playerSession(action)
  })
  ipcMain.handle(CHANNELS.authLogout, async (event) => {
    authorize(event)
    await playerSession("clear")
    await options.twitch.logout()
  })
  ipcMain.handle(CHANNELS.catalogLive, async (event, input: unknown) => {
    authorize(event)
    return options.twitch.live(LiveInputSchema.parse(input))
  })
  ipcMain.handle(CHANNELS.catalogFollowed, async (event, input: unknown) => {
    authorize(event)
    return options.twitch.followed(CursorInputSchema.parse(input))
  })
  ipcMain.handle(CHANNELS.catalogFollowedChannels, async (event, input: unknown) => {
    authorize(event)
    return options.twitch.followedChannels(CursorInputSchema.parse(input))
  })
  ipcMain.handle(CHANNELS.catalogTopCategories, async (event, input: unknown) => {
    authorize(event)
    return options.twitch.topCategories(CursorInputSchema.parse(input))
  })
  ipcMain.handle(CHANNELS.catalogSearch, async (event, input: unknown) => {
    authorize(event)
    return options.twitch.search(SearchInputSchema.parse(input))
  })
  ipcMain.handle(CHANNELS.catalogVideos, async (event, input: unknown) => {
    authorize(event)
    return options.twitch.videos(VideosInputSchema.parse(input))
  })
  ipcMain.handle(CHANNELS.favouritesAdd, async (event, ...input: unknown[]) => {
    authorize(event)
    const [entry] = z.tuple([FavouritesAddInputSchema]).parse(input)
    return options.favourites.add(entry)
  })
  ipcMain.handle(CHANNELS.favouritesList, async (event, ...input: unknown[]) => {
    authorize(event)
    z.tuple([]).parse(input)
    return options.favourites.list()
  })
  ipcMain.handle(CHANNELS.favouritesRemove, async (event, ...input: unknown[]) => {
    authorize(event)
    const [login] = z.tuple([FavouritesRemoveInputSchema]).parse(input)
    return options.favourites.remove(login)
  })
  ipcMain.handle(CHANNELS.playbackProgressGet, async (event, ...input: unknown[]) => {
    authorize(event)
    const [videoId] = z.tuple([PlaybackProgressGetInputSchema]).parse(input)
    return options.playbackProgress.get(videoId)
  })
  ipcMain.handle(CHANNELS.playbackProgressList, async (event, ...input: unknown[]) => {
    authorize(event)
    z.tuple([]).parse(input)
    return options.playbackProgress.list()
  })
  ipcMain.handle(CHANNELS.playbackProgressRemove, async (event, ...input: unknown[]) => {
    authorize(event)
    const [videoId] = z.tuple([PlaybackProgressRemoveInputSchema]).parse(input)
    await options.playbackProgress.remove(videoId)
  })
  ipcMain.handle(CHANNELS.playbackProgressSave, async (event, ...input: unknown[]) => {
    authorize(event)
    const [bookmark] = z.tuple([PlaybackProgressSaveInputSchema]).parse(input)
    await options.playbackProgress.save(bookmark)
  })
  ipcMain.handle(CHANNELS.systemActivateEmbeddedPlayer, async (event, input: unknown) => {
    authorize(event)
    return activateEmbeddedPlayer(options.mainWindow.webContents, z.boolean().parse(input))
  })
  ipcMain.handle(CHANNELS.systemIsSteamGameMode, (event) => {
    authorize(event)
    return options.runningInSteamGameMode
  })
  ipcMain.handle(CHANNELS.systemRestoreShellFullscreen, (event) => {
    authorize(event)
    return restoreShellFullscreen(options.mainWindow, options.runningInSteamGameMode)
  })
  ipcMain.handle(CHANNELS.systemSetPlayerFullscreen, (event, input: unknown) => {
    authorize(event)
    return setPlayerFullscreen(
      options.mainWindow,
      z.boolean().parse(input),
      options.runningInSteamGameMode,
    )
  })
}

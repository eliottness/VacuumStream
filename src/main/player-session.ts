import { type BrowserWindow, type Event, type WebContents, WebContentsView } from "electron"
import { PLAYER_LOGIN_BAR_HEIGHT, type PlayerSessionAction } from "../shared/contracts"
import { isAllowedActivationUrl } from "./twitch-requests"

const loginUrl = "https://www.twitch.tv/login"
const turboUrl = "https://www.twitch.tv/subscriptions?tab=turbo"
const loginOrigins = ["https://www.twitch.tv", "https://id.twitch.tv"]

// Twitch owns the sign-in and subscription pages. This view never loads the shell
// preload or reads form contents, account information or subscription status.
const restrictNavigation = (event: Event<{ url: string; isMainFrame: boolean }>): void => {
  if (!event.isMainFrame) return
  const url = URL.parse(event.url)
  if (
    url?.protocol !== "https:" ||
    url.username ||
    url.password ||
    !loginOrigins.includes(url.origin)
  ) {
    event.preventDefault()
  }
}

// Twitch's website and device authorization have independent lifetimes. Only the
// presence of a current player login is reported. No token, identity or Turbo claim.
export const hasPlayerLogin = async (owner: BrowserWindow): Promise<boolean> => {
  try {
    const matches = await owner.webContents.session.cookies.get({
      url: "https://player.twitch.tv/",
      name: "auth-token",
    })
    return matches.some(
      ({ expirationDate }) => expirationDate === undefined || expirationDate > Date.now() / 1000,
    )
  } catch {
    throw new Error("Could not check the saved player login")
  }
}

export const createPlayerSession = (owner: BrowserWindow) => {
  let active: WebContents | undefined
  let close: (() => void) | undefined
  let clearing: Promise<void> | undefined

  const open = async (target: string): Promise<void> => {
    if (close || clearing) throw new Error("Twitch account view is already busy")
    const shell = owner.webContents
    const session = shell.session
    const view = new WebContentsView({
      webPreferences: {
        session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: false,
      },
    })
    const page = view.webContents
    const resize = () => {
      const { width, height } = owner.getContentBounds()
      const y = Math.round(PLAYER_LOGIN_BAR_HEIGHT * shell.getZoomFactor())
      view.setBounds({ x: 0, y, width, height: Math.max(0, height - y) })
    }
    const denyDownload = (event: Event, _item: unknown, source: WebContents) => {
      if (source === page) event.preventDefault()
    }

    // Keep the login in the Game Mode window. The native view sits below a
    // trusted Back button and shares Chromium storage with the official embeds.
    return new Promise<void>((resolve, reject) => {
      const finish = (failed: boolean) => {
        if (close !== dismiss) return
        active = undefined
        close = undefined
        session.off("will-download", denyDownload)
        owner.off("resize", resize)
        owner.off("closed", dismiss)
        shell.off("render-process-gone", dismiss)
        shell.off("did-navigate", dismiss)
        if (!owner.isDestroyed()) owner.contentView.removeChildView(view)
        if (!page.isDestroyed()) page.close()
        if (!shell.isDestroyed()) shell.focus()
        if (failed)
          reject(
            new Error(
              target === turboUrl
                ? "Could not open Twitch Turbo subscriptions"
                : "Could not open Twitch player sign-in",
            ),
          )
        else resolve()
      }
      const dismiss = () => finish(false)
      const fail = () => finish(true)
      active = page
      close = dismiss
      page.setWindowOpenHandler(() => ({ action: "deny" }))
      page.on("will-navigate", restrictNavigation)
      page.on("will-redirect", restrictNavigation)
      page.once("render-process-gone", fail)
      page.once("destroyed", dismiss)
      page.on("before-input-event", (event, input) => {
        if (input.key !== "Escape") return
        event.preventDefault()
        // Wait for release so a held Back cannot also leave Settings.
        if (input.type === "keyUp") dismiss()
      })
      session.on("will-download", denyDownload)
      owner.on("resize", resize)
      owner.once("closed", dismiss)
      shell.once("render-process-gone", dismiss)
      shell.once("did-navigate", dismiss)
      owner.contentView.addChildView(view)
      resize()
      page.focus()
      void page.loadURL(target).catch(fail)
    })
  }

  return async (action: PlayerSessionAction, target = loginUrl): Promise<void> => {
    if (action === "turbo") return open(turboUrl)
    if (action === "open") {
      if (target !== loginUrl && !isAllowedActivationUrl(target))
        throw new Error("Invalid Twitch destination")
      return open(target)
    }
    if (action === "previous" || action === "next" || action === "select") {
      const page = active
      if (!page || page.isDestroyed() || !owner.isFocused() || !page.isFocused()) return
      const url = URL.parse(page.getURL())
      if (url?.protocol !== "https:" || !loginOrigins.includes(url.origin)) return
      // Physical Space activates a checkbox or button on release. Never synthesize text,
      // inspect a field, select an element by name or make a trust decision for the viewer.
      const keyCode = action === "select" ? "Space" : "Tab"
      const modifiers: "shift"[] = action === "previous" ? ["shift"] : []
      page.sendInputEvent({ type: "keyDown", keyCode, modifiers })
      page.sendInputEvent({ type: "keyUp", keyCode, modifiers })
      return
    }
    close?.()
    if (action !== "clear") return
    clearing ??= owner.webContents.session
      .clearData({
        origins: [
          ...loginOrigins,
          "https://twitch.tv",
          "https://passport.twitch.tv",
          "https://player.twitch.tv",
          "https://embed.twitch.tv",
        ],
        originMatchingMode: "origin-in-all-contexts",
      })
      .finally(() => {
        clearing = undefined
      })
    await clearing
  }
}

import { EventEmitter } from "node:events"
import type { BrowserWindow } from "electron"
import { describe, expect, it, vi } from "vitest"
import { createPlayerSession, hasPlayerLogin } from "./player-session"

const View = vi.hoisted(() => vi.fn<new () => object>())
vi.mock("electron", () => ({ WebContentsView: View }))

const fixture = () => {
  const session = Object.assign(new EventEmitter(), {
    cookies: { get: vi.fn() },
    clearData: vi.fn().mockResolvedValue(undefined),
  })
  const shell = Object.assign(new EventEmitter(), {
    focus: vi.fn(),
    getZoomFactor: () => 1,
    isDestroyed: () => false,
    session,
  })
  const page = Object.assign(new EventEmitter(), {
    close: vi.fn(),
    getURL: vi.fn(() => "https://www.twitch.tv/login"),
    isFocused: vi.fn(() => true),
    sendInputEvent: vi.fn(),
    focus: vi.fn(),
    isDestroyed: () => false,
    loadURL: vi.fn().mockResolvedValue(undefined),
    setWindowOpenHandler: vi.fn(),
  })
  const owner = Object.assign(new EventEmitter(), {
    contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    isFocused: vi.fn(() => true),
    getContentBounds: () => ({ height: 720, width: 1280 }),
    isDestroyed: () => false,
    webContents: shell,
  })
  View.mockReset().mockImplementation(
    class {
      public readonly setBounds = vi.fn()
      public readonly webContents = page
    },
  )
  return {
    owner,
    page,
    session,
    shell,
    run: createPlayerSession(owner as unknown as BrowserWindow),
  }
}

describe("Twitch player session", () => {
  it("reports only the presence of a current player login", async () => {
    const { owner, session } = fixture()
    const status = () => hasPlayerLogin(owner as unknown as BrowserWindow)
    for (const [records, expected] of [
      [[], false],
      [[{ expirationDate: 1 }], false],
      [[{ expirationDate: Date.now() / 1000 + 60 }], true],
      [[{}], true],
    ] as const) {
      session.cookies.get.mockResolvedValueOnce(records)
      await expect(status()).resolves.toBe(expected)
    }
    expect(session.cookies.get).toHaveBeenCalledWith({
      url: "https://player.twitch.tv/",
      name: "auth-token",
    })
    session.cookies.get.mockRejectedValueOnce(new Error("private detail"))
    await expect(status()).rejects.toThrow(/^Could not check the saved player login$/)
  })

  it("keeps activation in the Twitch session and limits navigation keys to the focused view", async () => {
    const { run, owner, page } = fixture()
    const url = "https://www.twitch.tv/activate?public=true"
    await expect(run("open", "https://example.com/activate")).rejects.toThrow("Invalid Twitch")
    const done = run("open", url)
    expect(page.loadURL).toHaveBeenCalledWith(url)
    await run("next")
    await run("previous")
    await run("select")
    expect(page.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      { type: "keyDown", keyCode: "Tab", modifiers: [] },
      { type: "keyUp", keyCode: "Tab", modifiers: [] },
      { type: "keyDown", keyCode: "Tab", modifiers: ["shift"] },
      { type: "keyUp", keyCode: "Tab", modifiers: ["shift"] },
      { type: "keyDown", keyCode: "Space", modifiers: [] },
      { type: "keyUp", keyCode: "Space", modifiers: [] },
    ])
    owner.isFocused.mockReturnValueOnce(false)
    await run("select")
    page.isFocused.mockReturnValueOnce(false)
    await run("next")
    page.getURL.mockReturnValueOnce("https://www.twitch.tv.example/")
    await run("next")
    await run("close")
    await done
    await run("select")
    expect(page.sendInputEvent).toHaveBeenCalledTimes(6)
  })

  it.each([
    ["open", "https://www.twitch.tv/login"],
    ["turbo", "https://www.twitch.tv/subscriptions?tab=turbo"],
  ] as const)(
    "shares the player session for %s, restricts navigation and closes on Back release",
    async (action, url) => {
      const { run, page, session, shell, owner } = fixture()
      const done = run(action)
      expect(View).toHaveBeenCalledExactlyOnceWith({
        webPreferences: {
          session,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          devTools: false,
        },
      })
      expect(page.loadURL).toHaveBeenCalledExactlyOnceWith(url)
      expect(page.setWindowOpenHandler.mock.calls[0]?.[0]()).toEqual({ action: "deny" })
      await expect(run("open")).rejects.toThrow("busy")
      await expect(run("turbo")).rejects.toThrow("busy")
      for (const event of ["will-navigate", "will-redirect"]) {
        for (const url of [
          "http://www.twitch.tv/",
          "https://www.twitch.tv.example/",
          "file:///x",
          "https://x@www.twitch.tv/",
          "https://localhost:1234/",
        ]) {
          const preventDefault = vi.fn()
          page.emit(event, { isMainFrame: true, url, preventDefault })
          expect(preventDefault).toHaveBeenCalledOnce()
        }
        const allow = vi.fn()
        page.emit(event, {
          isMainFrame: true,
          url: "https://www.twitch.tv/",
          preventDefault: allow,
        })
        expect(allow).not.toHaveBeenCalled()
      }
      const preventDefault = vi.fn()
      page.emit("before-input-event", { preventDefault }, { type: "keyDown", key: "Escape" })
      expect(page.close).not.toHaveBeenCalled()
      page.emit("before-input-event", { preventDefault }, { type: "keyUp", key: "Escape" })
      await done
      expect(preventDefault).toHaveBeenCalledTimes(2)
      expect(page.close).toHaveBeenCalledOnce()
      expect(shell.focus).toHaveBeenCalledOnce()
      expect(owner.listenerCount("resize")).toBe(0)
      expect(session.listenerCount("will-download")).toBe(0)
      expect(session.clearData).not.toHaveBeenCalled()
      expect(session.cookies.get).not.toHaveBeenCalled()
    },
  )

  it("closes before clearing Twitch data across embed contexts without clearing the shell", async () => {
    const { run, session, page } = fixture()
    const login = run("open")
    await run("clear")
    await login
    expect(page.close).toHaveBeenCalledBefore(session.clearData)
    const options = session.clearData.mock.calls[0]?.[0]
    expect(options.originMatchingMode).toBe("origin-in-all-contexts")
    expect(options.origins).toContain("https://player.twitch.tv")
    expect(options.origins).toContain("https://www.twitch.tv")
    expect(
      options.origins.every((origin: string) => new URL(origin).hostname.endsWith("twitch.tv")),
    ).toBe(true)
  })

  it("recovers from a load failure without exposing navigation details", async () => {
    const { run, page } = fixture()
    page.loadURL.mockRejectedValueOnce(new Error("sensitive URL"))
    await expect(run("open")).rejects.toThrow(/^Could not open Twitch player sign-in$/)
    expect(page.close).toHaveBeenCalledOnce()
    const next = run("open")
    await run("close")
    await next
  })
})

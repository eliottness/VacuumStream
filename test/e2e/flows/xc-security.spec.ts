import { expect, test } from "../support/fixtures"
import { flowTest } from "../support/ledger-test"

test.describe("xc-security device activation", () => {
  test.use({ seed: { bookmarks: [], favourites: [] }, windowSize: { height: 720, width: 1280 } })

  flowTest("F-xc-security-1", async ({ app, controller, window }) => {
    await app.evaluate(({ BrowserWindow }) => {
      const [owner] = BrowserWindow.getAllWindows()
      if (!owner) throw new Error("Missing VacuumStream window")
      const activation = "https://www.twitch.tv/activate"
      // Keep this journey offline and generate a throwaway challenge for each run.
      globalThis.fetch = async (input) => {
        const url = input instanceof Request ? input.url : String(input)
        if (url === "https://id.twitch.tv/oauth2/device")
          return Response.json({
            device_code: crypto.randomUUID(),
            expires_in: 600,
            interval: 30,
            user_code: crypto.randomUUID().slice(0, 8),
            verification_uri: activation,
          })
        if (url === "https://id.twitch.tv/oauth2/token")
          return Response.json({ message: "authorization_pending" }, { status: 400 })
        throw new Error("Unexpected network request")
      }
      owner.webContents.session.protocol.handle("https", (request) =>
        request.url === activation
          ? new Response("<title>Activation fixture</title>", {
              headers: { "Content-Type": "text/html" },
            })
          : new Response(null, { status: 404 }),
      )
    })

    await controller.waitForFocus("nav-home")
    await controller.press("ArrowRight")
    await controller.waitForFocus("home-sign-in")
    await controller.press("Enter")
    await controller.waitForFocus("nav-settings")
    await controller.press("ArrowRight")
    await controller.waitForFocus("settings-sign-in")
    await controller.press("Enter")
    await controller.waitForFocus("settings-open-activation", 30_000)
    await controller.press("Enter")

    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow, WebContentsView }) => {
          const [owner] = BrowserWindow.getAllWindows()
          const child = owner?.contentView.children[0]
          if (!owner || !(child instanceof WebContentsView)) return false
          const page = child.webContents
          return (
            page.session === owner.webContents.session &&
            page.getURL() === "https://www.twitch.tv/activate" &&
            page.getTitle() === "Activation fixture"
          )
        }),
      )
      .toBe(true)
    await app.evaluate(({ BrowserWindow, WebContentsView }) => {
      const child = BrowserWindow.getAllWindows()[0]?.contentView.children[0]
      if (!(child instanceof WebContentsView)) throw new Error("Missing Twitch view")
      child.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" })
      child.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" })
    })
    await expect(window.locator("dialog[open]")).toHaveCount(0)
    await controller.waitForFocus("settings-open-activation")
  })
})

test.describe("xc-security cross-origin chat exit", () => {
  test.use({ seed: { bookmarks: [], favourites: [] }, windowSize: { height: 720, width: 1280 } })

  flowTest("F-xc-security-2", async ({ controller, window }) => {
    await controller.waitForFocus("nav-home")
    await controller.press("ArrowRight")
    await controller.press("ArrowDown")
    await controller.press("Enter")
    await controller.waitForFocus("player-back")

    expect(await controller.travelTo("player-chat", "ArrowRight", 12)).toBe(true)
    await controller.press("Enter")
    await window.waitForSelector(".player-chat iframe")
    await controller.press("ArrowDown")
    await controller.waitForFocus("player-chat-enter")
    await controller.press("Enter")
    await expect.poll(() => controller.focusId(), { timeout: 10_000 }).toBe("IFRAME")

    await window.keyboard.down("Escape")
    await window.keyboard.up("Escape")
    await controller.waitForFocus("player-chat")
    await expect(window.locator('[data-focus-id="player-chat"]')).toBeFocused()
  })
})

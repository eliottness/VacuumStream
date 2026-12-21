import {
  CheckCircleIcon,
  CopyIcon,
  CornersOutIcon,
  SignInIcon,
  SignOutIcon,
} from "@phosphor-icons/react"
import { QRCodeSVG } from "qrcode.react"
import { type ComponentProps, useEffect, useRef, useState } from "react"
import type { AuthSnapshot, SettingsSnapshot } from "../../../shared/contracts"
import { PlayerAccount, usePlayerLogin } from "./PlayerAccount"

type SettingsPanelProps = {
  readonly auth: AuthSnapshot
  readonly onAccountRequest: () => () => boolean
  readonly onAuthChange: (auth: AuthSnapshot) => void
  readonly onHome?: () => void
  readonly onSettingsChange: (settings: SettingsSnapshot, resetAuth: boolean) => void
  readonly settings: SettingsSnapshot
}

type SubmitHandler = NonNullable<ComponentProps<"form">["onSubmit"]>

export const settingsAccountFocusId = (auth: AuthSnapshot): string =>
  auth.kind === "authenticated"
    ? "settings-logout"
    : auth.kind === "authorizing"
      ? "settings-open-activation"
      : "settings-sign-in"

const errorMessage = (error: unknown): string =>
  error instanceof Error && error.message.includes("id.twitch.tv")
    ? "Twitch could not start device sign-in. Check the Client ID and network connection"
    : error instanceof Error
      ? error.message
      : "An unexpected error occurred"

export const SettingsPanel = ({
  auth,
  onAccountRequest,
  onAuthChange,
  onHome,
  onSettingsChange,
  settings,
}: SettingsPanelProps) => {
  const login = usePlayerLogin(onHome)
  const [clientId, setClientId] = useState(settings.clientId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [failedActivation, setFailedActivation] = useState<string>()
  const pending = useRef(false)
  const [preferenceBusy, setPreferenceBusy] = useState(false)
  const preferencePending = useRef(false)
  const accountFocusId = settingsAccountFocusId(auth)
  const needsClientId = (auth.kind === "guest" || auth.kind === "error") && settings.clientId === ""
  const AccountIcon =
    auth.kind === "authenticated"
      ? SignOutIcon
      : auth.kind === "authorizing"
        ? CopyIcon
        : SignInIcon

  useEffect(() => setClientId(settings.clientId), [settings.clientId])

  const save: SubmitHandler = async (event) => {
    event.preventDefault()
    if (pending.current) return
    if (!/^[a-z0-9]{20,64}$/.test(clientId.trim())) {
      setError("Client IDs use 20–64 lowercase letters and numbers")
      return
    }
    pending.current = true
    const isCurrent = onAccountRequest()
    setBusy(true)
    setError("")
    try {
      const nextSettings = await window.vacuumStream.settings.saveClientId(clientId)
      if (isCurrent()) onSettingsChange(nextSettings, nextSettings.clientId !== settings.clientId)
    } catch (caught) {
      if (isCurrent()) setError(errorMessage(caught))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const toggleStartFullscreen = async (): Promise<void> => {
    // aria-disabled keeps controller focus; the ref also blocks clicks before React commits.
    if (preferencePending.current) return
    preferencePending.current = true
    setPreferenceBusy(true)
    setError("")
    try {
      const nextSettings = await window.vacuumStream.settings.saveStartStreamsFullscreen(
        !settings.startStreamsFullscreen,
      )
      onSettingsChange(nextSettings, false)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      preferencePending.current = false
      setPreferenceBusy(false)
    }
  }

  const activateAccount = async (): Promise<void> => {
    // aria-disabled keeps controller focus; the ref also blocks clicks before React commits.
    if (pending.current || needsClientId) return
    pending.current = true
    // App owns currentness across routes; this mount still owns its synchronous click guard.
    const isCurrent = onAccountRequest()
    setBusy(true)
    setError("")
    try {
      if (auth.kind === "authenticated") {
        await window.vacuumStream.auth.logout()
        if (isCurrent()) onAuthChange({ kind: "guest" })
      } else if (auth.kind === "authorizing") {
        setFailedActivation(undefined)
        await login.show({ flowId: auth.challenge.flowId })
      } else {
        const challenge = await window.vacuumStream.auth.begin()
        if (isCurrent()) onAuthChange({ challenge, kind: "authorizing" })
      }
    } catch (caught) {
      if (isCurrent()) {
        if (auth.kind === "authorizing") setFailedActivation(auth.challenge.flowId)
        else setError(errorMessage(caught))
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <main className="settings-panel" id="main-content" tabIndex={-1}>
      <header className="page-heading">
        <span>Account and application</span>
        <h1>Settings</h1>
        <p>Following and the player sign in separately. Use the same Twitch account for both.</p>
      </header>

      <section aria-labelledby="account-heading" className="settings-card">
        <div>
          <h2 id="account-heading">Following and discovery</h2>
          <p>
            {auth.kind === "authenticated"
              ? "Signing out disconnects Following, the player and chat on this device."
              : auth.kind === "authorizing"
                ? "Choose Continue here to use the player’s Twitch account. The QR code connects Following only."
                : "Connect Twitch to browse your followed channels."}
          </p>
        </div>
        <div className={auth.kind === "authorizing" ? "device-code" : "account-status"}>
          {auth.kind === "authenticated" ? <span>Signed in as {auth.displayName}</span> : null}
          {auth.kind === "guest" || auth.kind === "error" ? <span>Signed out</span> : null}
          {auth.kind === "authorizing" ? (
            <div className="device-code__challenge">
              <div>
                <span>Scan to connect Following</span>
                <strong>{auth.challenge.userCode}</strong>
                <span>{auth.challenge.verificationUri}</span>
              </div>
              <div
                aria-label="Scan Twitch activation QR code"
                className="device-code__qr"
                role="img"
              >
                <QRCodeSVG
                  level="M"
                  marginSize={4}
                  size={192}
                  title="Twitch activation link"
                  value={auth.challenge.verificationUri}
                />
              </div>
            </div>
          ) : null}
          <button
            aria-busy={busy}
            aria-disabled={busy || needsClientId}
            className="primary-button"
            data-focus-down="settings-player-login"
            data-focus-id={accountFocusId}
            data-focus-left="nav-settings"
            data-focus-up="nav-settings"
            data-focusable="true"
            onClick={activateAccount}
            type="button"
          >
            <AccountIcon aria-hidden="true" />
            {auth.kind === "authenticated"
              ? "Sign out of Twitch"
              : auth.kind === "authorizing"
                ? "Continue here"
                : "Connect Twitch"}
          </button>
        </div>
      </section>

      <PlayerAccount
        accountId={accountFocusId}
        show={login.show}
        statusKey={`${auth.kind}/${settings.clientId}/${login.revision}`}
      />

      <section aria-labelledby="developer-app-heading" className="settings-card">
        <div>
          <h2 id="developer-app-heading">Twitch application</h2>
          <p>
            Keep the built-in Client ID unless you use your own Twitch app. Changing it signs you
            out of Twitch. Never enter a Client Secret.
          </p>
        </div>
        <form onSubmit={save}>
          <label htmlFor="client-id">Public Client ID</label>
          <div className="field-row">
            <input
              autoComplete="off"
              data-focus-down="settings-save"
              data-focus-id="settings-client-id"
              data-focus-up="settings-turbo"
              data-focusable="true"
              id="client-id"
              onChange={(event) => setClientId(event.currentTarget.value)}
              placeholder="abcdefghijklmnopqrstuvwxyz1234"
              spellCheck="false"
              value={clientId}
            />
            <button
              data-focus-down="settings-start-fullscreen"
              data-focus-id="settings-save"
              data-focus-left="nav-settings"
              data-focus-up="settings-client-id"
              data-focusable="true"
              disabled={busy}
              type="submit"
            >
              <CheckCircleIcon aria-hidden="true" />
              Save
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="playback-heading" className="settings-card">
        <div>
          <h2 id="playback-heading">Playback</h2>
          <p>
            Open every stream with only the video on screen. Press Back, Escape or F to bring the
            controls back.
          </p>
        </div>
        <div className="account-status">
          <button
            aria-busy={preferenceBusy}
            aria-disabled={preferenceBusy}
            aria-pressed={settings.startStreamsFullscreen}
            data-focus-id="settings-start-fullscreen"
            data-focus-left="nav-settings"
            data-focus-up="settings-save"
            data-focusable="true"
            onClick={toggleStartFullscreen}
            type="button"
          >
            <CornersOutIcon aria-hidden="true" />
            Start streams in fullscreen: {settings.startStreamsFullscreen ? "On" : "Off"}
          </button>
        </div>
      </section>
      {login.modal}
      {auth.kind === "authorizing" && failedActivation === auth.challenge.flowId ? (
        <p className="error-message" role="alert">
          Could not open Twitch. Scan the QR code to connect Following.
        </p>
      ) : null}
      {error !== "" ? (
        <p className="error-message" role="alert">
          {error}
        </p>
      ) : null}
      {auth.kind === "error" ? (
        <p className="error-message" role="alert">
          {auth.message}
        </p>
      ) : null}
    </main>
  )
}

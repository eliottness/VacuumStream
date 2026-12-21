import { ArrowLeftIcon, LightningIcon, SignInIcon, SignOutIcon } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"
import { PLAYER_LOGIN_BAR_HEIGHT } from "../../../shared/contracts"
import { type LoginAction, PLAYER_LOGIN_GAMEPAD_EVENT } from "../focus-navigation"

const close = () => window.vacuumStream.auth.playerSession("close")

type PlayerPage = "open" | "turbo"

// Activation, player sign-in and Turbo share the same controller-aware Twitch view.
export const usePlayerLogin = (onHome?: () => void) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState("")
  const [revision, setRevision] = useState(0)

  const show = async (target: PlayerPage | { readonly flowId: string }) => {
    const surface = dialog.current
    if (!surface || surface.open) return
    setError("")
    surface.showModal()
    try {
      if (typeof target === "string") await window.vacuumStream.auth.playerSession(target)
      else await window.vacuumStream.auth.openActivation(target.flowId)
    } finally {
      surface.close()
      setRevision((previous) => previous + 1)
    }
  }

  useEffect(() => {
    const surface = dialog.current
    return () => {
      if (surface?.open) void close().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    const onPress = (event: Event) => {
      if (!dialog.current?.open) return
      const action = (event as CustomEvent<LoginAction>).detail
      if (action === "home") {
        onHome?.()
        return
      }
      if (action !== "next" && action !== "previous" && action !== "select" && action !== "close")
        return
      void window.vacuumStream.auth.playerSession(action).catch(() => {
        setError("Use Tab and Space, or Escape to return.")
      })
    }
    document.addEventListener(PLAYER_LOGIN_GAMEPAD_EVENT, onPress)
    return () => document.removeEventListener(PLAYER_LOGIN_GAMEPAD_EVENT, onPress)
  }, [onHome])

  const dismiss = () => {
    void close().catch(() => setError("Press Escape in Twitch to return."))
  }
  const modal = (
    <dialog
      aria-label="Twitch account"
      className="player-login"
      data-player-login=""
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          dismiss()
        }
        event.stopPropagation()
      }}
      ref={dialog}
    >
      <div style={{ height: PLAYER_LOGIN_BAR_HEIGHT }}>
        <button onClick={dismiss} type="button">
          <ArrowLeftIcon aria-hidden="true" /> B · Settings
        </button>
        <span>
          {error ||
            "LB / RB  Previous / Next   ·   A  Select   ·   Steam + X  Keyboard   ·   View  Home"}
        </span>
      </div>
    </dialog>
  )
  return { modal, revision, show }
}

type PlayerStatus = "checking" | "saved" | "missing" | "unknown"

const statusLabels: Record<PlayerStatus, string> = {
  checking: "Checking player login…",
  saved: "Sign-in saved on this device",
  missing: "Signed out",
  unknown: "Player login status unavailable",
}

const usePlayerStatus = (key: string): PlayerStatus => {
  const [result, setResult] = useState<{ key: string; status: PlayerStatus }>()

  useEffect(() => {
    let active = true
    const check = async () => {
      try {
        const saved = await window.vacuumStream.auth.hasPlayerLogin()
        if (active) setResult({ key, status: saved ? "saved" : "missing" })
      } catch {
        if (active) setResult({ key, status: "unknown" })
      }
    }
    void check()
    const timer = window.setInterval(() => void check(), 60_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [key])

  return result?.key === key ? result.status : "checking"
}

type PlayerAccountProps = {
  readonly statusKey: string
  readonly accountId: string
  readonly show: (page: PlayerPage) => Promise<void>
}

export const PlayerAccount = ({ accountId, show, statusKey }: PlayerAccountProps) => {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [clears, setClears] = useState(0)

  const status = usePlayerStatus(`${statusKey}/${clears}`)
  const saved = status === "saved"
  const checking = status === "checking"
  const Icon = saved ? SignOutIcon : SignInIcon

  const run = async (action: PlayerPage | "clear") => {
    if (pending.current || (checking && action !== "turbo")) return
    pending.current = true
    setBusy(true)
    setError("")
    try {
      if (action !== "clear") await show(action)
      else {
        await window.vacuumStream.auth.playerSession("clear")
        setClears((previous) => previous + 1)
      }
    } catch {
      setError(
        action === "turbo"
          ? "Could not open Twitch’s Turbo page. Check your connection and try again."
          : action === "open"
            ? "Could not load Twitch sign-in. Check your connection and try again."
            : "Could not clear the player session. Try again before switching accounts.",
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="player-account-heading" className="settings-card">
      <div>
        <h2 id="player-account-heading">Player and chat</h2>
        <p>
          {saved
            ? "Signing out here leaves Following unchanged."
            : "Use your Twitch account for video and chat."}
        </p>
      </div>
      <div className="account-status">
        <span role="status">{statusLabels[status]}</span>
        <button
          aria-busy={busy || checking}
          aria-disabled={busy || checking}
          className="primary-button"
          data-focus-down="settings-turbo"
          data-focus-id="settings-player-login"
          data-focus-left="nav-settings"
          data-focus-up={accountId}
          data-focusable="true"
          onClick={() => run(saved ? "clear" : "open")}
          type="button"
        >
          <Icon aria-hidden="true" />
          {saved ? "Sign out of player" : "Sign in to player"}
        </button>
        <button
          aria-disabled={busy}
          aria-haspopup="dialog"
          data-focus-down="settings-client-id"
          data-focus-id="settings-turbo"
          data-focus-left="nav-settings"
          data-focus-up="settings-player-login"
          data-focusable="true"
          onClick={() => run("turbo")}
          type="button"
        >
          <LightningIcon aria-hidden="true" />
          Check Turbo subscription
        </button>
        {error ? <p role="alert">{error}</p> : null}
      </div>
    </section>
  )
}

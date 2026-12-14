"use client"

import * as React from "react"

export type LocalMediaStatus =
  | "idle"
  | "requesting"
  | "active"
  | "denied"
  | "unavailable"

/**
 * Real browser camera & microphone controller via navigator.mediaDevices.getUserMedia.
 * Cleanly stops all hardware tracks on hangup or component unmount.
 */
export function useLocalMedia() {
  const [status, setStatus] = React.useState<LocalMediaStatus>("idle")
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [stream, setStream] = React.useState<MediaStream | null>(null)
  const streamRef = React.useRef<MediaStream | null>(null)

  const stop = React.useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop()
      }
      streamRef.current = null
    }
    setStream(null)
    setStatus("idle")
    setErrorMessage(null)
  }, [])

  const start = React.useCallback(
    async (opts?: { audio?: boolean; video?: boolean }) => {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setStatus("unavailable")
        setErrorMessage(
          "Camera and microphone APIs are unavailable in this browser context."
        )
        return false
      }

      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop()
        }
        streamRef.current = null
      }

      setStatus("requesting")
      setErrorMessage(null)
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: opts?.video ?? true,
          audio: opts?.audio ?? true,
        })
        streamRef.current = mediaStream
        setStream(mediaStream)
        setStatus("active")
        return true
      } catch (err) {
        const name = err instanceof DOMException ? err.name : ""
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setStatus("denied")
          setErrorMessage(
            "Camera/microphone permission was denied. Allow access in your browser bar to enable live video."
          )
        } else {
          setStatus("unavailable")
          setErrorMessage(
            "No camera or microphone was detected on this device. Continuing in audio/notes mode."
          )
        }
        setStream(null)
        return false
      }
    },
    []
  )

  const setMicEnabled = React.useCallback((enabled: boolean) => {
    const active = streamRef.current
    if (!active) return
    for (const track of active.getAudioTracks()) {
      track.enabled = enabled
    }
  }, [])

  const setCamEnabled = React.useCallback((enabled: boolean) => {
    const active = streamRef.current
    if (!active) return
    for (const track of active.getVideoTracks()) {
      track.enabled = enabled
    }
  }, [])

  React.useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop()
        }
        streamRef.current = null
      }
    }
  }, [])

  return {
    stream,
    status,
    errorMessage,
    start,
    stop,
    setMicEnabled,
    setCamEnabled,
  }
}

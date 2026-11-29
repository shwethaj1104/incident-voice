import { useEffect, useRef, useState, useCallback } from "react";
import { api, json } from "./api";
import type { Health } from "../../../packages/contracts";

export function useVoice(
  health: Health | undefined,
  iid: string | null,
  onText: (text: string) => Promise<void>,
  onError: (text: string) => void,
) {
  const [state, setState] = useState("idle");
  const [level, setLevel] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null),
    stream = useRef<MediaStream | null>(null),
    pc = useRef<RTCPeerConnection | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null),
    context = useRef<AudioContext | null>(null),
    raf = useRef(0),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef(0);
  const stop = useCallback(() => {
    generation.current++;
    if (timer.current) clearTimeout(timer.current);
    if (recorder.current?.state === "recording") {
      recorder.current.onstop = null;
      recorder.current.stop();
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    pc.current?.close();
    pc.current = null;
    if (audio.current) {
      audio.current.pause();
      audio.current.src = "";
    }
    cancelAnimationFrame(raf.current);
    void context.current?.close().catch(() => {});
    context.current = null;
    setLevel(0);
    setState("idle");
  }, []);
  useEffect(() => stop, [stop, iid]);
  function meter(source: MediaStream) {
    const ctx = new AudioContext();
    context.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(source).connect(analyser);
    const values = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(values);
      setLevel(values.reduce((a, b) => a + b, 0) / values.length / 128);
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  }
  async function toggle() {
    if (state === "listening" && recorder.current) {
      recorder.current.stop();
      return;
    }
    if (pc.current) {
      stop();
      return;
    }
    stop();
    const current = generation.current;
    try {
      if (!iid) throw new Error("Start an investigation first.");
      if (!health?.configured)
        throw new Error("Configure the selected AI provider in .env first.");
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (current !== generation.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      meter(media);
      if (health.ai_mode === "openai") {
        setState("connecting");
        const peer = new RTCPeerConnection();
        pc.current = peer;
        media.getTracks().forEach((t) => peer.addTrack(t, media));
        audio.current = new Audio();
        audio.current.autoplay = true;
        peer.ontrack = (e) => {
          if (audio.current) audio.current.srcObject = e.streams[0];
        };
        const channel = peer.createDataChannel("oai-events");
        channel.onmessage = (e) => {
          const data = JSON.parse(e.data);
          if (data.type === "input_audio_buffer.speech_started")
            setState("listening");
          if (data.type === "response.created") setState("thinking");
          if (
            data.type === "response.output_audio.delta" ||
            data.type === "output_audio_buffer.started"
          )
            setState("speaking");
          if (data.type === "response.done") setState("listening");
          if (data.type === "error")
            onError(data.error?.message || "Voice connection error");
        };
        peer.onconnectionstatechange = () => {
          if (
            peer.connectionState === "failed" ||
            peer.connectionState === "disconnected"
          ) {
            onError("Voice disconnected. Reconnect to continue.");
            stop();
          }
        };
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        const response = await fetch(`/api/investigations/${iid}/realtime`, {
          method: "POST",
          headers: { "Content-Type": "application/sdp" },
          body: offer.sdp,
        });
        if (!response.ok) throw new Error((await response.json()).detail);
        await peer.setRemoteDescription({
          type: "answer",
          sdp: await response.text(),
        });
        setState("listening");
        timer.current = setTimeout(() => {
          onError("Ten-minute voice session ended. Reconnect to continue.");
          stop();
        }, 600000);
      } else {
        if (!health.local_voice)
          throw new Error(
            "Install local voice dependencies and models with scripts/setup-voice.sh.",
          );
        const rec = new MediaRecorder(media);
        recorder.current = rec;
        const chunks: BlobPart[] = [];
        rec.ondataavailable = (e) => chunks.push(e.data);
        rec.onstop = async () => {
          if (timer.current) clearTimeout(timer.current);
          stream.current?.getTracks().forEach((t) => t.stop());
          cancelAnimationFrame(raf.current);
          setLevel(0);
          setState("thinking");
          const data = new FormData();
          data.append(
            "file",
            new Blob(chunks, { type: rec.mimeType }),
            "speech.webm",
          );
          try {
            const result = await api<{ text: string }>(
              "/api/voice/transcribe",
              { method: "POST", body: data },
            );
            if (current !== generation.current) return;
            if (!result.text.trim())
              throw new Error("No speech detected. Try again.");
            await onText(result.text);
            setState("idle");
          } catch (error) {
            if (current === generation.current) {
              onError((error as Error).message);
              setState("idle");
            }
          }
        };
        rec.start();
        setState("listening");
        timer.current = setTimeout(() => {
          if (rec.state === "recording") rec.stop();
        }, 60000);
      }
    } catch (error) {
      stop();
      onError((error as Error).message);
    }
  }
  async function speak(text: string) {
    if (health?.ai_mode !== "free") return;
    const current = generation.current;
    try {
      const response = await fetch("/api/voice/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: json({ text }),
      });
      if (!response.ok) throw new Error((await response.json()).detail);
      const blob = await response.blob();
      if (current !== generation.current) return;
      const url = URL.createObjectURL(blob);
      audio.current = new Audio(url);
      audio.current.onended = () => {
        URL.revokeObjectURL(url);
        setState("idle");
      };
      setState("speaking");
      await audio.current.play();
    } catch (error) {
      onError((error as Error).message);
      setState("idle");
    }
  }
  return { state, level, toggle, stop, speak };
}

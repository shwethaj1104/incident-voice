import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ReactFlow, Background, Handle, Position } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AreaChart, Area, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import {
  Activity as ActivityIcon,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Clock3,
  Database,
  FileText,
  GitBranch,
  Layers3,
  LoaderCircle,
  Mic,
  Network,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Square,
  TriangleAlert,
  Volume2,
  Zap,
} from "lucide-react";
import type {
  Evidence,
  Health,
  Investigation,
  InvestigationEvent,
  Telemetry,
} from "../../../../../packages/contracts";
import {
  Button,
  Empty,
  Modal,
  Pill,
} from "../../../../../packages/design-system";
import { api, json, clock } from "../../api";
import { useVoice } from "../../useVoice";

import { Metric, RequestTable, EvidenceDetails } from "../../components/Views";
const actionLabel = (action: string) =>
  action === "activate_previous_release"
    ? "Activate previous release"
    : "Restore baseline behavior";
function ServiceNode({
  data,
}: {
  data: { label: string; subtitle: string; state: string; kind: string };
}) {
  return (
    <div className={`service-node ${data.state}`}>
      <Handle type="target" position={Position.Left} />
      <span className="node-icon">
        {data.kind === "database" ? (
          <Database size={21} />
        ) : data.kind === "api" ? (
          <Layers3 size={21} />
        ) : (
          <ShieldCheck size={21} />
        )}
      </span>
      <div>
        <strong>{data.label}</strong>
        <small>{data.subtitle}</small>
      </div>
      <span className={`node-state ${data.state}`} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { service: ServiceNode };

export default function Incident({
  onError,
  health,
  openConnections,
}: {
  onError: (s: string) => void;
  health: Health | undefined;
  openConnections: () => void;
}) {
  const qc = useQueryClient();
  const [iid, setIid] = useState<string | null>(() =>
    localStorage.getItem("iv-investigation"),
  );
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Evidence | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [tab, setTab] = useState("activity");
  const [liveState, setLiveState] = useState("idle");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const autoSpeakRef = useRef(false);
  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);
  const conversation = useQuery({
    queryKey: ["investigation", iid],
    queryFn: () => api<Investigation>(`/api/investigations/${iid}`),
    enabled: !!iid,
  });
  const telemetry = useQuery({
    queryKey: ["telemetry"],
    queryFn: () => api<Telemetry>("/api/telemetry"),
    refetchInterval: 5000,
  });
  const replay = useQuery({
    queryKey: ["replay", iid],
    queryFn: () =>
      api<InvestigationEvent[]>(`/api/investigations/${iid}/replay`),
    enabled: !!iid && tab === "timeline",
  });
  async function start() {
    try {
      voice.stop();
      const row = await api<Investigation>("/api/investigations", {
        method: "POST",
      });
      localStorage.setItem("iv-investigation", row.id);
      setIid(row.id);
      setLiveState("idle");
    } catch (e) {
      onError((e as Error).message);
    }
  }
  async function send(value: string) {
    if (!value.trim()) return;
    try {
      let id = iid;
      if (!id) {
        const row = await api<Investigation>("/api/investigations", {
          method: "POST",
        });
        id = row.id;
        localStorage.setItem("iv-investigation", id);
        setIid(id);
      }
      await api(`/api/investigations/${id}/messages`, {
        method: "POST",
        body: json({ text: value }),
      });
      setText("");
      setLiveState("thinking");
      void qc.invalidateQueries({ queryKey: ["investigation", id] });
    } catch (e) {
      onError((e as Error).message);
    }
  }
  const voice = useVoice(health, iid, send, onError);
  const speakRef = useRef(voice.speak);
  speakRef.current = voice.speak;
  useEffect(() => {
    const handler = () => setIid(localStorage.getItem("iv-investigation"));
    window.addEventListener("investigation-selected", handler);
    return () => window.removeEventListener("investigation-selected", handler);
  }, []);
  useEffect(() => {
    if (!iid) return;
    let alive = true;
    let source: EventSource | undefined;
    async function attach() {
      const last = await api<{ seq: number }[]>(
        `/api/investigations/${iid}/replay`,
      ).catch(() => []);
      if (!alive) return;
      const cursor = last.at(-1)?.seq || 0;
      source = new EventSource(
        `/api/investigations/${iid}/events?after=${cursor}`,
      );
      source.onmessage = (e) => {
        const item = JSON.parse(e.data);
        if (item.kind === "state") setLiveState(item.data.state);
        if (item.kind === "error") {
          onError(item.data.message);
          setLiveState("idle");
        }
        if (
          item.kind === "message" &&
          item.data.role === "assistant" &&
          autoSpeakRef.current
        )
          void speakRef.current(item.data.text);
        void qc.invalidateQueries({ queryKey: ["investigation", iid] });
      };
    }
    void attach();
    return () => {
      alive = false;
      source?.close();
    };
  }, [iid, qc, onError]);
  const data = conversation.data;
  const t = telemetry.data;
  const rows = t?.activity || [];
  const errors = rows.filter((r) => r.status >= 500).length;
  const mean = rows.length
    ? rows.reduce((a, b) => a + b.duration_ms, 0) / rows.length
    : null;
  const active =
    liveState === "thinking" ||
    data?.job?.status === "queued" ||
    data?.job?.status === "running";
  const state =
    voice.state !== "idle" ? voice.state : active ? "thinking" : "idle";
  const nodes = [
    {
      id: "api",
      type: "service",
      position: { x: 35, y: 95 },
      data: {
        label: "Metals API",
        subtitle: t?.health?.version || "No connection",
        state: !t?.health ? "unknown" : errors ? "degraded" : "healthy",
        kind: "api",
      },
    },
    {
      id: "db",
      type: "service",
      position: { x: 355, y: 20 },
      data: {
        label: "MongoDB",
        subtitle: "Draft persistence",
        state: t?.health?.database || "unknown",
        kind: "database",
      },
    },
    {
      id: "validation",
      type: "service",
      position: { x: 355, y: 165 },
      data: {
        label: "Product validator",
        subtitle: "Local dependency",
        state: t?.health?.upstream || "unknown",
        kind: "validation",
      },
    },
  ];
  const edges = [
    { id: "a", source: "api", target: "db", animated: rows.length > 0 },
    { id: "b", source: "api", target: "validation", animated: rows.length > 0 },
  ];
  async function approve() {
    if (!confirm || !iid) return;
    setBusy(true);
    try {
      const result = await api<{ outcome: string }>(
        `/api/investigations/${iid}/proposals/${confirm}/approve`,
        { method: "POST" },
      );
      onError(`Recovery verification: ${result.outcome.replaceAll("_", " ")}`);
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ["investigation", iid] });
      void qc.invalidateQueries({ queryKey: ["telemetry"] });
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const chart = rows
    .slice(0, 30)
    .reverse()
    .map((r) => ({ time: clock(r.created_at), latency: r.duration_ms }));
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="mini-line" />
            VOICE-LED OPERATIONS
          </div>
          <h1>
            Investigation <span>room.</span>
          </h1>
          <p className="subtitle">
            PulseAPI Metals <span className="separator">/</span> Local
            investigation room
          </p>
        </div>
        <Button onClick={start}>
          <Plus size={17} />
          New investigation
        </Button>
      </div>
      {!health?.configured && (
        <button className="setup-strip" onClick={openConnections}>
          <span>
            <Settings2 size={17} />
            Connect your{" "}
            {health?.ai_mode === "openai" ? "OpenAI" : "OpenRouter"} key to
            start investigating.
          </span>
          <ArrowRight size={17} />
        </button>
      )}
      <div className="metrics-grid">
        <Metric
          label="Requests observed"
          value={String(rows.length)}
          detail="Latest request window"
          icon={<ActivityIcon size={18} />}
        />
        <Metric
          label="Error rate"
          value={
            rows.length ? `${Math.round((errors / rows.length) * 100)}%` : "—"
          }
          detail={
            rows.length ? `${errors} failed requests` : "Awaiting requests"
          }
          icon={<Zap size={18} />}
          warn={errors > 0}
        />
        <Metric
          label="Mean response"
          value={mean !== null ? `${Math.round(mean)}` : "—"}
          unit={mean !== null ? "ms" : ""}
          detail="Measured business requests"
          icon={<Clock3 size={18} />}
        />
        <Metric
          label="Release"
          value={t?.health?.version || "—"}
          detail="Local application version"
          icon={<GitBranch size={18} />}
          compact
        />
      </div>
      <div className="investigation-grid">
        <div className="signal-column">
          <section className="panel topology-panel">
            <div className="panel-heading">
              <h2>
                <Network size={17} />
                Service map
              </h2>
              <Pill tone={t?.health ? "blue" : "neutral"}>
                {t?.health ? "Connected" : "Unavailable"}
              </Pill>
            </div>
            <div className="topology">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                nodesDraggable={false}
                nodesConnectable={false}
                zoomOnScroll={false}
                panOnDrag={false}
                proOptions={{ hideAttribution: true }}
              >
                <Background gap={20} size={1} />
              </ReactFlow>
            </div>
            <div className="topology-legend">
              <span>
                <i className="legend-dot green" />
                Reachable
              </span>
              <span>
                <i className="legend-dot amber" />
                Errors observed
              </span>
              <span className="legend-note">
                {t?.sources.prometheus
                  ? "Prometheus connected"
                  : "Prometheus unavailable"}
              </span>
            </div>
          </section>
          <section className="panel latency-panel">
            <div className="panel-heading">
              <h2>Response latency</h2>
              <span className="small-label">Latest 30 requests · ms</span>
            </div>
            <div className="chart">
              {chart.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chart}>
                    <defs>
                      <linearGradient
                        id="latencyFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#648aab"
                          stopOpacity={0.35}
                        />
                        <stop
                          offset="100%"
                          stopColor="#648aab"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="time"
                      minTickGap={70}
                      tick={{ fontSize: 11, fill: "#8090a0" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--line)",
                        borderRadius: 10,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="latency"
                      stroke="#648aab"
                      strokeWidth={2}
                      fill="url(#latencyFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <Empty>
                  Request latency appears when PulseAPI receives traffic.
                </Empty>
              )}
            </div>
          </section>
          <section className="panel evidence-panel">
            <div className="panel-heading">
              <div className="tabs">
                <button
                  className={tab === "activity" ? "active" : ""}
                  onClick={() => setTab("activity")}
                >
                  API activity <span>{rows.length}</span>
                </button>
                <button
                  className={tab === "evidence" ? "active" : ""}
                  onClick={() => setTab("evidence")}
                >
                  Evidence <span>{data?.evidence.length || 0}</span>
                </button>
                <button
                  className={tab === "releases" ? "active" : ""}
                  onClick={() => setTab("releases")}
                >
                  Releases
                </button>
                <button
                  className={tab === "timeline" ? "active" : ""}
                  onClick={() => setTab("timeline")}
                >
                  Timeline
                </button>
              </div>
            </div>
            {tab === "activity" ? (
              <RequestTable rows={rows.slice(0, 6)} />
            ) : tab === "evidence" ? (
              <div className="evidence-list">
                {iid && (
                  <button
                    onClick={() => {
                      void api(`/api/investigations/${iid}/inspect`, {
                        method: "POST",
                      })
                        .then(() =>
                          qc.invalidateQueries({
                            queryKey: ["investigation", iid],
                          }),
                        )
                        .catch((e) => onError(e.message));
                    }}
                  >
                    <RefreshCw size={16} />
                    <strong>Collect request logs</strong>
                  </button>
                )}
                {data?.evidence.length ? (
                  data.evidence.map((e) => (
                    <button key={e.id} onClick={() => setSelected(e)}>
                      <span
                        className={`tool-icon ${!e.available ? "failed" : ""}`}
                      >
                        <FileText size={17} />
                      </span>
                      <span>
                        <strong>{e.tool.replaceAll("_", " ")}</strong>
                        <small>
                          {clock(e.created_at)} ·{" "}
                          {e.available
                            ? "Evidence collected"
                            : "Source unavailable"}
                        </small>
                      </span>
                      <ArrowUpRight size={16} />
                    </button>
                  ))
                ) : (
                  <Empty>
                    Evidence collected during your investigation appears here.
                  </Empty>
                )}
              </div>
            ) : tab === "timeline" ? (
              <div className="event-timeline">
                {replay.data?.length ? (
                  replay.data
                    .filter((e) => e.kind !== "usage")
                    .map((e) => (
                      <div key={e.seq}>
                        <span className="timeline-dot" />
                        <div>
                          <strong>{e.kind.replaceAll("_", " ")}</strong>
                          <p>
                            {String(
                              e.data.text ||
                                e.data.message ||
                                e.data.name ||
                                e.data.action ||
                                e.data.outcome ||
                                e.data.state ||
                                "Evidence saved",
                            )}
                          </p>
                          <small>{clock(e.created_at)}</small>
                        </div>
                      </div>
                    ))
                ) : (
                  <Empty>No investigation events yet.</Empty>
                )}
              </div>
            ) : (
              <div className="release-list">
                {t?.releases.length ? (
                  t.releases.map((r, i) => (
                    <div key={i}>
                      <GitBranch size={17} />
                      <strong>{r.version}</strong>
                      <span>{r.kind}</span>
                      <small>{clock(r.created_at)}</small>
                    </div>
                  ))
                ) : (
                  <Empty>No release records available.</Empty>
                )}
              </div>
            )}
          </section>
        </div>
        <section className="panel conversation">
          <div className="panel-heading">
            <h2>
              <AudioLines size={18} />
              Investigation
            </h2>
            <Pill tone={active ? "blue" : "neutral"}>
              {active ? "Investigating" : "Ready"}
            </Pill>
          </div>
          <div
            className="chat-scroll"
            role="log"
            aria-label="Investigation conversation"
          >
            {data?.messages.length ? (
              data.messages.map((m, i) => (
                <div className={`message ${m.role}`} key={i}>
                  <span className="message-label">
                    {m.role === "user" ? "YOU" : "INCIDENTVOICE"}
                  </span>
                  <p>{m.text}</p>
                  {m.role === "assistant" && health?.ai_mode === "free" && (
                    <button
                      className="text-button"
                      onClick={() => void voice.speak(m.text)}
                    >
                      <Volume2 size={13} />
                      Listen
                    </button>
                  )}
                </div>
              ))
            ) : (
              <div className="conversation-empty">
                <div className="voice-emblem">
                  <AudioLines size={38} />
                  <span />
                  <span />
                </div>
                <h3>Let’s follow the signals.</h3>
                <p>
                  Describe what’s failing.
                  <br />
                  I’ll check the evidence.
                </p>
                <div className="starter-prompts">
                  {[
                    "Why are draft saves failing?",
                    "Check latency and recent releases",
                  ].map((prompt) => (
                    <button key={prompt} onClick={() => void send(prompt)}>
                      {prompt}
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {active && (
              <div className="thinking-line">
                <LoaderCircle size={15} className="spin" />
                Gathering operational evidence
              </div>
            )}
            {data?.job?.status === "failed" && (
              <div className="inline-error">
                <TriangleAlert size={15} />
                {data.job.error}
              </div>
            )}
            {data?.proposals.map((p) => (
              <div className="proposal" key={p.id}>
                <div>
                  <ShieldCheck size={17} />
                  <strong>{actionLabel(p.action)}</strong>
                </div>
                <p>
                  {p.result
                    ? `Verification: ${p.result.outcome.replaceAll("_", " ")}`
                    : p.status === "pending"
                      ? "Requires your approval. Applies only to the local lab."
                      : p.status.replaceAll("_", " ")}
                </p>
                {p.status === "pending" && (
                  <Button onClick={() => setConfirm(p.id)} variant="secondary">
                    Review recovery
                    <ArrowRight size={15} />
                  </Button>
                )}
              </div>
            ))}
          </div>
          <div className="voice-dock">
            <div className="voice-status">
              <span
                className={state !== "idle" ? "status-dot pulse" : "status-dot"}
              />
              {state === "idle"
                ? "Ready when you are"
                : state === "listening" && health?.ai_mode === "free"
                  ? "Listening · click mic to send"
                  : state}
              <span className="voice-profile">
                {health?.ai_mode === "openai" ? "REALTIME" : "LOCAL AUDIO"}
              </span>
            </div>
            <div className={`waveform ${state}`} aria-hidden="true">
              {Array.from({ length: 42 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    height:
                      state === "listening"
                        ? `${4 + voice.level * 35 * (0.35 + Math.sin(i * 1.7) ** 2)}px`
                        : state === "thinking"
                          ? `${4 + (i % 5) * 2}px`
                          : "4px",
                    animationDelay: `${i * 20}ms`,
                  }}
                />
              ))}
            </div>
            <div className="voice-buttons">
              <button
                aria-label={
                  state === "listening" ? "Stop recording" : "Start voice"
                }
                className={`mic-button ${state === "listening" ? "recording" : ""}`}
                onClick={() => {
                  if (!iid) {
                    void start();
                    onError(
                      "Investigation created. Press the microphone to begin.",
                    );
                  } else void voice.toggle();
                }}
              >
                {state === "listening" ? (
                  <Square size={18} />
                ) : (
                  <Mic size={21} />
                )}
              </button>
              <button
                className="icon-button"
                aria-label="Interrupt response"
                onClick={() => {
                  voice.stop();
                  setLiveState("idle");
                  if (iid)
                    void api(`/api/investigations/${iid}/cancel`, {
                      method: "POST",
                    })
                      .then(() =>
                        qc.invalidateQueries({
                          queryKey: ["investigation", iid],
                        }),
                      )
                      .catch((e) => onError(e.message));
                }}
              >
                <Square size={16} />
              </button>
              {health?.ai_mode === "free" && (
                <button
                  className={`text-button ${autoSpeak ? "enabled" : ""}`}
                  onClick={() => setAutoSpeak((v) => !v)}
                >
                  <Volume2 size={14} />
                  {autoSpeak ? "Auto-speak on" : "Auto-speak off"}
                </button>
              )}
            </div>
          </div>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
          >
            <input
              aria-label="Investigation message"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ask about this incident…"
              maxLength={4000}
            />
            <button aria-label="Send message" disabled={!text.trim() || active}>
              <Send size={17} />
            </button>
          </form>
        </section>
      </div>
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.tool.replaceAll("_", " ") || "Evidence"}
      >
        {selected && (
          <>
            <div className="evidence-meta">
              <Pill tone={selected.available ? "green" : "amber"}>
                {selected.available ? "Collected" : "Unavailable"}
              </Pill>
              <code>{selected.id.slice(0, 12)}</code>
            </div>
            <EvidenceDetails evidence={selected} />
          </>
        )}
      </Modal>
      <Modal
        open={!!confirm}
        onClose={() => !busy && setConfirm(null)}
        title="Approve local recovery"
        icon={<ShieldCheck size={23} />}
        busy={busy}
      >
        <p className="supporting">
          {actionLabel(
            data?.proposals.find((p) => p.id === confirm)?.action || "",
          )}
          . IncidentVoice will then verify create, read, update, and delete
          requests using a temporary draft.
        </p>
        <div className="modal-actions">
          <Button
            variant="secondary"
            onClick={() => setConfirm(null)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button busy={busy} onClick={() => void approve()}>
            Approve & verify
          </Button>
        </div>
      </Modal>
    </>
  );
}

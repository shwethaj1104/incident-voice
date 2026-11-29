import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import "@xyflow/react/dist/style.css";
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  ChevronRight,
  Gem,
  History,
  LayoutDashboard,
  Settings2,
  Sun,
  Moon,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Health, Investigation } from "../../../packages/contracts";
import { Empty, Modal } from "../../../packages/design-system";
import { api } from "./api";

import { lazy, Suspense } from "react";
const Incident = lazy(() => import("./features/incident/Incident"));
const Metals = lazy(() => import("./features/metals/Metals"));
export function App({ metals = false }: { metals?: boolean }) {
  const [dark, setDark] = useState(
    () => localStorage.getItem("iv-theme") === "dark",
  );
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<"history" | "connections" | null>(null);
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<Health>("/api/health"),
    refetchInterval: 10000,
  });
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("iv-theme", dark ? "dark" : "light");
  }, [dark]);
  return (
    <div className={`shell ${metals ? "metals-shell" : ""}`}>
      <aside className="sidebar">
        <a href={metals ? "http://127.0.0.1:5174" : "/"} className="brand">
          <span className="brand-symbol">
            <AudioLines size={24} />
          </span>
          <span>
            {metals ? "PulseAPI" : "IncidentVoice"}
            <small>{metals ? "METALS LAB" : "OPERATIONS STUDIO"}</small>
          </span>
        </a>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          <button className="nav-item selected" onClick={() => setPanel(null)}>
            <LayoutDashboard size={18} />
            {metals ? "Draft dashboard" : "Investigation"}
            <span className="nav-key">01</span>
          </button>
          <button className="nav-item" onClick={() => setPanel("history")}>
            <History size={18} />
            Investigations
          </button>
          <button className="nav-item" onClick={() => setPanel("connections")}>
            <Settings2 size={18} />
            Connections
          </button>
        </nav>
        <div className="nav-label">APPLICATIONS</div>
        <a
          className="nav-item"
          href={metals ? "http://127.0.0.1:5173" : "http://127.0.0.1:5174"}
          target="_blank"
          rel="noreferrer"
        >
          {metals ? <AudioLines size={18} /> : <Gem size={18} />}{" "}
          {metals ? "IncidentVoice" : "PulseAPI Metals"}
          <ArrowUpRight size={15} />
        </a>
        <div className="sidebar-bottom">
          <div className="environment">
            <span className="status-dot" />
            Local environment<span className="mono">MAC</span>
          </div>
          <div className="profile-mark">
            <span>IV</span>
            <div>
              Development workspace
              <small>
                {health.data?.ai_mode === "openai"
                  ? "OpenAI Realtime"
                  : "Free model profile"}
              </small>
            </div>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            Workspace <ChevronRight size={13} />
            <strong>{metals ? "Metals lab" : "Investigation room"}</strong>
          </div>
          <div className="top-actions">
            <span className="local-tag">
              <span className="status-dot" />
              LOCAL LAB
            </span>
            <button
              className="icon-button"
              onClick={() => setDark((v) => !v)}
              aria-label={dark ? "Use light theme" : "Use dark theme"}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button
              className="icon-button"
              onClick={() => setPanel("connections")}
              aria-label="Connection settings"
            >
              <Settings2 size={18} />
            </button>
          </div>
        </header>
        <main>
          {notice && (
            <div className="notice" role="alert">
              <TriangleAlert size={17} />
              <span>{notice}</span>
              <button
                className="icon-button"
                aria-label="Dismiss notification"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <Suspense fallback={<Empty>Loading workspace…</Empty>}>
            {metals ? (
              <Metals onError={setNotice} health={health.data} />
            ) : (
              <Incident
                onError={setNotice}
                health={health.data}
                openConnections={() => setPanel("connections")}
              />
            )}
          </Suspense>
          <footer className="page-footer">
            <span>
              <span className="status-dot" />{" "}
              {health.data?.database
                ? "MongoDB connected"
                : "MongoDB unavailable"}
            </span>
            <span>INCIDENTVOICE / LOCAL RELIABILITY LAB</span>
          </footer>
        </main>
      </div>
      <Modal
        open={panel === "connections"}
        onClose={() => setPanel(null)}
        title="Connections"
      >
        <div className="connection-list">
          {[
            ["MongoDB", health.data?.database ? "Connected" : "Unavailable"],
            [
              "AI provider",
              health.data?.configured
                ? `${health.data.ai_mode} · configured`
                : "API key required",
            ],
            [
              "Local speech",
              health.data?.ai_mode === "openai"
                ? "Provided by OpenAI"
                : health.data?.local_voice
                  ? "Models installed"
                  : "Run scripts/setup-voice.sh",
            ],
            [
              "GitHub Actions",
              health.data?.github ? health.data.repository : "Not connected",
            ],
          ].map(([name, status]) => (
            <div key={name}>
              <span>{name}</span>
              <strong>{status}</strong>
            </div>
          ))}
        </div>
        <p className="supporting">
          Configure credentials in .env, then restart. AI_MODE selects the
          complete voice profile.
        </p>
      </Modal>
      <Modal
        open={panel === "history"}
        onClose={() => setPanel(null)}
        title="Investigation history"
      >
        <HistoryList
          onSelect={(id) => {
            localStorage.setItem("iv-investigation", id);
            setPanel(null);
            if (metals) window.location.href = "http://127.0.0.1:5173";
            else window.dispatchEvent(new Event("investigation-selected"));
          }}
        />
      </Modal>
    </div>
  );
}

function HistoryList({ onSelect }: { onSelect: (id: string) => void }) {
  const result = useQuery({
    queryKey: ["history"],
    queryFn: () => api<Investigation[]>("/api/investigations"),
  });
  if (result.error) return <Empty>{result.error.message}</Empty>;
  return (
    <div className="history-list">
      {result.data?.length ? (
        result.data.map((row) => (
          <button key={row.id} onClick={() => onSelect(row.id)}>
            <span>
              <strong>{row.title}</strong>
              <small>{new Date(row.created_at).toLocaleString()}</small>
            </span>
            <ArrowRight size={18} />
          </button>
        ))
      ) : (
        <Empty>No investigations yet.</Empty>
      )}
    </div>
  );
}

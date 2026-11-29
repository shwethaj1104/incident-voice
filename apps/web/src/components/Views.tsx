import { useState } from "react";
import type { ReactNode } from "react";
import "@xyflow/react/dist/style.css";
import type { Activity, Evidence } from "../../../../packages/contracts";
import { Empty } from "../../../../packages/design-system";
import { clock } from "../api";

export function Metric({
  label,
  value,
  unit,
  detail,
  icon,
  warn = false,
  compact = false,
}: {
  label: string;
  value: string;
  unit?: string;
  detail: string;
  icon: ReactNode;
  warn?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={`metric ${warn ? "warning" : ""}`}>
      <div className="metric-label">
        {label}
        <span>{icon}</span>
      </div>
      <div className={`metric-value ${compact ? "compact" : ""}`}>
        {value}
        <small>{unit}</small>
      </div>
      <div className="metric-detail">{detail}</div>
    </div>
  );
}

export function RequestTable({ rows }: { rows: Activity[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  if (!rows.length) return <Empty>No requests observed yet.</Empty>;
  return (
    <div className="request-table">
      <div className="request-head">
        <span>REQUEST</span>
        <span>STATUS</span>
        <span>DURATION</span>
        <span>TIME</span>
      </div>
      {rows.map((row) => (
        <div key={row.id}>
          <button
            className="request-row"
            onClick={() => setExpanded((v) => (v === row.id ? null : row.id))}
          >
            <span>
              <code className={`method ${row.method}`}>{row.method}</code>
              <code>{row.path}</code>
            </span>
            <span className={`http-status ${row.status >= 400 ? "bad" : "ok"}`}>
              {row.status}
            </span>
            <span>
              {Math.round(row.duration_ms)}
              <small> ms</small>
            </span>
            <span>{clock(row.created_at)}</span>
          </button>
          {expanded === row.id && (
            <div className="request-detail">
              <code>{row.id}</code>
              <span>
                {row.error || "Request completed"} · {row.version} ·{" "}
                {row.source}
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function EvidenceDetails({ evidence }: { evidence: Evidence }) {
  const data = evidence.result.data;
  const isLogs =
    Array.isArray(data) &&
    data.every(
      (row) =>
        row &&
        typeof row === "object" &&
        "status" in row &&
        "duration_ms" in row,
    );
  const facts =
    data && typeof data === "object" && !Array.isArray(data)
      ? Object.entries(data).filter(
          ([, value]) =>
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean",
        )
      : [];
  return (
    <div className="evidence-content">
      {isLogs ? (
        <RequestTable rows={data as Activity[]} />
      ) : facts.length ? (
        <dl className="evidence-facts">
          {facts.map(([key, value]) => (
            <div key={key}>
              <dt>{key.replaceAll("_", " ")}</dt>
              <dd>{String(value)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <pre className="evidence-json">
          {JSON.stringify(data || evidence.result, null, 2)}
        </pre>
      )}
      <details className="raw-evidence">
        <summary>Raw evidence envelope</summary>
        <pre className="evidence-json">
          {JSON.stringify(evidence.result, null, 2)}
        </pre>
      </details>
    </div>
  );
}

export type DraftInput = {
  metal: "gold" | "silver";
  product: "bar" | "coin";
  purity: "22K" | "24K" | "925" | "999";
  weight: number;
  quantity: number;
};
export type Draft = DraftInput & {
  id: string;
  version: number;
  total_weight: number;
  created_at: string;
  updated_at: string;
};
export type Faults = {
  delay_ms: number;
  timeout: boolean;
  error_rate: number;
  database_failure: boolean;
  traffic: "off" | "low" | "medium" | "high";
  release: "v1.0.0" | "v1.1.0-faulty";
};
export type Activity = {
  id: string;
  created_at: string;
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  version: string;
  error: string | null;
  source: string;
};
export type Health = {
  database: boolean;
  ai_mode: "free" | "openai";
  model: string;
  configured: boolean;
  local_voice: boolean;
  github: boolean;
  repository: string;
};
export type Evidence = {
  id: string;
  tool: string;
  available: boolean;
  created_at: string;
  result: Record<string, unknown>;
};
export type Proposal = {
  id: string;
  action: string;
  status: string;
  evidence_ids: string[];
  expires_at: string;
  result?: { outcome: string };
};
export type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  created_at?: string;
};
export type Investigation = {
  id: string;
  title: string;
  created_at: string;
  messages: ChatMessage[];
  evidence: Evidence[];
  proposals: Proposal[];
  job?: { status: string; error?: string };
};
export type Telemetry = {
  health: {
    status: string;
    database: string;
    upstream: string;
    version: string;
  } | null;
  activity: Activity[];
  releases: { version: string; created_at: string; kind: string }[];
  metrics: { values: [number, string][] }[];
  sources: Record<string, boolean>;
};

export type InvestigationEvent = {
  seq: number;
  kind: string;
  data: Record<string, unknown>;
  created_at: string;
};

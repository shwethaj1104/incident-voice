import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import "@xyflow/react/dist/style.css";
import {
  Activity as ActivityIcon,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Check,
  Circle,
  ChevronDown,
  ChevronRight,
  Gem,
  GitBranch,
  Layers3,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type {
  Activity,
  Draft,
  DraftInput,
  Faults,
  Health,
} from "../../../../../packages/contracts";
import {
  Button,
  Empty,
  Modal,
  Pill,
  SelectField,
} from "../../../../../packages/design-system";
import { api, json } from "../../api";

import { RequestTable } from "../../components/Views";
const defaults: Faults = {
  delay_ms: 0,
  timeout: false,
  error_rate: 0,
  database_failure: false,
  traffic: "low",
  release: "v1.0.0",
};
const draftDefaults: DraftInput = {
  metal: "gold",
  product: "bar",
  purity: "24K",
  weight: 10,
  quantity: 1,
};
export default function Metals({
  onError,
  health,
}: {
  onError: (s: string) => void;
  health: Health | undefined;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<DraftInput>(draftDefaults);
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState("");
  const [deleting, setDeleting] = useState<Draft | null>(null);
  const [activityOpen, setActivityOpen] = useState(true);
  const [ciOpen, setCiOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState("");
  const [dispatchSuccess, setDispatchSuccess] = useState(false);
  const drafts = useQuery({
    queryKey: ["drafts"],
    queryFn: () => api<Draft[]>("/pulse/api/drafts"),
  });
  const activity = useQuery({
    queryKey: ["pulse-activity"],
    queryFn: () => api<Activity[]>("/pulse/api/lab/activity"),
    refetchInterval: 3000,
  });
  const controls = useQuery({
    queryKey: ["controls"],
    queryFn: () => api<Faults>("/pulse/api/lab/controls"),
    refetchInterval: 5000,
  });
  const [config, setConfig] = useState<Faults>(defaults);
  const [dirty, setDirty] = useState(false);
  const [applying, setApplying] = useState(false);
  useEffect(() => {
    if (controls.data && !dirty) setConfig(controls.data);
  }, [controls.data, dirty]);
  const items = drafts.data || [];
  const visible = items.filter((d) =>
    `${d.metal} ${d.product} ${d.purity} ${d.weight}`.includes(
      search.toLowerCase(),
    ),
  );
  const gold = items
      .filter((d) => d.metal === "gold")
      .reduce((n, d) => n + d.total_weight, 0),
    silver = items
      .filter((d) => d.metal === "silver")
      .reduce((n, d) => n + d.total_weight, 0);
  const active =
    controls.data &&
    (controls.data.delay_ms ||
      controls.data.timeout ||
      controls.data.error_rate ||
      controls.data.database_failure ||
      controls.data.release !== defaults.release);
  function change<K extends keyof Faults>(key: K, value: Faults[K]) {
    setConfig((v) => ({ ...v, [key]: value }));
    setDirty(true);
  }
  async function apply(reset = false) {
    setApplying(true);
    try {
      const result = await api<Faults>(
        reset ? "/pulse/api/lab/reset" : "/pulse/api/lab/controls",
        {
          method: reset ? "POST" : "PUT",
          ...(!reset && { body: json(config) }),
        },
      );
      setConfig(result);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ["controls"] });
      await qc.invalidateQueries({ queryKey: ["drafts"] });
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setApplying(false);
    }
  }
  function edit(d?: Draft) {
    setEditing(d?.id || "new");
    setForm(
      d
        ? {
            metal: d.metal,
            product: d.product,
            purity: d.purity,
            weight: d.weight,
            quantity: d.quantity,
          }
        : draftDefaults,
    );
    setRowError("");
  }
  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!editing) return;
    setSaving(true);
    setRowError("");
    try {
      const old = items.find((d) => d.id === editing);
      await api(`/pulse/api/drafts${old ? "/" + old.id : ""}`, {
        method: old ? "PATCH" : "POST",
        body: json({ ...form, ...(old ? { version: old.version } : {}) }),
      });
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ["drafts"] });
      void qc.invalidateQueries({ queryKey: ["pulse-activity"] });
    } catch (error) {
      setRowError((error as Error).message);
      void qc.invalidateQueries({ queryKey: ["pulse-activity"] });
    } finally {
      setSaving(false);
    }
  }
  async function dispatchWorkflow() {
    if (dispatching) return;
    setDispatching(true);
    setDispatchError("");
    try {
      await api("/api/github/dispatch", { method: "POST" });
      setDispatchSuccess(true);
    } catch (error) {
      setDispatchError((error as Error).message);
    } finally {
      setDispatching(false);
    }
  }
  async function remove() {
    if (!deleting) return;
    setSaving(true);
    try {
      await api(
        `/pulse/api/drafts/${deleting.id}?version=${deleting.version}`,
        { method: "DELETE" },
      );
      setDeleting(null);
      await qc.invalidateQueries({ queryKey: ["drafts"] });
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const editor = (
    <div className="inline-editor" key="editor">
      <form
        onSubmit={save}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !saving) setEditing(null);
        }}
      >
        <label>
          Metal
          <SelectField
            label="Metal"
            autoFocus
            value={form.metal}
            disabled={saving}
            onValueChange={(metal) =>
              setForm((v) => ({
                ...v,
                metal,
                purity: metal === "gold" ? "24K" : "999",
              }))
            }
            options={[
              {
                value: "gold",
                label: "Gold",
                icon: <Gem size={16} />,
                tone: "gold",
              },
              {
                value: "silver",
                label: "Silver",
                icon: <Gem size={16} />,
                tone: "silver",
              },
            ]}
          />
        </label>
        <label>
          Product
          <SelectField
            label="Product"
            value={form.product}
            disabled={saving}
            onValueChange={(product) => setForm((v) => ({ ...v, product }))}
            options={[
              { value: "bar", label: "Bar", icon: <Layers3 size={16} /> },
              { value: "coin", label: "Coin", icon: <Circle size={16} /> },
            ]}
          />
        </label>
        <label>
          Purity
          <SelectField
            label="Purity"
            value={form.purity}
            disabled={saving}
            onValueChange={(purity) => setForm((v) => ({ ...v, purity }))}
            options={(form.metal === "gold"
              ? (["24K", "22K"] as const)
              : (["999", "925"] as const)
            ).map((purity) => ({ value: purity, label: purity }))}
          />
        </label>
        <label>
          Weight (g)
          <input
            type="number"
            min="1"
            max="100"
            step="1"
            required
            value={form.weight}
            onChange={(e) =>
              setForm((v) => ({ ...v, weight: e.target.valueAsNumber }))
            }
          />
        </label>
        <label>
          Quantity
          <input
            type="number"
            min="1"
            max="1000"
            step="1"
            required
            value={form.quantity}
            onChange={(e) =>
              setForm((v) => ({ ...v, quantity: e.target.valueAsNumber }))
            }
          />
        </label>
        <div className="editor-total">
          <small>TOTAL</small>
          <strong>
            {Number.isFinite(form.weight * form.quantity)
              ? form.weight * form.quantity
              : "—"}{" "}
            g
          </strong>
        </div>
        <div className="editor-actions">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setEditing(null)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" busy={saving}>
            <Check size={15} />
            Save draft
          </Button>
        </div>
      </form>
      {rowError && (
        <div className="inline-error" role="alert">
          <TriangleAlert size={15} />
          {rowError}
          <span>Values retained. Save to retry.</span>
        </div>
      )}
    </div>
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="metals-title-row">
            <h1>
              Metals <span>collection.</span>
            </h1>
            <span className="title-context">
              PRECIOUS METALS / API PLAYGROUND
            </span>
          </div>
          <p className="subtitle">
            Draft collection <span className="separator">/</span> No purchases
            or payments
          </p>
        </div>
        <a
          className="button secondary"
          href="http://127.0.0.1:5173"
          target="_blank"
          rel="noreferrer"
        >
          <AudioLines size={17} />
          Investigate by voice
          <ArrowUpRight size={15} />
        </a>
      </div>
      <section className="scenario-panel">
        <div className="scenario-head">
          <div>
            <span className="scenario-icon">
              <Settings2 size={18} />
            </span>
            <h2>Scenario controls</h2>
            <Pill tone={active ? "amber" : "green"}>
              {active ? "Faults active" : "Baseline"}
            </Pill>
          </div>
          <div className="scenario-actions">
            <button
              className="text-button"
              onClick={() => void apply(true)}
              disabled={applying}
            >
              <RefreshCw size={14} />
              Reset
            </button>
            <Button
              busy={applying}
              disabled={!dirty}
              onClick={() => void apply()}
            >
              Apply changes
              <ArrowRight size={15} />
            </Button>
          </div>
        </div>
        <div className="controls-grid">
          <label className="range-control">
            <span>
              Response delay
              <strong>{(config.delay_ms / 1000).toFixed(1)}s</strong>
            </span>
            <input
              aria-label="Response delay"
              type="range"
              min="0"
              max="5000"
              step="100"
              value={config.delay_ms}
              onChange={(e) => change("delay_ms", +e.target.value)}
            />
          </label>
          <label className="range-control">
            <span>
              Error rate<strong>{config.error_rate}%</strong>
            </span>
            <input
              aria-label="Error rate"
              type="range"
              min="0"
              max="100"
              value={config.error_rate}
              onChange={(e) => change("error_rate", +e.target.value)}
            />
          </label>
          <label className="switch-control">
            <span>
              API timeout<small>Upstream &gt; 1s</small>
            </span>
            <input
              type="checkbox"
              checked={config.timeout}
              onChange={(e) => change("timeout", e.target.checked)}
            />
            <i />
          </label>
          <label className="switch-control">
            <span>
              DB failure<small>Adapter injection</small>
            </span>
            <input
              type="checkbox"
              checked={config.database_failure}
              onChange={(e) => change("database_failure", e.target.checked)}
            />
            <i />
          </label>
          <label className="select-control">
            Traffic
            <SelectField
              label="Traffic"
              value={config.traffic}
              onValueChange={(value) => change("traffic", value)}
              options={[
                {
                  value: "off",
                  label: "Off",
                  description: "No generated requests",
                  icon: <ActivityIcon size={16} />,
                },
                {
                  value: "low",
                  label: "Low",
                  description: "5-second interval",
                  icon: <ActivityIcon size={16} />,
                },
                {
                  value: "medium",
                  label: "Medium",
                  description: "1-second interval",
                  icon: <ActivityIcon size={16} />,
                },
                {
                  value: "high",
                  label: "High",
                  description: "250ms interval",
                  icon: <ActivityIcon size={16} />,
                },
              ]}
            />
          </label>
          <label className="select-control">
            Local release
            <SelectField
              label="Local release"
              value={config.release}
              onValueChange={(value) => change("release", value)}
              options={[
                {
                  value: "v1.0.0",
                  label: "v1.0.0",
                  description: "Healthy release",
                  icon: <GitBranch size={16} />,
                  tone: "green",
                },
                {
                  value: "v1.1.0-faulty",
                  label: "v1.1.0",
                  description: "Draft validation regression",
                  icon: <GitBranch size={16} />,
                  tone: "amber",
                },
              ]}
            />
          </label>
          <div className="ci-control">
            <span>GitHub Actions</span>
            <Button
              variant="secondary"
              disabled={!health?.github}
              title={
                !health?.github
                  ? "Configure GITHUB_TOKEN to enable"
                  : "Trigger the dedicated failing workflow"
              }
              onClick={() => {
                setDispatchError("");
                setDispatchSuccess(false);
                setCiOpen(true);
              }}
            >
              <GitBranch size={14} />
              {health?.github ? "Run failing CI" : "Not connected"}
            </Button>
          </div>
        </div>
        {controls.error && (
          <div className="inline-error">{controls.error.message}</div>
        )}
      </section>
      <div className="metals-summary">
        <div className="metal-summary gold-summary">
          <div>
            <span className="metal-label">GOLD COLLECTION</span>
            <div className="metal-weight">
              {gold.toLocaleString()}
              <span>g</span>
            </div>
            <span className="metal-count">
              {items.filter((d) => d.metal === "gold").length} saved drafts
            </span>
          </div>
          <div className="bullion-art gold-art" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="metal-summary silver-summary">
          <div>
            <span className="metal-label">SILVER COLLECTION</span>
            <div className="metal-weight">
              {silver.toLocaleString()}
              <span>g</span>
            </div>
            <span className="metal-count">
              {items.filter((d) => d.metal === "silver").length} saved drafts
            </span>
          </div>
          <div className="bullion-art silver-art" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="draft-summary">
          <div className="draft-summary-icon">
            <Layers3 size={23} />
          </div>
          <span>Saved drafts</span>
          <strong>{items.length.toString().padStart(2, "0")}</strong>
          <small>Illustrative metals · no valuation</small>
        </div>
      </div>
      <section className="panel collection-panel">
        <div className="collection-head">
          <div>
            <h2>
              Your draft collection{" "}
              <span className="count-tag">{items.length}</span>
            </h2>
            <span className="small-label">
              Select a row to edit its details.
            </span>
          </div>
          <div className="collection-actions">
            <label className="search-box">
              <Search size={16} />
              <input
                aria-label="Search drafts"
                placeholder="Search collection"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <Button onClick={() => edit()} disabled={!!editing}>
              <Plus size={17} />
              Add item
            </Button>
          </div>
        </div>
        {drafts.error && (
          <div className="collection-error" role="alert">
            <TriangleAlert size={20} />
            <div>
              <strong>Couldn’t load your drafts</strong>
              <p>{drafts.error.message}</p>
            </div>
            <Button
              variant="secondary"
              onClick={() => void drafts.refetch()}
              busy={drafts.isFetching}
            >
              Retry
            </Button>
          </div>
        )}
        <div className="draft-table-wrap">
          <table className="draft-table">
            <thead>
              <tr>
                <th>METAL / PRODUCT</th>
                <th>PURITY</th>
                <th>UNIT WEIGHT</th>
                <th>QUANTITY</th>
                <th>TOTAL WEIGHT</th>
                <th>STATUS</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => (
                <tr
                  className={editing === d.id ? "editing-row" : ""}
                  key={d.id}
                >
                  <td colSpan={editing === d.id ? 7 : 1}>
                    {editing === d.id ? (
                      editor
                    ) : (
                      <button className="metal-name" onClick={() => edit(d)}>
                        <span className={`metal-token ${d.metal}`}>
                          <Gem size={20} />
                        </span>
                        <span>
                          <strong>
                            {d.metal === "gold" ? "Gold" : "Silver"} {d.product}
                          </strong>
                          <small>#{d.id.slice(0, 8).toUpperCase()}</small>
                        </span>
                      </button>
                    )}
                  </td>
                  {editing !== d.id && (
                    <>
                      <td>
                        <button
                          className="cell-edit"
                          aria-label={`Edit ${d.metal} purity`}
                          onClick={() => edit(d)}
                        >
                          {d.purity}
                          <ChevronDown size={11} />
                        </button>
                      </td>
                      <td>
                        <button className="cell-edit" onClick={() => edit(d)}>
                          {d.weight} g
                        </button>
                      </td>
                      <td>
                        <button className="cell-edit" onClick={() => edit(d)}>
                          {d.quantity}
                        </button>
                      </td>
                      <td>
                        <strong>{d.total_weight.toLocaleString()} g</strong>
                      </td>
                      <td>
                        <span className="draft-tag">
                          <span />
                          Draft
                        </span>
                      </td>
                      <td>
                        <button
                          className="icon-button delete-button"
                          aria-label={`Delete ${d.metal} ${d.product}`}
                          onClick={() => setDeleting(d)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editing === "new" && editor}
        {drafts.isPending ? (
          <Empty>
            <LoaderCircle className="spin" size={21} />
            Loading collection
          </Empty>
        ) : !items.length && !editing && !drafts.error ? (
          <div className="collection-empty">
            <span className="metal-token gold">
              <Gem size={25} />
            </span>
            <h3>Your collection starts here.</h3>
            <p>Add gold or silver to save your first draft.</p>
            <Button variant="secondary" onClick={() => edit()}>
              <Plus size={16} />
              Add first item
            </Button>
          </div>
        ) : !!items.length && !visible.length ? (
          <Empty>No drafts match your search.</Empty>
        ) : null}
        <div className="collection-footer">
          <span>
            {visible.length} of {items.length} drafts
          </span>
          <span>
            <ShieldCheck size={13} />
            Drafts only. Nothing is purchased.
          </span>
          <button
            className="text-button"
            onClick={() => void drafts.refetch()}
            disabled={drafts.isFetching}
          >
            <RefreshCw size={13} className={drafts.isFetching ? "spin" : ""} />
            Refresh
          </button>
        </div>
      </section>
      <section className="panel request-panel">
        <button
          className="activity-toggle"
          onClick={() => setActivityOpen((v) => !v)}
          aria-expanded={activityOpen}
        >
          <span>
            <ActivityIcon size={17} />
            Live API activity{" "}
            <span className="count-tag">{activity.data?.length || 0}</span>
          </span>
          <span className="small-label">
            3s refresh{" "}
            {activityOpen ? (
              <ChevronDown size={16} />
            ) : (
              <ChevronRight size={16} />
            )}
          </span>
        </button>
        {activityOpen && (
          <RequestTable rows={activity.data?.slice(0, 8) || []} />
        )}
      </section>
      <Modal
        open={ciOpen}
        onClose={() => setCiOpen(false)}
        busy={dispatching}
        title={dispatchSuccess ? "Workflow requested" : "Run failing CI?"}
        icon={<GitBranch size={23} />}
        description={
          dispatchSuccess
            ? "GitHub accepted the request. The run may take a moment to appear."
            : "Starts the intentional-failure workflow. Your running application stays unchanged."
        }
      >
        <div className="workflow-summary">
          <span className="workflow-summary-icon">
            <GitBranch size={20} />
          </span>
          <div>
            <strong>{health?.repository}</strong>
            <span>
              IncidentVoice checks <span aria-hidden="true">·</span> main
            </span>
          </div>
          <span
            className={`workflow-state ${dispatchSuccess ? "is-success" : ""}`}
          >
            {dispatchSuccess ? <Check size={14} /> : <Circle size={12} />}{" "}
            {dispatchSuccess ? "Requested" : "Manual run"}
          </span>
        </div>
        {dispatchError && (
          <div className="inline-error" role="alert">
            <TriangleAlert size={16} />
            {dispatchError}
          </div>
        )}
        <div className="modal-actions">
          {dispatchSuccess ? (
            <>
              <Button variant="secondary" onClick={() => setCiOpen(false)}>
                Done
              </Button>
              <a
                className="button"
                href={`https://github.com/${health?.repository}/actions`}
                target="_blank"
                rel="noreferrer"
              >
                View runs
                <ArrowUpRight size={15} />
              </a>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                disabled={dispatching}
                onClick={() => setCiOpen(false)}
              >
                Cancel
              </Button>
              <Button
                busy={dispatching}
                onClick={() => void dispatchWorkflow()}
              >
                <GitBranch size={15} />
                {dispatchError ? "Retry workflow" : "Run workflow"}
              </Button>
            </>
          )}
        </div>
      </Modal>
      <Modal
        open={!!deleting}
        onClose={() => !saving && setDeleting(null)}
        title="Delete draft?"
        icon={<Trash2 size={23} />}
        tone="warning"
        busy={saving}
        description={`Remove this ${deleting?.weight || ""} g ${deleting?.metal || ""} ${deleting?.product || ""} from your collection?`}
      >
        <div className="modal-actions">
          <Button
            variant="secondary"
            onClick={() => setDeleting(null)}
            disabled={saving}
          >
            Keep draft
          </Button>
          <Button busy={saving} onClick={() => void remove()}>
            Delete draft
          </Button>
        </div>
      </Modal>
    </>
  );
}

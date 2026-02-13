import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createRoot } from "react-dom/client";
import type { PanelExtensionContext } from "@foxglove/extension";

type Waypoint = { name: string; x: number; y: number; yaw?: number };

const HOLD_MS = 3000;
const PROGRESS_UPDATE_INTERVAL_MS = 16;

// ROS service
const RUN_WAYPOINTS_SERVICE = "/autonomy/run_waypoints";
const CANCEL_WAYPOINTS_SERVICE = "/autonomy/cancel_waypoints";
// Matches your srv request:
// Waypoint[] waypoints
type RunWaypointsRequest = {
  waypoints: Array<{
    name: string;
    x: number;
    y: number;
    // Most ROS msg definitions won't accept "undefined" for a numeric field.
    // If your Waypoint.msg truly has yaw optional (rare), you can change this to `yaw?: number`.
    yaw: number;
  }>;
};

// Matches your srv response:
// bool success
// string message
type RunWaypointsResponse = {
  success?: boolean;
  message?: string;
};

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}

function fmt1(x: number) {
  return Number.isFinite(x) ? x.toFixed(1) : "—";
}

function injectCssOnce() {
  const id = "bocho-autonomy-ui-css";
  if (document.getElementById(id)) return;

  const style = document.createElement("style");
  style.id = id;
  style.textContent = `
    .root { height: 100%; width: 100%; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, "Helvetica Neue", Arial; color: #e8e8e8; }
    .col { display: flex; flex-direction: column; height: 100%; width: 100%; }
    .grow { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; overflow: hidden; }
    .card { border: 1px solid rgba(255,255,255,0.12); border-radius: 14px; background: rgba(255,255,255,0.03); box-shadow: 0 6px 20px rgba(0,0,0,0.25); overflow: hidden; min-height: 0; display: flex; flex-direction: column; }
    .cardHeader { padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.10); display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .title { font-size: 13px; font-weight: 700; }
    .sub { font-size: 11px; opacity: 0.65; }
    .controls { margin-top: 4px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .btn { border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.04); color: #e8e8e8; padding: 6px 10px; border-radius: 10px; font-size: 12px; cursor: pointer; }
    .btn:hover { background: rgba(255,255,255,0.08); }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }

    .tableWrap { flex: 1; min-height: 0; overflow: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    thead th { position: sticky; top: 0; background: rgba(255,255,255,0.06); backdrop-filter: blur(6px); z-index: 1; }
    th, td { padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.08); }
    th { text-align: left; font-weight: 700; font-size: 12px; opacity: 0.9; }
    td.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; text-align: right; }
    tr.alt { background: rgba(255,255,255,0.03); }
    tr:hover { background: rgba(255,255,255,0.06); }

    .footer { margin-top: auto; padding-top: 12px; display: flex; flex-direction: column; gap: 12px; }
    .bigBtn { height: 48px; width: 100%; border-radius: 6px; font-weight: 800; letter-spacing: 0.3px; border: 1px solid rgba(255,255,255,0.12); cursor: pointer; }
    .startReady { background: #1f7a3a; color: white; }
    .startReady:hover { background: #176532; }
    .startActive { background: #145a2a; color: white; box-shadow: 0 0 0 2px rgba(34,197,94,0.35); }
    .stop { position: relative; background: #b42323; color: white; overflow: hidden; }
    .stop:hover { background: #9e1d1d; }
    .stopFill { position: absolute; inset: 0; width: 0%; background: rgba(255,255,255,0.22); transition: width 0.06s linear; }
    .stopText { position: relative; z-index: 1; }

    .status { font-size: 12px; opacity: 0.75; }
    .statusMono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; }
    .error { padding: 10px 12px; color: #ff6b6b; font-size: 12px; font-weight: 700; }
    .hint { font-size: 12px; opacity: 0.75; }

    /* row actions + inline editing */
    .rowActions { width: 42px; text-align: right; padding-right: 8px; }
    .xBtn {
      opacity: 0;
      pointer-events: none;
      border: 1px solid rgba(255,255,255,0.18);
      background: rgba(255,255,255,0.06);
      color: #fff;
      border-radius: 10px;
      width: 28px;
      height: 28px;
      cursor: pointer;
      line-height: 26px;
      text-align: center;
    }
    tr:hover .xBtn { opacity: 1; pointer-events: auto; }
    .xBtn:hover { background: rgba(255,255,255,0.12); }

    .addBtn {
      border: 1px solid rgba(255,255,255,0.14);
      background: #1f7a3a;
      color: white;
      padding: 6px 10px;
      border-radius: 10px;
      font-size: 12px;
      cursor: pointer;
      font-weight: 800;
    }
    .addBtn:hover { background: #176532; }

    .cellBtn {
      width: 100%;
      text-align: inherit;
      background: transparent;
      border: none;
      color: inherit;
      padding: 0;
      cursor: pointer;
    }
    .cellBtn:focus { outline: none; }

    .cellInput {
      width: 100%;
      box-sizing: border-box;
      padding: 6px 8px;
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.18);
      background: rgba(0,0,0,0.25);
      color: #e8e8e8;
    }
  `;
  document.head.appendChild(style);
}

function AutonomyLikePanel({ context }: { context: PanelExtensionContext }) {

  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [isLoadingJson, setIsLoadingJson] = useState<boolean>(false);

  const [isStarted, setIsStarted] = useState<boolean>(false);
  const [srvBusy, setSrvBusy] = useState<boolean>(false);
  const [srvStatus, setSrvStatus] = useState<string>("UI ready (load waypoints manually)");

  // Hold-to-stop
  const [isHoldingStop, setIsHoldingStop] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);

  const holdTimerRef = useRef<number | null>(null);
  const progressTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);

  // Inline editing
  type EditCell = { row: number; field: "name" | "x" | "y" | "yaw" } | null;
  const [editing, setEditing] = useState<EditCell>(null);
  const [editValue, setEditValue] = useState<string>("");

  useEffect(() => {
    injectCssOnce();
  }, []);

  const clearHold = () => {
    setIsHoldingStop(false);
    setHoldProgress(0);

    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    if (progressTimerRef.current) window.clearInterval(progressTimerRef.current);

    holdTimerRef.current = null;
    progressTimerRef.current = null;
  };

  const beginEdit = (row: number, field: "name" | "x" | "y" | "yaw") => {
    const wp = waypoints[row];
    if (!wp) return;

    setEditing({ row, field });
    const v =
      field === "name"
        ? wp.name
        : field === "yaw"
          ? (wp.yaw ?? "")
          : ((wp as any)[field] ?? "");
    setEditValue(String(v));
  };

  const cancelEdit = () => {
    setEditing(null);
    setEditValue("");
  };

  const commitEdit = () => {
    if (!editing) return;
    const { row, field } = editing;

    setWaypoints((prev) => {
      const next = [...prev];
      const wp = next[row];
      if (!wp) return prev;

      if (field === "name") {
        const t = editValue.trim();
        wp.name = t.length > 0 ? t : wp.name;
      } else if (field === "yaw") {
        const t = editValue.trim();
        if (t === "") {
          delete wp.yaw;
        } else {
          const n = Number(t);
          if (Number.isFinite(n)) wp.yaw = n;
        }
      } else {
        const n = Number(editValue);
        if (Number.isFinite(n)) (wp as any)[field] = n;
      }

      next[row] = { ...wp };
      return next;
    });

    setSrvStatus("Waypoint updated");
    cancelEdit();
  };

  const deleteWaypoint = (row: number) => {
    setWaypoints((prev) => prev.filter((_, i) => i !== row));
    setSrvStatus("Waypoint deleted");
    if (editing?.row === row) cancelEdit();
  };

  const addWaypoint = () => {
    setWaypoints((prev) => {
      const idx = prev.length + 1;
      return [...prev, { name: `WP${idx}`, x: 0, y: 0, yaw: 0 }];
    });
    setSrvStatus("Added waypoint");
  };

  const saveWaypointsJsonFile = () => {
    if (waypoints.length === 0) {
      setJsonError("No waypoints to save");
      return;
    }
    const json = JSON.stringify(waypoints, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `waypoints_${new Date().toISOString().split("T")[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const loadWaypointsJsonFileUpload = async (file: File) => {
    try {
      setIsLoadingJson(true);
      setJsonError(null);

      const text = await file.text();
      const loaded = JSON.parse(text);
      if (!Array.isArray(loaded)) throw new Error("JSON must be an array of waypoints");

      const parsed: Waypoint[] = loaded
        .map((w: any, i: number) => ({
          name: w?.name ?? `WP${i + 1}`,
          x: Number(w?.x),
          y: Number(w?.y),
          yaw: w?.yaw !== undefined ? Number(w?.yaw) : undefined,
        }))
        .filter((w) => Number.isFinite(w.x) && Number.isFinite(w.y));

      if (parsed.length === 0) throw new Error("No valid waypoints in JSON file");

      setWaypoints(parsed);
      setSrvStatus(`Loaded ${parsed.length} waypoints from uploaded JSON`);
    } catch (e: any) {
      setJsonError(e?.message ?? "Failed to load JSON");
      setWaypoints([]);
    } finally {
      setIsLoadingJson(false);
    }
  };

  // Convert UI waypoints to srv request format
  const buildRunWaypointsRequest = (): RunWaypointsRequest => {
    return {
      waypoints: waypoints.map((wp) => ({
        name: wp.name ?? "",
        x: Number.isFinite(wp.x) ? wp.x : 0,
        y: Number.isFinite(wp.y) ? wp.y : 0,
        yaw: Number.isFinite(wp.yaw ?? NaN) ? (wp.yaw as number) : 0,
      })),
    };
  };

  // START: call /autonomy/run_waypoints with { waypoints: [...] }
  const sendStart = async () => {
    if (srvBusy) return;
    if (waypoints.length === 0) {
      setSrvStatus("No waypoints loaded");
      return;
    }

    if (!context.callService) {
      setSrvStatus("Service calls not supported by current data source");
      setJsonError("context.callService is undefined (connect via a service-capable bridge)");
      return;
    }

    try {
      setSrvBusy(true);
      setJsonError(null);
      setSrvStatus(`Calling ${RUN_WAYPOINTS_SERVICE}…`);

      const request = buildRunWaypointsRequest();
      const raw = (await context.callService(RUN_WAYPOINTS_SERVICE, request)) as unknown;

      const resp = (raw ?? {}) as RunWaypointsResponse;
      const ok = resp.success === undefined ? true : Boolean(resp.success);
      const msg = resp.message ?? "";

      if (ok) {
        setIsStarted(true);
        setSrvStatus(msg.length > 0 ? msg : "Run started");
      } else {
        setIsStarted(false);
        setSrvStatus(msg.length > 0 ? msg : "Run rejected");
      }
    } catch (e: any) {
      setIsStarted(false);
      setSrvStatus("Service call failed");
      setJsonError(e?.message ?? String(e));
    } finally {
      setSrvBusy(false);
    }
  };
  const sendStop = async () => {
    if (srvBusy || !isStarted) return;

    if (!context.callService) {
      setSrvStatus("Service calls not supported by current data source");
      setJsonError("context.callService is undefined (connect via a service-capable bridge)");
      return;
    }

    try {
      setSrvBusy(true);
      setJsonError(null);
      setSrvStatus(`Calling ${CANCEL_WAYPOINTS_SERVICE}…`);

      // Service does not require request data
      const raw = (await context.callService(CANCEL_WAYPOINTS_SERVICE, {})) as unknown;

      const resp = (raw ?? {}) as RunWaypointsResponse;
      const ok = resp.success === undefined ? true : Boolean(resp.success);
      const msg = resp.message ?? "";

      if (ok) {
        setIsStarted(false);
        setSrvStatus(msg.length > 0 ? msg : "Run cancelled");
      } else {
        setSrvStatus(msg.length > 0 ? msg : "Cancel request rejected");
      }
    } catch (e: any) {
      setSrvStatus("Service call failed");
      setJsonError(e?.message ?? String(e));
    } finally {
      setSrvBusy(false);
    }
  }
  // Hold-to-stop remains UI-only (no cancel service provided)
  const startHoldStop = () => {
    if (!isStarted || isHoldingStop || srvBusy) return;

    setIsHoldingStop(true);
    holdStartRef.current = Date.now();

    holdTimerRef.current = window.setTimeout(() => {
      setSrvBusy(true);
      setSrvStatus("Cancelling...");

      setTimeout(() => {
        setSrvBusy(false);
        setIsStarted(false);
        setSrvStatus("Autonomy Cancelled.");
        clearHold();
        sendStop(); // Call the actual cancel service after the hold completes
      }, 450);
    }, HOLD_MS);

    progressTimerRef.current = window.setInterval(() => {
      const p = (Date.now() - holdStartRef.current) / HOLD_MS;
      setHoldProgress(clamp01(p));
    }, PROGRESS_UPDATE_INTERVAL_MS);
  };

  useEffect(() => {
    return () => clearHold();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="root">
      <div className="col">
        <div className="grow">
          <div className="card">
            <div className="cardHeader">
              <div style={{ width: "100%" }}>
                <div className="title">Remaining Waypoints</div>

                <div className="controls">
                  <div className="sub">
                    Load waypoints set.
                  </div>

                  <button className="addBtn" onClick={addWaypoint}>
                    + Add
                  </button>

                  <button className="btn" onClick={saveWaypointsJsonFile} disabled={waypoints.length === 0}>
                    Save JSON
                  </button>

                  <label className="btn" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    Load JSON
                    <input
                      type="file"
                      accept=".json"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void loadWaypointsJsonFileUpload(f);
                        e.currentTarget.value = "";
                      }}
                    />
                  </label>

                  {isLoadingJson && <span className="hint">Loading…</span>}
                </div>
              </div>
            </div>

            {jsonError ? (
              <div className="error">{jsonError}</div>
            ) : (
              <div className="tableWrap">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: "36%" }}>Name</th>
                      <th style={{ width: "18%", textAlign: "right" }}>X</th>
                      <th style={{ width: "18%", textAlign: "right" }}>Y</th>
                      <th style={{ width: "18%", textAlign: "right" }}>Yaw</th>
                      <th className="rowActions"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {waypoints.map((wp, i) => {
                      const isEditing = (field: "name" | "x" | "y" | "yaw") =>
                        editing?.row === i && editing?.field === field;

                      const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
                        if (e.key === "Enter") commitEdit();
                        if (e.key === "Escape") cancelEdit();
                      };

                      const renderCell = (field: "name" | "x" | "y" | "yaw", alignRight?: boolean) => {
                        const editingThis = isEditing(field);

                        const display =
                          field === "name"
                            ? wp.name
                            : field === "yaw"
                              ? (wp.yaw !== undefined ? fmt1(wp.yaw) : "—")
                              : fmt1((wp as any)[field]);

                        if (editingThis) {
                          return (
                            <input
                              className="cellInput"
                              autoFocus
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              onBlur={commitEdit}
                              onKeyDown={onKey}
                              inputMode={field === "name" ? "text" : "decimal"}
                            />
                          );
                        }

                        return (
                          <button
                            className="cellBtn"
                            style={{ textAlign: alignRight ? "right" : "left" }}
                            onClick={() => beginEdit(i, field)}
                            title="Click to edit"
                          >
                            {display}
                          </button>
                        );
                      };

                      return (
                        <tr key={`${wp.name}-${i}`} className={i % 2 === 1 ? "alt" : ""}>
                          <td style={{ fontWeight: 650 }}>{renderCell("name")}</td>
                          <td className="mono">{renderCell("x", true)}</td>
                          <td className="mono">{renderCell("y", true)}</td>
                          <td className="mono">{renderCell("yaw", true)}</td>
                          <td className="rowActions">
                            <button className="xBtn" onClick={() => deleteWaypoint(i)} title="Delete waypoint">
                              ✕
                            </button>
                          </td>
                        </tr>
                      );
                    })}

                    {waypoints.length === 0 && (
                      <tr>
                        <td colSpan={5} style={{ padding: 12, opacity: 0.7 }}>
                          No waypoints loaded. Click <b>+ Add</b> or <b>Load JSON</b>.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="footer">
          <button
            className={`bigBtn ${isStarted ? "startActive" : "startReady"}`}
            disabled={isStarted || srvBusy}
            onClick={sendStart}
          >
            {srvBusy && !isStarted ? "SENDING RUN REQUEST…" : isStarted ? "AUTONOMY IN PROGRESS..." : "START"}
          </button>

          <button
            className="bigBtn stop"
            disabled={!isStarted || srvBusy}
            onPointerDown={(e) => e.button === 0 && startHoldStop()}
            onPointerUp={clearHold}
            onPointerLeave={clearHold}
            onPointerCancel={clearHold}
          >
            <span className="stopFill" style={{ width: `${holdProgress * 100}%` }} />
            <span className="stopText">{isHoldingStop ? "STOPPING AUTONOMY..." : "HOLD TO STOP"}</span>
          </button>

          <div className="status">
            Status: <span className="statusMono">{srvStatus}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function initAutonomyStartStopWPsPanel(context: PanelExtensionContext) {
  const root = createRoot(context.panelElement);
  root.render(<AutonomyLikePanel context={context} />);
  return () => root.unmount();
}

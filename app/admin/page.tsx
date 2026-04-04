"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";

type Claim = {
  id: number;
  deposit_id: number;
  name_in_receipt: string;
  address: string;
  email: string;
  mobile: string;
  status: "pending" | "approved" | "rejected";
  admin_remark: string | null;
  created_at: string;
  reviewed_at: string | null;
  receipt_no: string | null;
  utr_no: string | null;
  amount: string | null;
  date_of_deposit: string | null;
};

type CurrentUpload = {
  filename: string;
  savedPath: string;
  rowCount: number;
  uploadedAt: string;
};

export default function AdminPage() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [statusFilter, setStatusFilter] = useState("pending");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"ok" | "error">("ok");
  const [remarks, setRemarks] = useState<Record<number, string>>({});
  const [currentUpload, setCurrentUpload] = useState<CurrentUpload | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [pastedRowsCount, setPastedRowsCount] = useState(0);
  const [pasteLoading, setPasteLoading] = useState(false);

  const checkSession = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/session");
      const data = (await response.json()) as {
        authenticated?: boolean;
        currentUpload?: CurrentUpload | null;
      };
      setAuthenticated(Boolean(data.authenticated));
      setCurrentUpload(data.currentUpload ?? null);
    } catch {
      setAuthenticated(false);
      setCurrentUpload(null);
    }
  }, []);

  const loadClaims = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/claims?status=${encodeURIComponent(statusFilter)}`);
      const data = (await response.json()) as { claims?: Claim[]; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to load claims");
      }
      setClaims(data.claims ?? []);
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Failed to load claims");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (authenticated) {
      void loadClaims();
    }
  }, [authenticated, loadClaims]);

  async function login(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });

      const data = (await response.json()) as { success?: boolean; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Login failed");
      }

      setMessageType("ok");
      setMessage("Logged in successfully.");
      await checkSession();
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    setLoading(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
      setAuthenticated(false);
      setClaims([]);
      setCurrentUpload(null);
      setMessageType("ok");
      setMessage("Logged out.");
    } finally {
      setLoading(false);
    }
  }

  async function uploadSheet(event: FormEvent) {
    event.preventDefault();
    if (!file) {
      setMessageType("error");
      setMessage("Please choose a file first.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/admin/uploads", {
        method: "POST",
        body: formData
      });

      const data = (await response.json()) as {
        rowsImported?: number;
        fileName?: string;
        savedFile?: string;
        uploadedAt?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error ?? "Upload failed");
      }

      setCurrentUpload({
        filename: data.fileName ?? file.name,
        savedPath: data.savedFile ?? "",
        rowCount: data.rowsImported ?? 0,
        uploadedAt: data.uploadedAt ?? new Date().toISOString()
      });

      setMessageType("ok");
      setMessage(`Uploaded ${data.fileName ?? file.name}. Rows: ${data.rowsImported ?? 0}`);
      setFile(null);
      await checkSession();
      await loadClaims();
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setLoading(false);
    }
  }

  function parsePastedRows(input: string): Record<string, string>[] {
    const trimmed = input.trim();
    if (!trimmed) return [];

    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0);

    if (lines.length < 2) {
      throw new Error("Paste must include a header row and at least one data row.");
    }

    const delimiter = lines[0].includes("\t") ? "\t" : ",";
    const headers = lines[0].split(delimiter).map((value) => value.trim());

    if (headers.every((header) => !header)) {
      throw new Error("Header row is empty.");
    }

    return lines.slice(1).map((line) => {
      const cells = line.split(delimiter);
      const row: Record<string, string> = {};

      headers.forEach((header, index) => {
        const key = header || `column_${index + 1}`;
        row[key] = (cells[index] ?? "").trim();
      });

      return row;
    });
  }

  async function importPastedData(event: FormEvent) {
    event.preventDefault();

    setMessage("");
    setMessageType("ok");

    let rows: Record<string, string>[] = [];
    try {
      rows = parsePastedRows(pastedText);
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Invalid pasted data");
      return;
    }

    if (rows.length === 0) {
      setMessageType("error");
      setMessage("Paste table data first.");
      return;
    }

    setPasteLoading(true);

    try {
      const response = await fetch("/api/admin/uploads/paste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: "pasted-data.tsv",
          rows
        })
      });

      const data = (await response.json()) as {
        rowsImported?: number;
        fileName?: string;
        savedFile?: string;
        uploadedAt?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error ?? "Paste import failed");
      }

      setCurrentUpload({
        filename: data.fileName ?? "pasted-data.tsv",
        savedPath: data.savedFile ?? "manual:paste",
        rowCount: data.rowsImported ?? rows.length,
        uploadedAt: data.uploadedAt ?? new Date().toISOString()
      });

      setMessageType("ok");
      setMessage(`Imported pasted data. Rows: ${data.rowsImported ?? rows.length}`);
      setPastedText("");
      setPastedRowsCount(0);
      await checkSession();
      await loadClaims();
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Paste import failed");
    } finally {
      setPasteLoading(false);
    }
  }
  async function removeUploadedData() {
    setLoading(true);
    setMessage("");

    try {
      const response = await fetch("/api/admin/uploads/clear", { method: "POST" });
      const data = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to remove uploaded file/data");
      }

      setMessageType("ok");
      setMessage(data.message ?? "Uploaded file/data removed.");
      setCurrentUpload(null);
      await checkSession();
      await loadClaims();
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Failed to remove uploaded file/data");
    } finally {
      setLoading(false);
    }
  }

  function exportClaims(format: "csv" | "xlsx") {
    const params = new URLSearchParams();
    if (statusFilter) {
      params.set("status", statusFilter);
    }
    params.set("format", format);
    window.location.href = `/api/admin/claims/export?${params.toString()}`;
  }

  async function reviewClaim(id: number, action: "approve" | "reject") {
    setLoading(true);
    setMessage("");

    try {
      const response = await fetch(`/api/admin/claims/${id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ remark: remarks[id] ?? "" })
      });

      const data = (await response.json()) as { success?: boolean; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Action failed");
      }

      setMessageType("ok");
      setMessage(`Claim ${id} ${action}d successfully.`);
      await loadClaims();
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Action failed");
    } finally {
      setLoading(false);
    }
  }

  if (authenticated === null) {
    return (
      <main className="grid admin-main">
        <section className="card">
          <h1>Admin Panel</h1>
          <p>Checking admin session...</p>
        </section>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="grid admin-login-main">
        <section className="card">
          <h1>Admin Login</h1>
          <p>This page is password protected.</p>

          <form className="grid" onSubmit={login}>
            <div>
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter admin password"
                required
              />
            </div>
            <button type="submit" disabled={loading}>
              {loading ? "Logging in..." : "Login"}
            </button>
          </form>

          <div className="actions-row">
            <Link href="/" className="button-link secondary">
              Back to Home
            </Link>
          </div>

          {message ? <div className={`message ${messageType}`}>{message}</div> : null}
        </section>
      </main>
    );
  }

  return (
    <main className="grid admin-main">
      <section className="card">
        <h1>Admin Dashboard</h1>
        <p>Upload updated deposit files and review submitted claims.</p>

        <div className="grid two actions-grid">
          <button type="button" className="secondary" onClick={() => void logout()}>
            Logout
          </button>
          <Link href="/" className="button-link secondary">
            Back to Home
          </Link>
        </div>
      </section>

      <section className="card">
        <h2>Current Uploaded File</h2>
        {currentUpload ? (
          <div className="grid upload-summary">
            <div>
              <strong>File Name:</strong> {currentUpload.filename}
            </div>
            <div>
              <strong>Rows:</strong> {currentUpload.rowCount}
            </div>
            <div>
              <strong>Uploaded At:</strong> {new Date(currentUpload.uploadedAt).toLocaleString()}
            </div>
            <div>
              <strong>Stored Path:</strong> {currentUpload.savedPath}
            </div>
            <button type="button" className="warn" onClick={() => void removeUploadedData()} disabled={loading}>
              Remove Uploaded File/Data
            </button>
          </div>
        ) : (
          <p>No file uploaded yet.</p>
        )}
      </section>

      <section className="card">
        <h2>Upload Deposits</h2>
        <form className="grid" onSubmit={uploadSheet}>
          <label htmlFor="upload-file">Upload file (.xlsx/.xls/.xlsm/.csv)</label>
          <input
            id="upload-file"
            type="file"
            accept=".xlsx,.xls,.xlsm,.csv"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
          <button type="submit" disabled={loading}>
            {loading ? "Uploading..." : "Upload File"}
          </button>
        </form>

        {message ? <div className={`message ${messageType}`}>{message}</div> : null}
      </section>

      <section className="card">
        <h2>Claim Queue</h2>
        <div className="grid two">
          <div>
            <label htmlFor="status">Status Filter</label>
            <select id="status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div className="status-refresh">
            <div className="grid claim-actions">
              <button type="button" className="secondary" onClick={() => void loadClaims()}>
                Refresh
              </button>
              <button type="button" className="secondary" onClick={() => exportClaims("csv")}>
                Export CSV
              </button>
              <button type="button" className="secondary" onClick={() => exportClaims("xlsx")}>
                Export Excel
              </button>
            </div>
          </div>
        </div>

        <div className="table-wrap table-top-gap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Status</th>
                <th>Receipt/UTR</th>
                <th>Amount</th>
                <th>Claimed Name</th>
                <th>Email</th>
                <th>Mobile</th>
                <th>Remark</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {claims.length === 0 ? (
                <tr>
                  <td colSpan={9}>No claims found.</td>
                </tr>
              ) : (
                claims.map((claim) => (
                  <tr key={claim.id}>
                    <td>{claim.id}</td>
                    <td>
                      <span className={`badge ${claim.status}`}>{claim.status}</span>
                    </td>
                    <td>{claim.receipt_no ?? claim.utr_no ?? "-"}</td>
                    <td>{claim.amount ?? "-"}</td>
                    <td>{claim.name_in_receipt}</td>
                    <td>{claim.email}</td>
                    <td>{claim.mobile}</td>
                    <td>
                      <input
                        value={remarks[claim.id] ?? ""}
                        onChange={(event) =>
                          setRemarks((prev) => ({
                            ...prev,
                            [claim.id]: event.target.value
                          }))
                        }
                        placeholder="Optional"
                      />
                    </td>
                    <td>
                      {claim.status === "pending" ? (
                        <div className="grid claim-actions">
                          <button type="button" onClick={() => void reviewClaim(claim.id, "approve")}>
                            Approve
                          </button>
                          <button
                            type="button"
                            className="warn"
                            onClick={() => void reviewClaim(claim.id, "reject")}
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        "Reviewed"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Paste Excel Data</h2>
        <p>Paste directly from Excel (header row + data rows), then import without uploading a file.</p>
        <form className="grid" onSubmit={importPastedData}>
          <label htmlFor="pasted-table-data">Paste tabular data</label>
          <textarea
            id="pasted-table-data"
            value={pastedText}
            onChange={(event) => {
              const next = event.target.value;
              setPastedText(next);
              try {
                setPastedRowsCount(parsePastedRows(next).length);
              } catch {
                setPastedRowsCount(0);
              }
            }}
            placeholder="Paste from Excel here (Ctrl+V)"
            rows={8}
          />
          <div>Detected rows: {pastedRowsCount}</div>
          <button type="submit" disabled={loading || pasteLoading}>
            {pasteLoading ? "Importing..." : "Import Pasted Data"}
          </button>
        </form>
      </section>
    </main>
  );
}


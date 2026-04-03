"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";

type SearchField = {
  label: string;
  field: string;
};

type Filter = {
  field: string;
  value: string;
};

type SearchResult = {
  id: number;
  receiptNo: string | null;
  utrNo: string | null;
  amount: string | null;
  dateOfDeposit: string | null;
  dateOfReceipt: string | null;
  purpose: string | null;
  nameAsPerBankStatement: string | null;
  emailMasked: string | null;
  mobileMasked: string | null;
  claimed: string;
  issued: string;
};

const DEFAULT_FIELDS: SearchField[] = [
  { label: "Receipt No", field: "receipt_no" },
  { label: "UTR / Transaction No", field: "utr_no" },
  { label: "Date of Deposit", field: "date_of_deposit" },
  { label: "Amount", field: "amount" },
  { label: "Name as per Bank Statement", field: "name_as_per_banks_statement" }
];

const EMPTY_CLAIM = {
  nameInReceipt: "",
  address: "",
  email: "",
  mobile: "",
  website: ""
};

const EMPTY_FILTER: Filter = { field: "", value: "" };
const RESULTS_EMPTY_COLSPAN = 12;

export default function HomePage() {
  const [fields, setFields] = useState<SearchField[]>(DEFAULT_FIELDS);
  const [filters, setFilters] = useState<Filter[]>([EMPTY_FILTER]);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string>("");
  const [messageType, setMessageType] = useState<"ok" | "error">("ok");
  const [claim, setClaim] = useState(EMPTY_CLAIM);
  const [showFindReceipt, setShowFindReceipt] = useState(false);

  useEffect(() => {
    void fetch("/api/search/headings")
      .then((res) => res.json())
      .then((data: { fields?: SearchField[] }) => {
        const incoming = data.fields?.filter((field) => field.field && field.label) ?? [];
        setFields(incoming.length > 0 ? incoming : DEFAULT_FIELDS);
      })
      .catch(() => {
        setFields(DEFAULT_FIELDS);
      });
  }, []);

  const usableFilters = useMemo(
    () => filters.filter((filter) => filter.field.trim() && filter.value.trim()),
    [filters]
  );

  const isDateField = (field: string): boolean => {
    const selected = fields.find((option) => option.field === field);
    const label = (selected?.label ?? "").toLowerCase();
    const key = field.toLowerCase();
    return key.includes("date") || label.includes("date");
  };

  const updateFilter = (index: number, patch: Partial<Filter>) => {
    setFilters((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  async function runSearch(event: FormEvent) {
    event.preventDefault();
    setMessage("");

    if (usableFilters.length === 0) {
      setMessageType("error");
      setMessage("Please enter at least one search value.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filters: usableFilters })
      });

      const data = (await response.json()) as { results?: SearchResult[]; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Search failed");
      }

      const matchedRows = data.results ?? [];
      setResults(matchedRows);
      setSelectedId(null);
      setMessageType("ok");
      setMessage(`${matchedRows.length} record(s) found.`);
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Search failed");
    } finally {
      setLoading(false);
    }
  }

  async function submitClaim(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) {
      setMessageType("error");
      setMessage("Please choose a record first.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const response = await fetch("/api/claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...claim, depositId: selectedId })
      });

      const data = (await response.json()) as { success?: boolean; message?: string; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to submit claim");
      }

      setClaim(EMPTY_CLAIM);
      setSelectedId(null);
      setMessageType("ok");
      setMessage(data.message ?? "Claim submitted successfully.");
    } catch (error) {
      setMessageType("error");
      setMessage(error instanceof Error ? error.message : "Failed to submit claim");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid page-root">
      {!showFindReceipt ? (
        <section className="card">
          <h1>CREWI Receipt Portal</h1>
          <p>Please choose one section below.</p>

          <div className="grid two section-chooser">
            <div className="card card-dashed">
              <h3>Find Your Receipt</h3>
              <p>Search your deposit record and submit claim details.</p>
              <button type="button" onClick={() => setShowFindReceipt(true)}>
                Open Find Your Receipt
              </button>
            </div>

            <div className="card card-dashed">
              <h3>Admin Section</h3>
              <p>Login to upload updated Excel file and review claims.</p>
              <Link href="/admin" className="button-link secondary">
                Open Admin Section
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {showFindReceipt ? (
        <>
          <section id="find-receipt" className="card">
            <div className="section-title-row">
              <h2>Find Your Receipt</h2>
              <button type="button" className="secondary" onClick={() => setShowFindReceipt(false)}>
                Back
              </button>
            </div>

            <form className="grid" onSubmit={runSearch}>
              {filters.map((filter, idx) => (
                <div key={idx} className="grid two">
                  <div>
                    <label htmlFor={`field-${idx}`}>Search Field</label>
                    <select
                      id={`field-${idx}`}
                      value={filter.field}
                      onChange={(event) => updateFilter(idx, { field: event.target.value, value: "" })}
                    >
                      <option value="">Select field</option>
                      {fields.map((field) => (
                        <option key={field.field} value={field.field}>
                          {field.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`value-${idx}`}>Value</label>
                    <input
                      id={`value-${idx}`}
                      type={isDateField(filter.field) ? "date" : "text"}
                      value={filter.value}
                      onChange={(event) => updateFilter(idx, { value: event.target.value })}
                      placeholder={isDateField(filter.field) ? "Select date" : "Enter exact or partial value"}
                    />
                  </div>
                </div>
              ))}

              <div className="grid two">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setFilters((prev) => [...prev, EMPTY_FILTER])}
                >
                  Add Search Field
                </button>
                <button type="submit" disabled={loading}>
                  {loading ? "Searching..." : "Search"}
                </button>
              </div>
            </form>

            {message ? <div className={`message ${messageType}`}>{message}</div> : null}
          </section>

          <section className="card matching-records-card">
            <h2>Matching Records</h2>
            <div className="table-wrap">
              <table className="results-table">
                <thead>
                  <tr>
                    <th>Pick</th>
                    <th>Receipt No</th>
                    <th className="utr-col">UTR</th>
                    <th>Amount</th>
                    <th>Date of Deposit/Cash Received</th>
                    <th>Date of Receipt</th>
                    <th>Purpose</th>
                    <th>Name as per Bank Statement</th>
                    <th>Email (Masked)</th>
                    <th>Mobile (Masked)</th>
                    <th>Claimed</th>
                    <th>Issued</th>
                  </tr>
                </thead>
                <tbody>
                  {results.length === 0 ? (
                    <tr>
                      <td colSpan={RESULTS_EMPTY_COLSPAN}>No results yet.</td>
                    </tr>
                  ) : (
                    results.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <input
                            type="radio"
                            name="pick"
                            checked={selectedId === row.id}
                            onChange={() => setSelectedId(row.id)}
                          />
                        </td>
                        <td>{row.receiptNo ?? "-"}</td>
                        <td className="utr-col">{row.utrNo ?? "-"}</td>
                        <td>{row.amount ?? "-"}</td>
                        <td>{row.dateOfDeposit ?? "-"}</td>
                        <td>{row.dateOfReceipt ?? "-"}</td>
                        <td>{row.purpose ?? "-"}</td>
                        <td>{row.nameAsPerBankStatement ?? "-"}</td>
                        <td>{row.emailMasked ?? "-"}</td>
                        <td>{row.mobileMasked ?? "-"}</td>
                        <td>{row.claimed}</td>
                        <td>{row.issued}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card receipt-details-card">
            <h2>Submit Receipt Details</h2>
            <form className="grid compact-form" onSubmit={submitClaim}>
              <div className="grid two compact-row">
                <div>
                  <label htmlFor="nameInReceipt">Name Required in Receipt</label>
                  <input
                    id="nameInReceipt"
                    required
                    value={claim.nameInReceipt}
                    onChange={(event) => setClaim((prev) => ({ ...prev, nameInReceipt: event.target.value }))}
                  />
                </div>

                <div>
                  <label htmlFor="mobile">Mobile Number</label>
                  <input
                    id="mobile"
                    required
                    value={claim.mobile}
                    onChange={(event) => setClaim((prev) => ({ ...prev, mobile: event.target.value }))}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="email">Email ID</label>
                <input
                  id="email"
                  type="email"
                  required
                  value={claim.email}
                  onChange={(event) => setClaim((prev) => ({ ...prev, email: event.target.value }))}
                />
              </div>

              <div>
                <label htmlFor="address">Address</label>
                <textarea
                  id="address"
                  rows={3}
                  required
                  value={claim.address}
                  onChange={(event) => setClaim((prev) => ({ ...prev, address: event.target.value }))}
                />
              </div>

              <input
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                style={{ display: "none" }}
                value={claim.website}
                onChange={(event) => setClaim((prev) => ({ ...prev, website: event.target.value }))}
              />

              <button type="submit" disabled={loading || !selectedId}>
                {loading ? "Submitting..." : "Submit Claim"}
              </button>
            </form>
          </section>
        </>
      ) : null}
    </main>
  );
}

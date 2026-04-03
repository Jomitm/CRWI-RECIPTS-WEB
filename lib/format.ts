export function normalizeHeading(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function maskEmail(email: string | null): string | null {
  if (!email || !email.includes("@")) return null;
  const [left, domain] = email.split("@");
  if (left.length <= 2) return `${left[0] ?? ""}***@${domain}`;
  return `${left.slice(0, 2)}***@${domain}`;
}

export function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const clean = phone.replace(/\D/g, "");
  if (clean.length < 4) return "***";
  return `******${clean.slice(-4)}`;
}

export function normalizeCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

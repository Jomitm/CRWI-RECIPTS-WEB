import { importDepositsFromBuffer, isSupportedImportFile } from "@/lib/depositImport";
import { getLiveSourceInfo, updateLiveSourceStatus } from "@/lib/localStore";

function withDownloadHint(urlText: string): string {
  try {
    const url = new URL(urlText);
    const host = url.hostname.toLowerCase();

    if (host.includes("onedrive") || host.includes("1drv.ms") || host.includes("sharepoint")) {
      if (!url.searchParams.has("download")) {
        url.searchParams.set("download", "1");
      }
    }

    return url.toString();
  } catch {
    return urlText;
  }
}

function withoutDownloadHint(urlText: string): string {
  try {
    const url = new URL(urlText);
    url.searchParams.delete("download");
    return url.toString();
  } catch {
    return urlText;
  }
}

function buildInitialCandidates(urlText: string): string[] {
  const candidates = [urlText, withDownloadHint(urlText), withoutDownloadHint(urlText)].map((item) => item.trim());
  return [...new Set(candidates.filter(Boolean))];
}

function tryFileNameFromUrl(input: string): string {
  try {
    const url = new URL(input);
    const parts = url.pathname.split("/").filter(Boolean);
    const last = decodeURIComponent(parts[parts.length - 1] ?? "");
    return last || "live-source.xlsx";
  } catch {
    return "live-source.xlsx";
  }
}

function resolveFileName(contentDisposition: string | null, finalUrl: string): string {
  const cd = contentDisposition ?? "";
  const match = cd.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
  const fromHeader = decodeURIComponent(match?.[1] ?? match?.[2] ?? "");
  const fromUrl = tryFileNameFromUrl(finalUrl);
  const detected = fromHeader || fromUrl;
  return isSupportedImportFile(detected) ? detected : `${detected}.xlsx`;
}

function decodeHtmlUrl(text: string): string {
  return text.replace(/&amp;/g, "&");
}

function toAbsoluteUrl(baseUrl: string, candidate: string): string | null {
  try {
    return new URL(candidate, baseUrl).toString();
  } catch {
    return null;
  }
}

function extractDownloadCandidates(html: string, baseUrl: string): string[] {
  const candidates = new Set<string>();

  const hrefRegex = /href=["']([^"']+)["']/gi;
  let hrefMatch = hrefRegex.exec(html);
  while (hrefMatch) {
    const raw = decodeHtmlUrl(hrefMatch[1]);
    if (/download=1/i.test(raw) || /\.xlsx?$|\.xlsm$|\.csv$/i.test(raw)) {
      const absolute = toAbsoluteUrl(baseUrl, raw);
      if (absolute) {
        candidates.add(withDownloadHint(absolute));
        candidates.add(withoutDownloadHint(absolute));
      }
    }
    hrefMatch = hrefRegex.exec(html);
  }

  const urlRegex = /https?:\/\/[^"'\s<>]+/gi;
  let urlMatch = urlRegex.exec(html);
  while (urlMatch) {
    const raw = decodeHtmlUrl(urlMatch[0]);
    if (/download=1/i.test(raw) || /\.xlsx?$|\.xlsm$|\.csv$/i.test(raw)) {
      candidates.add(withDownloadHint(raw));
      candidates.add(withoutDownloadHint(raw));
    }
    urlMatch = urlRegex.exec(html);
  }

  return [...candidates].slice(0, 10);
}

function looksLikeHtml(bytes: Buffer): boolean {
  const start = bytes.subarray(0, 512).toString("utf8").trimStart().toLowerCase();
  return start.startsWith("<!doctype html") || start.startsWith("<html") || start.startsWith("<head");
}

async function fetchWithBrowserHeaders(urlText: string): Promise<Response> {
  return fetch(urlText, {
    redirect: "follow",
    cache: "no-store",
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      accept:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/plain,text/html;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9"
    }
  });
}

async function tryCandidate(urlText: string): Promise<{ buffer: Buffer; response: Response } | null> {
  const response = await fetchWithBrowserHeaders(urlText);

  if (!response.ok) {
    return null;
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("text/html")) {
    return { buffer: Buffer.from(await response.arrayBuffer()), response };
  }

  const html = await response.text();
  const extraCandidates = extractDownloadCandidates(html, response.url || urlText);

  for (const candidate of extraCandidates) {
    const nested = await fetchWithBrowserHeaders(candidate);
    if (!nested.ok) continue;

    const nestedType = (nested.headers.get("content-type") ?? "").toLowerCase();
    if (nestedType.includes("text/html")) continue;

    return { buffer: Buffer.from(await nested.arrayBuffer()), response: nested };
  }

  return null;
}

async function fetchBinaryExcel(urlText: string): Promise<{ buffer: Buffer; response: Response }> {
  const initialCandidates = buildInitialCandidates(urlText);
  let saw403 = false;

  for (const candidate of initialCandidates) {
    const response = await fetchWithBrowserHeaders(candidate);
    if (response.status === 403) {
      saw403 = true;
      continue;
    }

    if (!response.ok) {
      continue;
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("text/html")) {
      return { buffer: Buffer.from(await response.arrayBuffer()), response };
    }

    const html = await response.text();
    const nestedCandidates = extractDownloadCandidates(html, response.url || candidate);

    for (const nestedUrl of nestedCandidates) {
      const nested = await tryCandidate(nestedUrl);
      if (nested) return nested;
    }
  }

  if (saw403) {
    throw new Error(
      "Remote server denied access (403). Use a direct public download URL from OneDrive/SharePoint, not a preview or restricted link."
    );
  }

  throw new Error(
    "Link is reachable but does not return downloadable Excel/CSV content for server access. Use a direct public download link."
  );
}

export async function syncLiveSourceNow(): Promise<void> {
  const live = await getLiveSourceInfo();
  if (!live?.url) return;

  try {
    const { buffer, response } = await fetchBinaryExcel(live.url);
    if (looksLikeHtml(buffer)) {
      throw new Error(
        "Downloaded content is HTML page, not Excel/CSV file. Please share a direct download link (download=1)."
      );
    }

    const finalUrl = response.url || withDownloadHint(live.url);
    const fileName = resolveFileName(response.headers.get("content-disposition"), finalUrl);

    await importDepositsFromBuffer(fileName, buffer, {
      persistFile: false,
      savedPathOverride: `live:${live.url}`
    });

    await updateLiveSourceStatus({
      lastSyncedAt: new Date().toISOString(),
      lastSyncError: null,
      lastFileName: fileName
    });
  } catch (error) {
    await updateLiveSourceStatus({
      lastSyncError: error instanceof Error ? error.message : "Live sync failed"
    });
    throw error;
  }
}

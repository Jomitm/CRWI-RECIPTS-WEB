import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const ADMIN_SESSION_COOKIE = "crewi_admin_session";

type AdminRow = {
  id: number;
  name: string;
  email: string;
};

const DEFAULT_ADMIN: AdminRow = {
  id: 0,
  name: "Admin",
  email: "admin@local"
};

function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD ?? ".";
}

function sessionTokenFromPassword(password: string): string {
  return createHash("sha256").update(`crewi:${password}`).digest("hex");
}

function getExpectedSessionToken(): string {
  return sessionTokenFromPassword(getAdminPassword());
}

export function isValidAdminPassword(password: string): boolean {
  return password === getAdminPassword();
}

export function setAdminSession(response: NextResponse): void {
  response.cookies.set({
    name: ADMIN_SESSION_COOKIE,
    value: getExpectedSessionToken(),
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12
  });
}

export function clearAdminSession(response: NextResponse): void {
  response.cookies.set({
    name: ADMIN_SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0
  });
}

export function isAdminSession(request: NextRequest): boolean {
  const headerPassword = request.headers.get("x-admin-password");
  if (headerPassword && isValidAdminPassword(headerPassword)) {
    return true;
  }

  const cookieToken = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return cookieToken === getExpectedSessionToken();
}

export async function requireAdmin(request: NextRequest): Promise<AdminRow> {
  if (!isAdminSession(request)) {
    throw new Error("Unauthorized admin");
  }

  return DEFAULT_ADMIN;
}

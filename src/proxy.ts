import { NextResponse, type NextRequest } from "next/server";

/**
 * Single-user login (HTTP Basic auth) for every page and Server Action, using
 * APP_USERNAME / APP_PASSWORD. Off when APP_PASSWORD is unset locally; on
 * Railway it fails closed instead.
 */

const REALM = 'Basic realm="PortfolioPilot", charset="UTF-8"';

/** Compares without leaking where the strings differ through timing. */
function safeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function suppliedCredentials(request: NextRequest) {
  const [scheme, encoded] = (request.headers.get("authorization") ?? "").split(" ");
  if (scheme !== "Basic" || !encoded) return null;
  try {
    const decoded = atob(encoded);
    const sep = decoded.indexOf(":");
    return { username: decoded.slice(0, sep), password: decoded.slice(sep + 1) };
  } catch {
    return null;
  }
}

export function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) {
    if (process.env.RAILWAY_ENVIRONMENT_ID) {
      return new NextResponse("APP_PASSWORD is not set for this deployment.", { status: 503 });
    }
    return NextResponse.next();
  }

  // APP_USERNAME is optional; without it any username is accepted.
  const username = process.env.APP_USERNAME;
  const supplied = suppliedCredentials(request);
  const usernameOk = !username || (supplied !== null && safeEqual(supplied.username, username));
  if (supplied !== null && usernameOk && safeEqual(supplied.password, password)) return NextResponse.next();

  return new NextResponse("Password required.", {
    status: 401,
    headers: { "WWW-Authenticate": REALM },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

import { NextResponse } from "next/server";

/**
 * Stateless healthcheck endpoint for container orchestrators and Playwright startup checks.
 * Zero database calls, zero logging.
 */
export function GET(): Response {
  return NextResponse.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

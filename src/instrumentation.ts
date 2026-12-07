import type { Instrumentation } from "next";

// Records server crashes (pages and API routes) in the activity log
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logActivity } = await import("./lib/activityLog");
    await logActivity({
      action: "Server error",
      actor: "System",
      ok: false,
      detail: `${request.method} ${context.routePath}: ${(error as Error)?.message || error}`,
    });
  }
};

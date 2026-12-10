import { requireAdmin } from "@/lib/admin-auth";
import { listFeedback } from "@/lib/store";

export async function GET(request: Request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const status = new URL(request.url).searchParams.get("status");
  const feedback = (await listFeedback()).filter((e) => !status || e.status === status);
  return Response.json({ feedback });
}

import { redirect } from "next/navigation";
import AssistantTool from "@/components/AssistantTool";
import { ASSISTANT_ENABLED } from "@/lib/features";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("meta.assistant");
}

export default function AssistantPage() {
  if (!ASSISTANT_ENABLED) redirect("/");
  return <AssistantTool />;
}

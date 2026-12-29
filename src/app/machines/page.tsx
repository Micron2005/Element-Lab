import MachineTool from "@/components/machine/MachineTool";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("meta.machines");
}

export default function MachinesPage() {
  return <MachineTool />;
}

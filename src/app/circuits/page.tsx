import CircuitTool from "@/components/circuit/CircuitTool";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("meta.circuits");
}

export default function CircuitsPage() {
  return <CircuitTool />;
}

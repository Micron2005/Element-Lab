import MotionTool from "@/components/motion/MotionTool";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("meta.motors");
}

export default function MotorsPage() {
  return <MotionTool />;
}

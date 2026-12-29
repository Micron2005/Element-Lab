import RobotTool from "@/components/robot/RobotTool";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("meta.robots");
}

export default function RobotsPage() {
  return <RobotTool />;
}

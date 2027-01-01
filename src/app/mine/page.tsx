import MineList from "@/components/MineList";
import { PageIntro } from "@/components/shared";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("menu.mine");
}

export default function MinePage() {
  return (
    <>
      <PageIntro title="menu.mine" description="mine.copy" />
      <MineList />
    </>
  );
}

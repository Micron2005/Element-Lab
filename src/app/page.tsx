import HomeStart from "@/components/HomeStart";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("meta.home") };
}

export default function Home() {
  return <HomeStart />;
}

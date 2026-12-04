import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Screen } from "@/components/verify/screen";
import { EmptyState } from "@/components/verify/states";

export default async function VerifyNotFound() {
  const t = await getTranslations("verify");
  return (
    <Screen active="home">
      <div className="v-single">
        <EmptyState
          title={t("states.notFoundTitle")}
          body={t("states.notFoundBody")}
          action={
            <Link className="b-btn b-btn--primary v-tap v-empty-action" href="/verify">
              {t("report.backHome")}
            </Link>
          }
        />
      </div>
    </Screen>
  );
}

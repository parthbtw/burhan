"use client";

import { useTranslations } from "next-intl";
import { Screen } from "@/components/verify/screen";
import { ErrorBanner } from "@/components/verify/states";

// Shown when a Verify screen fails to render. Nothing is logged here: an error can carry message text.
export default function VerifyError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("verify");
  return (
    <Screen active="home">
      <div className="v-single">
        <ErrorBanner title={t("states.errorTitle")} body={t("states.errorBody")} onRetry={retry} />
      </div>
    </Screen>
  );
}

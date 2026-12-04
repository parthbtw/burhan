import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "./locale";

// Locale comes from a cookie, so URLs stay free of language prefixes (decision D-07).
export default getRequestConfig(async () => {
  const cookieValue = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieValue) ? cookieValue : defaultLocale;
  // Messages are split by owner so parallel work never touches the same file:
  // common (orchestrator), verify (web-verify), command (web-command).
  const [common, verify, command] = await Promise.all([
    import(`../../messages/${locale}/common.json`),
    import(`../../messages/${locale}/verify.json`),
    import(`../../messages/${locale}/command.json`),
  ]);
  return {
    locale,
    messages: { ...common.default, ...verify.default, ...command.default },
    timeZone: "Asia/Dubai",
  };
});

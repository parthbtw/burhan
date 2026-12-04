"use client";

import { Check, Clock4, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Pill } from "@/components/shared/status";
import type { DirectoryEntity, SealVerifyResponse } from "@/lib/contracts";
import { formatSealCode } from "@/lib/seal/code";
import { EvName } from "./evidence-text";
import { cx, formatDate, formatTime } from "./format";

function isPlaceholderSender(entity: DirectoryEntity | null, senderId: string | null): boolean {
  if (!entity || !senderId) return false;
  const channel = entity.channels.find(
    (candidate) =>
      candidate.channel_type === "sms_sender_id" &&
      (candidate.value.toLowerCase() === senderId.toLowerCase() ||
        candidate.display_value.toLowerCase() === senderId.toLowerCase()),
  );
  return channel?.is_placeholder ?? false;
}

// The Burhan Seal facts for one code: sender, issue and expiry dates, and what matched.
// Valid codes use the "Burhan Seal" card (designs V08, V10, V42); the others show the code and its status (V12).
export function SealCard({
  code,
  seal,
  entity,
  senderGiven,
  textGiven,
  phoneCompact = false,
}: {
  code: string;
  seal: SealVerifyResponse;
  entity: DirectoryEntity | null;
  // Whether the person told us the sender and the message text, so "Matches" is only claimed for what was compared.
  senderGiven: boolean;
  textGiven: boolean;
  // On a phone the seal screen shows the short card of V10; the laptop keeps the full one of V42.
  phoneCompact?: boolean;
}) {
  const t = useTranslations("verify.seal");
  const status = useTranslations("status");
  const locale = useLocale();
  const valid = seal.result === "valid_match" || seal.result === "valid_code_only";
  const issuedDate = formatDate(seal.issued_at, locale);
  const issuedTime = formatTime(seal.issued_at, locale);
  const expires = formatDate(seal.expires_at, locale);
  const matches = (
    <Pill tone="ok" icon={Check}>
      {t("matches")}
    </Pill>
  );

  return (
    <section className="b-card v-stack-14" aria-label={t("cardTitle")}>
      {valid ? (
        <>
          <div className={cx("b-spread", phoneCompact && "v-desk-only")}>
            <h2 className="b-h2">{t("cardTitle")}</h2>
            <Pill tone="ok" icon={Check}>
              {t("validCode")}
            </Pill>
          </div>
          <div>
            <p className={cx("b-label", phoneCompact ? "v-phone-only" : "sr-only")}>{t("codeLabel")}</p>
            <p>
              <bdi className="b-code">{formatSealCode(code)}</bdi>
            </p>
          </div>
        </>
      ) : (
        <div>
          <p className="b-label">{t("codeLabel")}</p>
          <p>
            <bdi className="b-code">{formatSealCode(code)}</bdi>
          </p>
        </div>
      )}

      <dl className="b-kv v-kv">
        {seal.result === "expired" || seal.result === "revoked" || seal.result === "unknown" ? (
          <>
            <dt>{t("status")}</dt>
            <dd>
              <Pill tone="warn" icon={seal.result === "expired" ? Clock4 : TriangleAlert}>
                {t(`statusPill.${seal.result}`)}
              </Pill>
            </dd>
          </>
        ) : null}
        {seal.result === "expired" && expires ? (
          <>
            <dt>{t("expiredOn")}</dt>
            <dd>{expires}</dd>
          </>
        ) : null}
        {seal.result !== "expired" && seal.result !== "unknown" && seal.sender_id ? (
          <>
            <dt>{t("sender")}</dt>
            <dd className="b-row-gap">
              <EvName value={seal.sender_id} />
              {seal.result === "valid_match" && senderGiven ? matches : null}
              {seal.result === "sender_mismatch" ? (
                <Pill tone="warn" icon={TriangleAlert}>
                  {t("doesNotMatch")}
                </Pill>
              ) : null}
              {isPlaceholderSender(entity, seal.sender_id) ? (
                <Pill tone="plain">{status("labels.demoPlaceholder")}</Pill>
              ) : null}
            </dd>
          </>
        ) : null}
        {seal.result === "valid_match" && textGiven ? (
          <>
            <dt className={cx(phoneCompact && "v-desk-only")}>{t("messageText")}</dt>
            <dd className={cx(phoneCompact && "v-desk-only")}>{matches}</dd>
          </>
        ) : null}
        {valid && issuedDate ? (
          <>
            <dt>{t("issued")}</dt>
            <dd>{issuedTime ? t("dateTime", { date: issuedDate, time: issuedTime }) : issuedDate}</dd>
          </>
        ) : null}
        {valid && expires ? (
          <>
            <dt>{t("expires")}</dt>
            <dd>{expires}</dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}

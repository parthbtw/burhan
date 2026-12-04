"use client";

import { Fragment, useMemo, type KeyboardEvent, type ReactNode } from "react";
import { Ev } from "@/components/shared/evidence";
import type { Highlight } from "@/lib/contracts";
import { EvText } from "./evidence-text";
import { cx } from "./format";
import { buildProof, type ProofPiece } from "./proof-segments";

interface ProofProps {
  // Small line above the message, for example "SMS, as pasted".
  from: string;
  text: string;
  highlights?: readonly Highlight[];
  // Index of the highlight whose explanation is open, if any.
  openIndex?: number | null;
  // Without a handler the marks are plain (not interactive).
  onOpen?: (index: number) => void;
  markLabel?: (index: number) => string;
}

const NO_HIGHLIGHTS: readonly Highlight[] = [];

// The proof block: the person's own message with the warning signs marked in place.
export function Proof({ from, text, highlights = NO_HIGHLIGHTS, openIndex = null, onOpen, markLabel }: ProofProps) {
  const nodes = useMemo(() => buildProof(text, highlights), [text, highlights]);

  function renderPiece(piece: ProofPiece, key: string, insideRun: boolean): ReactNode {
    if (piece.kind === "text") {
      return insideRun ? <Fragment key={key}>{piece.text}</Fragment> : <EvText key={key} text={piece.text} />;
    }
    const content = piece.evidence ? <Ev>{piece.text}</Ev> : piece.text;
    const className = cx("b-mark v-mark", piece.high && "b-mark--high", openIndex === piece.index && "is-open");
    if (!onOpen) {
      return (
        <mark key={key} className={className}>
          {content}
        </mark>
      );
    }
    const open = () => onOpen(piece.index);
    return (
      <span
        key={key}
        className={className}
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label={markLabel ? markLabel(piece.index) : undefined}
        onClick={open}
        onKeyDown={(event: KeyboardEvent<HTMLSpanElement>) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            open();
          }
        }}
      >
        {content}
      </span>
    );
  }

  return (
    <div className="b-proof">
      <span className="b-proof__from">{from}</span>
      <div className="v-proof-text" dir="auto">
        {nodes.map((node, index) =>
          node.kind === "run" ? (
            <span key={index} dir="ltr" className={cx("v-ltr", node.nowrap && "v-nowrap")}>
              {node.pieces.map((piece, inner) => renderPiece(piece, `${index}-${inner}`, true))}
            </span>
          ) : (
            renderPiece(node, String(index), false)
          ),
        )}
      </div>
    </div>
  );
}

// Plain text in a proof or sealed block: keeps line breaks and the message's own direction.
export function MessageText({ text }: { text: string }) {
  return (
    <div className="v-proof-text" dir="auto">
      <EvText text={text} />
    </div>
  );
}

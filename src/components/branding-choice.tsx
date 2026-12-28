"use client";

import { useId } from "react";
import { BRANDING_MINIMUM, BRANDING_PRICE } from "@/lib/branding-choice";
import { whiteLabelFeeCents, WHITE_LABEL_MIN_CENTS, WHITE_LABEL_PER_PIECE_CENTS } from "@/lib/team-order-pricing";
import styles from "./branding-choice.module.css";

type Props = {
  whiteLabel: boolean;
  onChange: (remove: boolean) => void;
  pieces?: number;
  disabled?: boolean;
  estimate?: string;
  onEstimate?: (value: string) => void;
};

export function BrandingChoice({ whiteLabel, onChange, pieces, disabled, estimate, onEstimate }: Props) {
  const name = useId();
  const qty = Number(estimate ?? pieces);
  const valid = Number.isInteger(qty) && qty > 0 && qty <= 99999;
  const fee = whiteLabel && valid ? whiteLabelFeeCents(qty) : 0;
  const floor = qty * WHITE_LABEL_PER_PIECE_CENTS < WHITE_LABEL_MIN_CENTS;
  return (
    <fieldset className={styles.panel} disabled={disabled}>
      <legend>Branding for the entire order</legend>
      <label className={styles.option}>
        <input type="radio" name={name} value="standard" checked={!whiteLabel} onChange={() => onChange(false)} />
        <span><strong>Keep Slugger branding</strong> <em>Included</em>
          <small>SA logo on the upper back, Slugger Athletics neck label and a size tag with a barcode on the lower right front.</small>
        </span>
      </label>
      <label className={styles.option}>
        <input type="radio" name={name} value="remove" checked={whiteLabel} onChange={() => onChange(true)} />
        <span><strong>Remove Slugger branding</strong>
          <small>Omit all three marks for {BRANDING_PRICE}. This applies to every design on the order.</small>
        </span>
      </label>
      {(onEstimate || whiteLabel) && <div className={styles.estimate}>
        {onEstimate ? <label>Estimated pieces
          <input type="text" inputMode="numeric" autoComplete="off" maxLength={5} value={estimate ?? ""}
            aria-invalid={!valid} aria-describedby={name+"info"} onChange={e=>onEstimate(e.target.value.replace(/[^0-9]/g,""))}/>
        </label> : <span>{valid ? qty+" pieces" : "Estimate"}</span>}
        <div><span>Estimated branding fee</span>
          <strong aria-live="polite">{!valid && whiteLabel ? "—" : "$" + (fee/100).toFixed(2)}</strong>
        </div>
      </div>}
      <p className={styles.info} id={name+"info"}>
        {!valid && (whiteLabel || onEstimate) ? "Enter an estimated number of pieces to continue." :
         whiteLabel ? (floor ? "The "+BRANDING_MINIMUM+" minimum applies. " : "") +
           "Your final roster sets the fee on your invoice. The proof may still show Slugger marks."
           : "These marks appear on the finished jerseys even if the proof omits them."}
      </p>
    </fieldset>
  );
}

import css from "./sport-catalog.module.css";

export function SportContact({ sport }: { sport: string }) {
  const subject = encodeURIComponent(sport + " team gear inquiry");
  return (
    <div className={css.contact}>
      <span>Questions?</span>
      <a href="sms:+13524147270">Text (352) 414-7270</a>
      <a href={"mailto:apparel@sluggerathletics.com?subject=" + subject}>Email us</a>
    </div>
  );
}

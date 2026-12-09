import { Capacitor } from "@capacitor/core";
export function EvolixCredit() {
  return (
    <a
      href="https://evolix-studio.in/"
      target={Capacitor.isNativePlatform() ? "_self" : "_blank"}
      rel="noopener noreferrer"
      className="evolix-credit"
      aria-label="Owned by Evolix Studio — open website"
      style={{
        display: "inline-flex",
        alignItems: "center",
        minHeight: 44,
        fontSize: "0.75rem",
        color: "inherit",
        textUnderlineOffset: 3,
      }}
    >
      Owned by Evolix Studio ↗
    </a>
  );
}

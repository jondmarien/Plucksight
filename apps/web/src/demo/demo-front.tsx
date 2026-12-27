import { useLocation } from "@tanstack/react-router";
import { DemoHome } from "./demo-home.tsx";
import { DemoPrivacy } from "./demo-privacy.tsx";

/** The front page has to fit on one screen, so the text about privacy takes its place at `#privacy`. */
export function DemoFront() {
  const privacy = useLocation({ select: ({ hash }) => hash === "privacy" });
  return privacy ? <DemoPrivacy /> : <DemoHome />;
}

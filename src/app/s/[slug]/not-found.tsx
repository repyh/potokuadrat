import { ShareGateChrome, ShareUnavailablePanel } from "@/features/share/share-gate-chrome";

export default function ShareNotFound() {
  return (
    <ShareGateChrome
      brandTitle="Potokuadrat"
      brandLogo={null}
      brandAccent={null}
      footerEnabled={false}
    >
      <ShareUnavailablePanel />
    </ShareGateChrome>
  );
}

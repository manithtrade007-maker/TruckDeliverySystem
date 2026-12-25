import { useCallback } from "react";

export default function FreightMoodBackground() {
  const prepareAmbientPage = useCallback((event) => {
    try {
      const doc = event.currentTarget.contentDocument;
      if (!doc) return;
      const style = doc.createElement("style");
      style.textContent = [
        "form.card, .logo, h1, .tag, .mood, .fxbtn { display: none !important; }",
        "html, body { overflow: hidden !important; }",
      ].join("\n");
      doc.head.append(style);
    } catch (error) {
      console.error("Could not prepare the seasonal app background.", error);
    }
  }, []);

  return (
    <div className="inside-mood-background" aria-hidden="true">
      <iframe
        title="Seasonal Cambodia freight background"
        src="/cambodia-night-freight-background.html"
        tabIndex={-1}
        onLoad={prepareAmbientPage}
      />
    </div>
  );
}

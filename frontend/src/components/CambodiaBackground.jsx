import { useCallback } from "react";

export default function CambodiaBackground({ onAuthenticate }) {
  const connectLogin = useCallback((event) => {
    const frame = event.currentTarget;
    try {
      frame.contentWindow.NM_LOGIN = onAuthenticate;
    } catch (error) {
      console.error("Could not connect the freight login form.", error);
    }
  }, [onAuthenticate]);

  return (
    <div className="login-background">
      <iframe
        title="Cambodia night freight login"
        src="/cambodia-night-freight-background.html"
        onLoad={connectLogin}
      />
    </div>
  );
}

import React from "react";
import { WaveLogoIcon } from "./Icons";

export const Footer: React.FC = () => {
  return (
    <footer className="site-footer">
      <div className="footer-left">
        <WaveLogoIcon size={16} className="wordmark-icon" />
        <span className="footer-wordmark">voize.</span>
      </div>
      <p className="footer-tagline">
        Built with Gemini 3.5 Flash, Gemini 2.5 Flash TTS, Chrome AI &amp; Cloud Run
      </p>
    </footer>
  );
};

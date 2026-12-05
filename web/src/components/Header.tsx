import React from "react";
import { WaveLogoIcon } from "./Icons";

export const Header: React.FC = () => {
  return (
    <header className="site-header">
      <a href="#" className="wordmark" aria-label="Voize home">
        <WaveLogoIcon size={20} className="wordmark-icon" />
        <span className="wordmark-text">voize.</span>
      </a>
      <a href="#extension-band" className="header-ext-link">
        The Chrome extension <span aria-hidden="true">↗</span>
      </a>
    </header>
  );
};

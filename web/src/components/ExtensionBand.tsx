import React, { useState } from "react";
import { ChromeIcon } from "./Icons";

export const ExtensionBand: React.FC = () => {
  const [showHint, setShowHint] = useState(false);

  return (
    <section
      id="extension-band"
      className="extension-band"
      aria-label="Voize browser extension"
    >
      <div className="extension-band-inner">
        <div className="extension-left">
          <div className="extension-icon-tile" aria-hidden="true">
            <ChromeIcon size={26} />
          </div>
          <div className="extension-copy">
            <p className="extension-eyebrow">FOR YOUR BROWSER</p>
            <h2 className="extension-title">Keep Voize a click away.</h2>
            <p className="extension-desc">
              Prefer to listen right where you browse? Works on articles, Gmail,
              Telegram, WhatsApp, Google Docs &amp; PDFs.
            </p>
          </div>
        </div>

        <div className="extension-right">
          <button
            type="button"
            className="extension-cta-btn"
            onClick={() => setShowHint((prev) => !prev)}
          >
            Get the Chrome extension <span aria-hidden="true">→</span>
          </button>
          <span className="extension-caption">Safari-ready extension architecture</span>
          {showHint && (
            <p className="extension-install-note" role="status">
              Load unpacked from the <code>voice/dist</code> extension bundle in{" "}
              <code>chrome://extensions</code> (Developer Mode).
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

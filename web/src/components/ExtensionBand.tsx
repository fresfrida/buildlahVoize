import React, { useEffect, useState } from "react";
import { ChromeIcon } from "./Icons";

export const SHOW_EXTENSION_HINT_EVENT = "voize:show-extension-hint";

export const ExtensionBand: React.FC = () => {
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    const open = () => setShowHint(true);
    window.addEventListener(SHOW_EXTENSION_HINT_EVENT, open);
    return () => window.removeEventListener(SHOW_EXTENSION_HINT_EVENT, open);
  }, []);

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
          <a
            href="/voize-extension.zip"
            download
            className="extension-cta-btn"
            onClick={() => setShowHint(true)}
          >
            Get the Chrome extension <span aria-hidden="true">→</span>
          </a>
          <span className="extension-caption">Free download · about a minute to set up</span>
          {showHint && (
            <p className="extension-install-note" role="status">
              Unzip it, open chrome://extensions, turn on Developer mode, click Load unpacked and pick the unzipped folder.
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
